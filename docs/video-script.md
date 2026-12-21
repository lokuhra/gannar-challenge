# Demo video script (T44)

Target 4:45, hard limit 5:00 (CA-16). Each scene says what to show, what to say in English, and a shorter **Record (ES)** line in Spanish for the owner to record. Record one language only. Every number comes from a saved run in `docs/test-evidence/`.

## Before recording

| Item | How |
|---|---|
| Deployed version | Open <https://gannar.sealwise.org/health> and check the commit is the one to present. |
| Tabs, in this order | 1 diagram 1 (`docs/diagrams/01-system.md`); 2 player front <https://gannar.sealwise.org>; 3 back office <https://gannar-backoffice.sealwise.org>; 4 the evidence files of scene 6; 5 diagram 2 (`docs/diagrams/02-aws-production.drawio` opened in app.diagrams.net, which shows the AWS icons; the PNG has none and is hard to read); 6 `docs/aws-cost.md`; 7 `AI.md` (`AI.es.md` if recording in Spanish) |
| Screen | 1080p, browser zoom 110%, language `en`. Cut page loads in editing; never speed up numbers. |
| Player | Log in as `player1` / `player-demo` once to check its level is LOW and it has at least 1,000.00 (use the top-up if low). The accounts are shared: if it is not clean, use `player2` to `player5`. |
| Rules | At the baseline: maximum stake 500.00 (live 250.00). They reset every hour. |
| Rehearsal | Run scene 4 once. Note which player is flagged, to open it in scene 5. |

## Timeline

| Time | Scene |
|---|---|
| 0:00-0:30 | 1. Problem and architecture |
| 0:30-1:10 | 2. A bet from the front |
| 1:10-1:35 | 3. A rejection, balance intact |
| 1:35-2:10 | 4. Simulator activity |
| 2:10-3:25 | 5. Back office: why a player is risky, live rule change |
| 3:25-4:05 | 6. Money guarantees and load numbers |
| 4:05-4:30 | 7. AWS design and cost |
| 4:30-4:45 | 8. AI use, limits, close |

## Scene 1 - Problem and architecture (0:00-0:30)

**Show:** diagram 1, component view. Follow the path with the cursor.

**Say:** "A betting provider sends bets in real time. We decide each one, cap what the house can lose, and keep every balance exact through retries, early results and crashes. Three API replicas sit behind Caddy and PostgreSQL holds the truth. The decision and the money movement commit in one transaction under the wallet's row lock."

**Record (ES):** "El proveedor manda apuestas en tiempo real: decidimos cada una, limitamos lo que la casa puede perder y el saldo queda exacto aunque haya reintentos o caídas, porque la decisión y el dinero se confirman en una sola transacción."

## Scene 2 - A bet from the front (0:30-1:10)

**Show:**
1. Player front: the demo banner, the live matches with their clock.
2. Open a match, click one odd, log in as `player1`.
3. Stake `20`, **Place bet**: **Bet accepted**, the balance drops by 20.00.
4. **My bets**, then **Finish match**: the bet settles and the balance updates.

**Say:** "This is the player front. Live matches run on an accelerated clock and prices move. I log in as a demo player and place 20. The server prices and accepts it: reserve, then debit, and the balance drops by exactly the stake. I finish the match and the bet is settled once."

**Record (ES):** "Desde el front apuesto 20: se reserva, se debita, el saldo baja exactamente 20, y al terminar el partido la apuesta se liquida una sola vez."

## Scene 3 - A rejection, balance intact (1:10-1:35)

**Show:** pick an odd again, point at the balance, stake `900`, **Place bet**. Show **Bet rejected**, the reason (stake above the maximum) and **Your balance was not changed**.

**Say:** "Now 900, above the cap. Rejected, with a readable reason, and the balance is untouched. A rejection never writes to the ledger, and the whole decision is stored."

**Record (ES):** "Ahora apuesto 900, por encima del máximo: se rechaza con su motivo, el saldo no cambia y la decisión queda guardada."

## Scene 4 - Simulator activity (1:35-2:10)

**Show:**
1. Back office, log in as `operator` / `operator-demo`, **Overview**.
2. At the bottom, **Traffic simulator**: rate `50`, duration `30`, players `60`, mix weighted to `bot`, `prober`, `sharp` and `chaser`, **Chaos mode** on, **Start simulation**.
3. Show **Requests sent**, the live decisions and accepted against rejected. Cut to the end: **Reconciliation: Balances match**.

**Say:** "The simulator creates six kinds of players. Chaos mode duplicates requests, retries them and sends results before the debit, as a real provider would. When it ends, it checks its own money: balances match."

**Record (ES):** "El simulador genera seis perfiles de jugadores, con duplicados, reintentos y resultados antes del débito; al terminar, los saldos cuadran."

## Scene 5 - Why a player is risky, live rule change (2:10-3:25)

**Show:**
1. **Players**, tick **Only risky players**, open a bot or prober.
2. **Signal breakdown** (value against threshold and points), **Effective limits**, **Level history**.
3. **Decisions**, filter rejected, **View explanation**: **Limit checks**, **Signals**, **Rule set version**, **Stage timings**.
4. **Rules**: maximum stake from `500.00` to `50.00` (live `250.00` to `50.00`), reason `Demo: lower the stake cap`, **Publish rule set**.
5. Player front: stake `100`, **Place bet**: rejected, with no restart.
6. **Rules** > **History**: author, reason, before and after. Restore the values.
7. Five seconds on **Operations**: requests per second, latency per stage, slowest decisions.

**Say:** "Here is why this player is risky. Each signal shows its value against its threshold and its points. The score gives a level, and the level scales the limits: Medium halves them, High leaves a fifth, Blocked refuses everything. Going down needs a fifteen minute cool-down, so nobody can probe the boundary. Every decision keeps the limits checked, the signals, the rule version and the time of each stage. Rules are data: I lower the maximum stake, with a reason, and the next bet is judged by it without a restart. The history keeps who, when and why, and Operations shows where the time goes."

**Record (ES):** "Cada señal muestra su valor, su umbral y sus puntos; el puntaje define el nivel y el nivel achica los límites. Cambio el máximo desde el back office, con un motivo, y la siguiente apuesta ya usa la regla nueva, sin desplegar nada."

## Scene 6 - Money guarantees and load (3:25-4:05)

**Show:**
1. `20261218T1115-T15-crash-mid-batch.md`, the verdict; then `20261218T1113-T15-crash-mid-batch-red-FAIL.txt`.
2. `20261220T1925-T16-reserve-1000rps.md`, `20261221T1129-T186-remote-1050-1-pass.txt` (1,050 req/s, k6 on a second machine) and `20261220T1935-T16-hot-event.md`.
3. `20261220T1946-T150-chaos-pass.txt`: replicas killed at 880 req/s, every request succeeded.

**Say:** "Twenty thousand results, with every API replica and then PostgreSQL killed in the middle: nothing lost, nothing paid twice. The same test against a naive settle pays 613 bets twice, so it can fail. Under k6 on a developer PC, 1,000 requests per second for five minutes passed every threshold, with reserve p99 91 milliseconds. With k6 on a second machine, 1,000 and 1,050 passed three times out of three each and 1,200 failed all three. The single hot event still drops iterations. The demo server is much smaller: it sustains only about 200 requests per second and fails at 400. Killing replicas under load loses no request, and when PostgreSQL itself goes down clients see errors, 27.6 percent of the requests, but no money is lost or duplicated. The README says so."

**Record (ES):** "Con 20.000 resultados y los procesos y la base matados a mitad de camino, nada se perdió ni se pagó dos veces. En una PC de desarrollo, 1.000 pedidos por segundo pasaron cinco minutos con p99 de reserva de 91 milisegundos. Con k6 en otra máquina, 1.000 y 1.050 pasaron tres de tres y 1.200 falló las tres; el evento caliente todavía descarta iteraciones, y el servidor de la demo, mucho más chico, aguanta solo unas 200: a 400 falla. El README lo dice."

## Scene 7 - AWS design and cost (4:05-4:30)

**Show:** diagram 2, then the total row of `docs/aws-cost.md`.

**Say:** "On AWS: CloudFront and WAF at the edge, a load balancer over Fargate tasks in three zones, and PostgreSQL Multi-AZ behind RDS Proxy, which removes the single database node of this demo. About 1,743 dollars a month in us-east-1 and 2,729 in São Paulo, on demand. It is a design, not a deployment."

**Record (ES):** "En AWS serían Fargate en tres zonas y PostgreSQL Multi-AZ, unos 1.743 dólares por mes en Virginia y 2.729 en São Paulo; es un diseño, no está desplegado."

## Scene 8 - AI use and close (4:30-4:45)

**Show:** `AI.md`, "Where the AI was wrong, and what caught it". If there is time, two seconds on <https://gannar.sealwise.org/docs> (the API, browsable).

**Say:** "AI wrote almost all the code, under specs, with failing tests first and saved runs. It also made mistakes, and this table says what caught each one. Thank you."

**Record (ES):** "El código lo escribió la IA con especificaciones y tests que primero fallaban; acá está en qué se equivocó y cómo se detectó. Gracias."

## Silent draft of the app scenes (T154)

`apps/web/e2e/video/record.ts` records scenes 2 to 5 (the ones on screen in the apps) as one 1280x720 webm with pauses for the narrator, on a LOCAL stack, never on the public demo (its accounts must not place or settle bets from tests). Scenes 1, 6, 7 and 8 are documents and diagrams: record them over the same take, or in editing.

| File | What |
|---|---|
| `docs/video/draft-en.webm`, `draft-es.webm` | The take with the UI in English and in Spanish (about 2:20 to 2:30 each, 12 to 15 MB) |
| `docs/video/draft-en.cues.md`, `draft-es.cues.md` | Second at which each step starts, to line the voice up |

Regenerate (stack up with `docker compose -f infra/dev/docker-compose.stack.yml --profile web up -d --build --wait`):

```
node scripts\evidence.ts T154 record-en -- "scripts\pnpm.cmd --filter web video http://gannar.localhost:8080 --map-host=gannar.localhost=host.docker.internal"
node scripts\evidence.ts T154 record-es -- "scripts\pnpm.cmd --filter web video http://gannar.localhost:8080 --map-host=gannar.localhost=host.docker.internal --locale=es"
```

Differences from the script: the simulator runs 15 s (scene 4 has a 35 s budget; the script's 30 s is cut in editing), the login happens before the first scene, and the pointer is a yellow dot because a screen recording has no cursor. Each scene fails the run if it goes over its budget (40, 25, 35 and 75 s).

### What the narrator says at each cue

The speech of each scene is the **Say** block above; the cues say where in the take to start each sentence.

| Cue (draft-en.cues.md) | Say |
|---|---|
| Scene 2: the list of matches | "This is the player front. Live matches run on an accelerated clock and prices move." |
| Scene 2: stake 20, place the bet | "I place 20. The server prices and accepts it: reserve, then debit." |
| Scene 2: bet accepted | "The balance drops by exactly the stake." |
| Scene 2: finish the match | "I finish the match and the bet is settled once." |
| Scene 3: stake 900 | "Now 900, above the cap." |
| Scene 3: rejected | "Rejected, with a readable reason, and the balance is untouched. The whole decision is stored." |
| Scene 4: rate, players, chaos | "The simulator creates six kinds of players. Chaos mode duplicates, retries and settles before the debit." |
| Scene 4: requests sent | "Live decisions: accepted against rejected." |
| Scene 4: balances match | "When it ends, it checks its own money: balances match." |
| Scene 5: only risky players, signal breakdown | "Each signal shows its value against its threshold and its points. The score gives a level, and the level scales the limits." |
| Scene 5: a rejected decision | "Every decision keeps the limits checked, the signals, the rule version and the time of each stage." |
| Scene 5: lower the maximum stake | "Rules are data: I lower the maximum stake, with a reason." |
| Scene 5: front, stake 100 | "The next bet is judged by it, without a restart." |
| Scene 5: rules history | "The history keeps who, when and why. I restore the values." |
| Scene 5: operations | "Operations shows where the time goes." |

## If the take runs over

Cut step 7 of scene 5 first, then step 4 of scene 2.
