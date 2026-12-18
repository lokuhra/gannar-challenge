// Watches the lane agents' session transcripts and prints one line when an agent needs the supervisor:
// - LOGGED_OUT: the session stopped because the account was logged out ("Not logged in");
// - STALLED: the last transcript entry is a tool call with no result and nothing was written for a while,
//   which in practice means the agent waits on a permission prompt in its window;
// - IDLE: the agent ended its turn 5 minutes ago and wrote nothing since, so it finished (maybe without
//   reporting) or stopped mid-task; the supervisor checks its branch and relaunches or assigns the next task.
// The supervisor then relaunches it with `node scripts/launch-agent.ts <lane> --task "Resume ..."` (conventions/12).
//
// Usage: node scripts/watch-agents.ts
// Output (one line per event): `LOGGED_OUT <lane> <file>` or `STALLED <lane> <minutes>m <file>`. Runs until killed.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const POLL_INTERVAL_MS = 15_000;
const STALL_AFTER_MS = 10 * 60_000;
const RECENT_SUBAGENT_MS = 15 * 60_000;
// Large enough to hold the whole last assistant entry plus the hook and summary lines written after it.
const TAIL_BYTES = 256_000;
// An account switch shows up either as a logout or as requests refused for the old account.
const LOGOUT_MARKERS = [
  'Not logged in',
  'This session belongs to another account',
  'hit your weekly limit',
  'out of usage credits',
];
const PENDING_TOOL_MARKER = '"stop_reason":"tool_use"';
const END_TURN_MARKER = '"stop_reason":"end_turn"';
const ASSISTANT_MARKER = '"type":"assistant"';
const IDLE_AFTER_MS = 5 * 60_000;

const PROJECTS_DIR = path.join(os.homedir(), '.claude', 'projects');
const LANE_PROJECTS: Readonly<Record<string, string>> = {
  A: 'D--dev-gannar---prueba-tecnica--worktrees-loop-a',
  B: 'D--dev-gannar---prueba-tecnica--worktrees-loop-b',
};

// Transcripts already reported, keyed by path, with the size seen when reported: a relaunched session
// writes a new transcript (or appends past this size), so it can be reported again later.
const reported = new Map<string, number>();

function latestTranscript(projectDir: string): string | undefined {
  if (!existsSync(projectDir)) {
    return undefined;
  }
  const files = readdirSync(projectDir)
    .filter((name) => name.endsWith('.jsonl'))
    .map((name) => path.join(projectDir, name))
    .sort((left, right) => statSync(right).mtimeMs - statSync(left).mtimeMs);
  return files[0];
}

function readTail(file: string): string {
  const content = readFileSync(file);
  return content.subarray(Math.max(0, content.length - TAIL_BYTES)).toString('utf8');
}

function lastEntry(tail: string): string {
  const lines = tail.trimEnd().split('\n');
  return lines[lines.length - 1] ?? '';
}

function lastAssistantEntry(tail: string): string {
  return (
    tail
      .trimEnd()
      .split('\n')
      .findLast((line) => line.includes(ASSISTANT_MARKER)) ?? ''
  );
}

// A subagent of the session (in `<session>/subagents/`) that failed on the account in the last 15 minutes.
function brokenSubagentTranscript(sessionFile: string, now: number): string | undefined {
  const subagentDir = path.join(sessionFile.replace(/\.jsonl$/, ''), 'subagents');
  if (!existsSync(subagentDir)) {
    return undefined;
  }
  return readdirSync(subagentDir)
    .filter((name) => name.endsWith('.jsonl'))
    .map((name) => path.join(subagentDir, name))
    .filter((file) => now - statSync(file).mtimeMs < RECENT_SUBAGENT_MS)
    .find((file) => LOGOUT_MARKERS.some((marker) => readTail(file).includes(marker)));
}

function checkLanes(): void {
  const now = Date.now();
  for (const [lane, project] of Object.entries(LANE_PROJECTS)) {
    const file = latestTranscript(path.join(PROJECTS_DIR, project));
    if (file === undefined) {
      continue;
    }
    const { size, mtimeMs } = statSync(file);
    if (reported.get(file) === size) {
      continue;
    }
    const tail = readTail(file);
    const brokenSubagent = brokenSubagentTranscript(file, now);
    if (LOGOUT_MARKERS.some((marker) => tail.includes(marker)) || brokenSubagent !== undefined) {
      reported.set(file, size);
      console.log(`LOGGED_OUT ${lane} ${brokenSubagent ?? file}`);
      continue;
    }
    const idleMs = now - mtimeMs;
    if (idleMs >= STALL_AFTER_MS && lastEntry(tail).includes(PENDING_TOOL_MARKER)) {
      reported.set(file, size);
      console.log(`STALLED ${lane} ${String(Math.round(idleMs / 60_000))}m ${file}`);
      continue;
    }
    // The agent ended its turn and wrote nothing since: done (reported or not) or stopped mid-task.
    if (idleMs >= IDLE_AFTER_MS && lastAssistantEntry(tail).includes(END_TURN_MARKER)) {
      reported.set(file, size);
      console.log(`IDLE ${lane} ${String(Math.round(idleMs / 60_000))}m ${file}`);
    }
  }
}

checkLanes();
setInterval(checkLanes, POLL_INTERVAL_MS);
