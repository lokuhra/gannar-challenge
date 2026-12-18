// Watches the lane agents' session transcripts and prints one line when an agent stops because its
// account was logged out ("Not logged in"), so the supervisor can relaunch it with
// `node scripts/launch-agent.ts <lane> --continue` (conventions/12).
//
// Usage: node scripts/watch-agents.ts
// Output (one line per event): `LOGGED_OUT <lane> <transcript file>`. Runs until killed.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const POLL_INTERVAL_MS = 15_000;
const TAIL_BYTES = 4_000;
const LOGOUT_MARKER = 'Not logged in';

const PROJECTS_DIR = path.join(os.homedir(), '.claude', 'projects');
const LANE_PROJECTS: Readonly<Record<string, string>> = {
  A: 'D--dev-gannar---prueba-tecnica--worktrees-loop-a',
  B: 'D--dev-gannar---prueba-tecnica--worktrees-loop-b',
};

// Transcripts already reported, keyed by path, with the size seen when reported: a relaunched session
// writes a new transcript (or appends past this size), so it can be reported again if it logs out again.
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

function endsWithLogout(file: string): boolean {
  const content = readFileSync(file);
  const tail = content.subarray(Math.max(0, content.length - TAIL_BYTES)).toString('utf8');
  return tail.includes(LOGOUT_MARKER);
}

function checkLanes(): void {
  for (const [lane, project] of Object.entries(LANE_PROJECTS)) {
    const file = latestTranscript(path.join(PROJECTS_DIR, project));
    if (file === undefined) {
      continue;
    }
    const size = statSync(file).size;
    if (reported.get(file) === size || !endsWithLogout(file)) {
      continue;
    }
    reported.set(file, size);
    console.log(`LOGGED_OUT ${lane} ${file}`);
  }
}

checkLanes();
setInterval(checkLanes, POLL_INTERVAL_MS);
