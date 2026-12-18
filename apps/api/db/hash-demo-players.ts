// Prints one argon2id PHC hash (OWASP cost, random salt) per demo player: the values the migration
// `demo-player-accounts` stores. Usage: scripts\pnpm.cmd --filter api exec tsx db/hash-demo-players.ts
// The password is public on purpose (simulated money, D924).
import { hashPassword } from '../src/backoffice/auth/password';

const PASSWORD = 'player-demo';
const PLAYERS = 5;

async function main(): Promise<void> {
  for (let index = 1; index <= PLAYERS; index += 1) {
    console.log(`HASH player${String(index)} ${await hashPassword(PASSWORD)}`);
  }
}

void main();
