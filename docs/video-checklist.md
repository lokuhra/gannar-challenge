# Video recording checklist (owner)

Companion to `docs/video-script.md` (lane A, the full English script and timeline). This page is what to do with your hands: what to check before pressing record, the order of the scenes with the Spanish line to say, and the traps found while rehearsing. Limit 5:00 (CA-16), target 4:45. Record one language only; the lines below are the Spanish ones.

## Before recording

| Item | What to do |
|---|---|
| URLs | Player front <https://gannar.sealwise.org>, back office <https://gannar-backoffice.sealwise.org>. Open <https://gannar.sealwise.org/health> and check the commit is the one you present (at the time of writing `85fe4b8`; if it shows another commit, rerun the rehearsal before recording). The saved rehearsal is of the local stack and predates the last UI changes. |
| Rehearse first | Run the rehearsal against the public URL (see below). Green means the path works today; the screenshots show what you will see. |
| Language | The UI language is the one picked in the language menu (cookie). Choose `en` or `es` once, on both sites, before recording. Record the voice in Spanish over an `es` UI, or the English script over `en`: do not mix. Odds show `1,56` in `es` and `1.56` in `en`; the saved numbers in the evidence files use a dot. |
| Screen | 1080p, browser zoom 110 %, a clean window with only the tabs of the script, bookmarks bar hidden, notifications off. Page loads are cut in editing; never speed up a number. |
| Demo accounts | `player1` to `player5`, password `player-demo`. Operator: **Enter as operator** on the back office login (`operator` / `operator-demo`). |
| Player state | Log in as `player1` once and check: level Low, balance at least 1,000.00. The five accounts are **shared with the reviewers**, so someone may have bet, settled or been flagged since you looked. If `player1` is not clean, use `player2` to `player5`. |
| Rules | Baseline: maximum stake 500.00 (live 250.00). They reset every hour; check the Rules page shows these values before scene 5. |
| Open tabs, in order | 1 diagram 1, 2 player front, 3 back office, 4 the evidence files of scene 6, 5 diagram 2, 6 `docs/aws-cost.md`, 7 `AI.md`. |
| Traffic | Nobody should be running k6 or another simulation on the same stack while you record: the Operations and Overview numbers would include it. |

## The rehearsal

From the repo root, through the container toolchain (the host never runs the JS toolchain):

```
scripts\pnpm.cmd --filter web rehearsal https://gannar.sealwise.org --backoffice-url=https://gannar-backoffice.sealwise.org --player=player2
```

Other flags: `--sim-seconds=30` (shorten to 10 for a quick check), `--player-password=`, `--out-dir=`. It logs in, lists, opens an event, bets 20, finishes the match, bets 900 (rejected), opens the back office, runs the simulator with chaos, opens a risky player and a rejected decision, lowers the maximum stake, bets 100 (rejected), restores the rules, and shows Operations. It prints the seconds of each scene and writes one PNG per scene under `docs/test-evidence/video-rehearsal/` (a failed scene is saved as `...-FAILED.png`). The exit code is 1 if any scene failed. It really changes data on the stack (bets, a rule set published and restored, a simulation), so run it on the demo stack only, and **not right before recording**: it uses up a simulator cool-down and leaves a few extra rule versions in the history.

### Rehearsal on the local stack (T82)

Run on 2026-12-19 against the local stack (`docker compose -f infra/dev/docker-compose.stack.yml --profile web up -d --build --wait`, front and back office both on `:8080`, the back office is at `/backoffice`). All 13 steps pass. Saved run: `docs/test-evidence/*T82-rehearsal-local-pass.txt`, screenshots in `docs/test-evidence/video-rehearsal/`.

```
scripts\pnpm.cmd --filter web rehearsal http://gannar.localhost:8080 --map-host=gannar.localhost=host.docker.internal --player=player2
```

- **Why `gannar.localhost`:** the session cookies are `Secure`. Chromium keeps them over plain http only for `localhost` and `*.localhost`; from the toolchain container the stack is `host.docker.internal`, where the first run "logged in" but stayed anonymous and every later step timed out (saved as the `-FAIL` evidence file). `--map-host` makes the browser resolve the `.localhost` name to the host. The public HTTPS URL needs none of this.
- **Seconds per step (local):** login 0.4, list 0.4, event page and bet 0.3, settle in My bets 0.2, rejection 900 0.6, back office login 0.3, simulator (30 s run, waits for **Balances match**) 34.1, risky players 0.5, decision explanation 0.4, rule change 0.3, rejected by the new rule 0.6, history and restore 0.5, Operations 5.2. Total wall time 45 s, of which 34 s is the simulator and 5 s the Operations wait.
- **For the video:** the actions take about 10 s of real time; the 5-minute budget is the narration, not the clicks. The only long waits are the simulator (cut to its start and its **Balances match** result) and the 5 s on Operations. Public-URL steps will be slower by the network round trip; the supervisor's measurement of that run is separate.

## Scenes: order and what to say

| Time | Scene | Do | Say (ES) |
|---|---|---|---|
| 0:00 | 1. Problem and architecture | Diagram 1, follow the path with the cursor. | "El proveedor manda apuestas en tiempo real: decidimos cada una, limitamos lo que la casa puede perder y el saldo queda exacto aunque haya reintentos o caídas, porque la decisión y el dinero se confirman en una sola transacción." |
| 0:30 | 2. A bet from the front | Front (ten matches are in play, so the home opens on Live, D936, D161; go to **Upcoming** in the menu), open a match, click an odd, log in as the demo player, stake `20`, **Place bet**, **My bets**, **Finish match**. | "Desde el front apuesto 20: se reserva, se debita, el saldo baja exactamente 20, y al terminar el partido la apuesta se liquida una sola vez." |
| 1:10 | 3. A rejection | Pick an odd on a match that is **not** the one you just finished, stake `900` (the stake field accepts `900`, no decimals needed, D937), **Place bet**. Point at the reason and at "Your balance was not changed". | "Ahora apuesto 900, por encima del máximo: se rechaza con su motivo, el saldo no cambia y la decisión queda guardada." |
| 1:35 | 4. Simulator | Back office as operator, Overview, **Traffic simulator**: rate 50, duration 30, players 60, chaos on, **Start simulation**. Cut to the end: **Reconciliation: Balances match**. | "El simulador genera seis perfiles de jugadores, con duplicados, reintentos y resultados antes del débito; al terminar, los saldos cuadran." |
| 2:10 | 5. Why a player is risky | Players, **Only risky players**, open one: signal breakdown, effective limits, level history. Decisions, filter **Rejected**, **View explanation**. Rules: maximum stake 50.00 (live 50.00), reason, **Publish rule set**. Front: stake `100`, rejected. Rules > History, restore the values. Operations for 5 s. | "Cada señal muestra su valor, su umbral y sus puntos; el puntaje define el nivel y el nivel achica los límites. Cambio el máximo desde el back office, con un motivo, y la siguiente apuesta ya usa la regla nueva, sin desplegar nada." |
| 3:25 | 6. Money guarantees and load | The evidence files named in `docs/video-script.md` scene 6. | "Con 20.000 resultados y los procesos y la base matados a mitad de camino, nada se perdió ni se pagó dos veces. En una PC de desarrollo, 1.000 pedidos por segundo pasaron cinco minutos con p99 de reserva de 91 milisegundos; con k6 en otra máquina, 1.000 pasó tres de tres y 1.200 falló las tres; en la misma PC 1.200 pasó una vez y falló otra; con 1.500 falla, y el servidor de la demo aguanta solo entre 200 y 300." |
| 4:05 | 7. AWS design and cost | Diagram 2, then the total row of `docs/aws-cost.md`. | "En AWS serían Fargate en tres zonas y PostgreSQL Multi-AZ, unos 1.743 dólares por mes en Virginia y 2.729 en São Paulo; es un diseño, no está desplegado." |
| 4:30 | 8. AI use and close | `AI.md`, "Where the AI was wrong, and what caught it". | "El código lo escribió la IA con especificaciones y tests que primero fallaban; acá está en qué se equivocó y cómo se detectó. Gracias." |

If the take runs over: cut the Operations five seconds first, then the **My bets** step of scene 2.

## Pitfalls seen

- **A live match can be locked for about 8 seconds after a goal.** Its odds are disabled and say "locked". Do not click then: wait for the prices to come back, or pick an upcoming match. The Live tab holds about ten matches in play (D161), so the home opens on it (D936) and goals lock some card often. The Upcoming list (`/upcoming`) has no match in play, so it is the safer place to bet from; the rehearsal and the screenshot spec use it. A kickoff happens every 3 minutes: pick a match that starts later than the scene will take, not the first card.
- **Finish match closes that match for you.** Settling is final for that player: you cannot bet on that match again. Scene 3 (the 900 bet) and the bet after the rule change (stake 100) must be on **another** match. Reload the list and pick a different card.
- **The accounts are shared with the reviewers.** Five demo accounts for everyone: a balance below 1,000, a player already Medium or High (limits halved or a fifth) or a match already settled by someone else changes what you see. Check before recording; switch to another account instead of editing data.
- **Logins are limited.** The back office login and the player login have a rate limit (a wrong password or many logins in a minute returns "Too many sign-in attempts. Wait a minute"). Log in once per site before recording and keep the session; do not reload the login page in a loop. The one-click **Enter as operator** button counts as a login.
- **One simulation at a time, with a cool-down.** After a run ends there are a few seconds in which a new start is refused ("A run has just ended"). Do not rehearse the simulator right before the take; and the 30 s run is cut in editing, only the start and the **Balances match** result stay.
- **Rules go back to the baseline every hour**, and a reviewer may have changed them. Check 500.00 / 250.00 on the Rules page before scene 5, and restore them after the live change (the script says so).
- **A different stake on the rejection is not the same reason.** 900 is above the 500.00 cap on the baseline; if the rules are not at baseline the reason (or the acceptance) will differ.
- **The local k6 numbers are not live numbers.** Scene 6 reads saved evidence files; do not present them as measured on the public URL.
- **The first request after a deploy is slow.** Open every tab once before recording so the first page of each scene is warm.
