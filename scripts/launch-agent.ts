// Opens a new PowerShell window running Claude Code for one lane, inside that lane's worktree
// (conventions/12-models-and-orchestration.md). The supervisor starts a fresh session for every task, so an
// agent never carries the context of earlier tasks; the same command relaunches an agent after the owner
// switches accounts and its session reports "Not logged in".
//
// Usage: node scripts/launch-agent.ts <A|B> --task "<task instructions>"
//        node scripts/launch-agent.ts <A|B> --continue     (resume the lane's last conversation; costly, rare)
//
// Before opening, any window this script opened earlier for the lane is closed with its whole process tree
// (found by the session name in its encoded command line). Windows only. The new session gets a clean
// environment: every CLAUDE* variable inherited from the supervisor is removed, otherwise it would run as a
// "child session" (no transcript, not reachable by SendMessage). It runs in permission mode "auto", the same as
// the supervisor, so the supervisor's messages are delivered without the owner approving each one.
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

type Lane = 'A' | 'B';

interface LaneConfig {
  readonly worktree: string;
  readonly sessionName: string;
  readonly model: string;
}

// Session model of each lane. Tasks marked opus in IMPLEMENTATION_PLAN.md are delegated to one opus subagent.
const LANES: Readonly<Record<Lane, LaneConfig>> = {
  A: { worktree: '.worktrees/loop-a', sessionName: 'agente 1', model: 'sonnet' },
  B: { worktree: '.worktrees/loop-b', sessionName: 'agente 2', model: 'sonnet' },
};

const PERMISSION_MODE = 'auto';
const SUPERVISOR_SESSION = 'Método another-project para challenge técnico';

const RESUME_PROMPT =
  'Your session was restarted because the account changed. Resume the task the supervisor gave you in this ' +
  'conversation exactly where you stopped: first check git status and docs/test-evidence to see what is ' +
  'already done, do not redo finished steps, then finish the task and report to the supervisor as instructed.';

function usage(): never {
  console.error('Usage: node scripts/launch-agent.ts <A|B> (--task "<instructions>" | --continue)');
  process.exit(2);
}

function parseLane(value: string | undefined): Lane {
  if (value === 'A' || value === 'B') {
    return value;
  }
  return usage();
}

function taskPrompt(lane: Lane, config: LaneConfig, task: string): string {
  return (
    `You are ${config.sessionName}, the coding agent of lane ${lane} of the Gannar challenge, in a fresh session ` +
    'for one task. Follow PROMPT.md and conventions/12 (read CLAUDE.md and only the conventions this task needs). ' +
    `Your task from the supervisor: ${task} ` +
    `When done or blocked, report with SendMessage to the supervisor session, named "${SUPERVISOR_SESSION}" in ` +
    'ListAgents, in the PROMPT.md format, then stop.'
  );
}

function quotePowerShell(value: string): string {
  return `'${value.replaceAll("'", "''")}'`;
}

function encodePowerShell(script: string): string {
  return Buffer.from(script, 'utf16le').toString('base64');
}

function cleanEnvironment(): NodeJS.ProcessEnv {
  return Object.fromEntries(
    Object.entries(process.env).filter(([name]) => !name.toUpperCase().startsWith('CLAUDE')),
  );
}

// Closes every PowerShell window whose encoded command starts a Claude session with this lane's name.
function closePreviousWindows(sessionName: string): void {
  const marker = `-n ${quotePowerShell(sessionName)}`;
  const script =
    'Get-CimInstance Win32_Process -Filter "Name=\'powershell.exe\'" | ForEach-Object { ' +
    "if ($_.CommandLine -match '-EncodedCommand\\s+(\\S+)') { " +
    '$decoded = [Text.Encoding]::Unicode.GetString([Convert]::FromBase64String($Matches[1].Trim("\'"))); ' +
    `if ($decoded.Contains(${quotePowerShell(marker)})) { taskkill /T /F /PID $_.ProcessId | Out-Null } } }`;
  spawnSync('powershell', ['-NoProfile', '-Command', script], { stdio: 'ignore' });
}

const lane = parseLane(process.argv[2]);
const isContinue = process.argv.includes('--continue');
const taskIndex = process.argv.indexOf('--task');
const task = taskIndex > 0 ? process.argv[taskIndex + 1] : undefined;
if (!isContinue && (task === undefined || task.trim() === '')) {
  usage();
}

const config = LANES[lane];
const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const worktree = path.join(repoRoot, config.worktree);

const prompt = isContinue ? RESUME_PROMPT : taskPrompt(lane, config, task ?? '');
const continueFlag = isContinue ? '--continue ' : '';
const claudeCommand =
  `claude ${continueFlag}-n ${quotePowerShell(config.sessionName)} --model ${config.model} ` +
  `--permission-mode ${PERMISSION_MODE} ${quotePowerShell(prompt)}`;

closePreviousWindows(config.sessionName);

const outer =
  `(Start-Process powershell -PassThru -WorkingDirectory ${quotePowerShell(worktree)} ` +
  `-ArgumentList '-NoExit','-EncodedCommand','${encodePowerShell(claudeCommand)}').Id`;
const result = spawnSync('powershell', ['-NoProfile', '-Command', outer], {
  env: cleanEnvironment(),
  encoding: 'utf8',
});
const pid = result.stdout.trim();
if (result.status !== 0 || !/^\d+$/.test(pid)) {
  console.error(`[launch-agent] failed to open the window: ${result.stderr}`);
  process.exit(1);
}
console.log(
  `[launch-agent] lane ${lane} (${config.sessionName}, ${config.model}) pid ${pid} in ${worktree}${isContinue ? ', resumed' : ''}`,
);
