# Billetera con gestión de riesgo para apuestas - challenge técnico de GANNAR

> Versión en inglés: [README.md](README.md)

Un servicio que decide en tiempo real si acepta una apuesta deportiva, limita cuánto puede perder la casa y mantiene consistentes los saldos simulados con carga, reintentos, resultados fuera de orden y caídas. Está diseñado para 1.000 solicitudes por segundo; lo que se midió, y lo que no pasó, está en [Rendimiento medido](#rendimiento-medido-15-puntos). Incluye un front para el jugador, un simulador de actividad y un back office con la identidad visual de GANNAR.

**URLs públicas:** front del jugador <https://gannar.sealwise.org> y back office <https://gannar-backoffice.sealwise.org> (dos hostnames sobre un mismo Cloudflare Tunnel, D914, D916).

## Resultados en una pantalla

Medido el 2026-12-20 sobre el código de servicio final, en una PC de desarrollo de 16 núcleos sin otro uso, con el stack y k6 en la misma máquina. Detalle y límites: [Rendimiento medido](#rendimiento-medido-15-puntos).

| Control | Resultado | Evidencia |
|---|---|---|
| 1.000 req/s durante 5 min | **pasan todos los umbrales**: 995,7 req/s, p99 de reserve 90,8 ms | [ejecución](docs/test-evidence/20261220T1930-T16-reserve-1000rps.md) |
| 1.200 req/s durante 5 min | **no es un pase seguro**, dos ejecuciones: una pasa todos los umbrales (p99 de reserve 89,9 ms), la otra falla el p99 de reserve (307,1 ms) y `dropped_iterations`, sin errores del servidor | [pasa](docs/test-evidence/20261220T1930-T150-official-1200-b-pass.txt), [falla](docs/test-evidence/20261220T1924-T150-official-1200-a-FAIL.txt) |
| Igual, con k6 en una segunda máquina (2026-12-21) | **1.000 req/s: pasan 3 de 3**; **1.200 req/s: 0 de 3** (iteraciones descartadas; una ejecución además p99 de reserve y errores). El dinero concilió después de las seis | D188 en [decisiones](docs/decisions.md), `docs/test-evidence/*T176-remote-*` |
| Dinero después de la carga | conciliación limpia después de cada escenario de k6 y de caos | [suite](docs/test-evidence/20261220T1939-T150-suite-1000-FAIL.txt) |
| Réplicas matadas a 880 req/s | 100% de requests exitosos | [caos](docs/test-evidence/20261220T1946-T150-chaos-pass.txt) |
| Reinicio de PostgreSQL y del stack completo | los clientes ven errores mientras está caído (27,6% de los requests de k6); nada perdido ni duplicado | [misma ejecución](docs/test-evidence/20261220T1946-T17-restart-stack-pass.md) |
| `hot-event` (todas las apuestas sobre un evento) | latencia y errores pasan; **falla** `dropped_iterations` (123, límite 60) | [ejecución](docs/test-evidence/20261220T1935-T16-hot-event.md) |
| 1.500 req/s | **falla** (no se volvió a correr sobre el código final; las últimas corridas son anteriores al contador de decisiones de D179) | [ejecuciones](docs/test-evidence/20261220T1651-T147-ab-base-1-FAIL.txt) |
| Servidor de la demo (BOSGAME, 4 núcleos) | mucho más lento que la PC: unas 200 a 300 req/s, medido sobre un commit anterior | [ejecuciones](docs/test-evidence/20261220T0311-T128-bosgame-rate-idle-pass.txt) |

### En el servidor desplegado

Contra las URLs públicas, desde la PC de desarrollo por Internet, con jugadores creados para cada corrida. Resumen y todos los límites: [`docs/deployed-verification.md`](docs/deployed-verification.md) (en inglés). El commit desplegado es `57d6997`; cada fila nombra el commit de su ejecución, y las corridas de failover, de 100 req/s y del límite diario se hicieron sobre `afd5ab5`.

| Control | Resultado | Evidencia |
|---|---|---|
| Tráfico de provider con controles de dinero (`57d6997`) | pasan 13 de 13 | [ejecución](docs/test-evidence/20261221T0336-T175-review-traffic-57d6997-pass.txt) |
| El enunciado punto por punto (`57d6997`) | pasa todo | [ejecución](docs/test-evidence/20261221T0338-T175-verify-deployed-57d6997-pass.txt) |
| Piso de cuota en vivo 1,05 (`e6ff429`) | una selección en vivo a 1,04 se rechaza, a 1,05 se acepta; pre-partido a 1,04 se acepta | [ejecución](docs/test-evidence/20261221T0110-T169-live-floor-on-deployed-pass.txt) |
| Failover con tráfico: una API, una web, un conector del túnel, todas las réplicas de la API, PostgreSQL (SIGKILL), reinicio de todos los contenedores | 4.092 ciclos de apuesta, 0 perdidos, 40 de 40 billeteras exactas; **hay corte mientras están caídas todas las réplicas de la API o PostgreSQL**; hubo que volver a arrancar los contenedores matados | [ejecución](docs/test-evidence/20261221T0037-T159-failover-deployed-run4-pass.txt), [prueba SQL del lado del servidor de la corrida anterior](docs/test-evidence/20261221T0045-T159-failover-deployed-run3-script-accounting-FAIL.txt) |
| 100 req/s durante 120 s por la URL pública | 13.000 requests, p99 47 ms, sin 429 ni 503, 836 billeteras con 0 diferencias | [ejecución](docs/test-evidence/20261221T0038-T159-public-load-100rps-120s-pass.txt) |
| Límite diario de pérdida neta | frena exactamente en 25.000,00 (`DAILY_LOSS_LIMIT`) | [ejecución](docs/test-evidence/20261221T0043-T159-verify-deployed-daily-limit-pass.txt) |
| Front y back office en los hosts públicos, `en`, `es`, `pt` | pasan 12 tests, 3 salteados (flujos de apuesta) | [ejecución](docs/test-evidence/20261221T0128-T170-deployed-check-final-pass.txt) |

## Verificar en 10 minutos

1. **Qué versión corre.** Abrir <https://gannar.sealwise.org/health>: responde el commit del deploy. Compararlo con `git log -1` de este repositorio; este README describe el repositorio, y solo un commit igual significa que la URL tiene todo lo descrito.
2. **Dinero, a mano (3 min).** En el front del jugador elegir una cuota, entrar como `player1` (`player-demo`) y apostar `10`: el stake queda retenido al instante. Apostar `900`: rechazada, con el motivo, y el saldo no se mueve.
3. **Riesgo, a mano (3 min).** En el back office (`operator` / `operator-demo`) abrir esa decisión rechazada (cada límite evaluado, score, señales, nivel, versión del conjunto de reglas); después publicar un stake máximo menor en **Rules** y apostar de nuevo.
4. **Carga y consistencia (2 min).** Desde **Overview** iniciar el simulador por 30 s; termina con la reconciliación de su propia corrida (libro contra saldos, sin saldo negativo, nada cobrado dos veces).
5. **Los mismos controles desde una terminal (2 min):** `node scripts/smoke-public.ts --url https://gannar.sealwise.org --backoffice-url https://gannar-backoffice.sealwise.org` (24 controles). k6 y la API del provider necesitan la provider key, que se envía en privado.
6. **Tráfico de provider:** comandos `curl` y `node scripts/review-traffic.ts` en el [recorrido de la API del provider](docs/reviewer-guide.md#provider-api-walkthrough) (en inglés).

Credenciales, límites que se pueden alcanzar y la prueba de cada línea de la rúbrica: [`docs/reviewer-guide.md`](docs/reviewer-guide.md) (en inglés). Lo que un lector escéptico atacaría y nuestra respuesta: [`docs/self-check.md`](docs/self-check.md) (en inglés).

Cómo leer este archivo: cada número enlaza a la ejecución guardada que lo produjo (`docs/test-evidence/`, ejecuciones escritas por `scripts/evidence.ts`; las ejecuciones fallidas y en rojo se conservan junto a las verdes). Todo lo que no se midió figura en [Limitaciones conocidas](#limitaciones-conocidas).

| Mapa | |
|---|---|
| Specs y criterios de aceptación | [`specs/`](specs/) ([001 requisitos](specs/001-challenge-requirements.md), [002 riesgo](specs/002-risk-model.md), [003 API de la billetera](specs/003-wallet-api.md), [004 apps](specs/004-apps.md), [005 deploy y operación](specs/005-deploy-and-ops.md)) |
| Contrato de la API (congelado) | [`contracts/openapi.yaml`](contracts/openapi.yaml) |
| Explorador de la API (Swagger UI) | `/docs` en el host del jugador, y el contrato en `/openapi.yaml` (desde el próximo despliegue) |
| Cada decisión, con las alternativas descartadas | [`docs/decisions.md`](docs/decisions.md) |
| Plan de tareas y bitácora del loop | [`IMPLEMENTATION_PLAN.md`](IMPLEMENTATION_PLAN.md) |
| Cómo se usó la IA | [`AI.md`](AI.md) (resumen), [`docs/ai-log.md`](docs/ai-log.md) (por tarea) |
| Señales por perfil del simulador (medido, con los puntos débiles) | [`docs/risk-signal-hits.md`](docs/risk-signal-hits.md) (en inglés) |
| Modelo de amenazas y revisión de seguridad | [`docs/threat-model.md`](docs/threat-model.md), [`docs/security-review.md`](docs/security-review.md) |
| Costo mensual en AWS | [`docs/aws-cost.md`](docs/aws-cost.md) |
| Ejecuciones guardadas de tests, carga y caídas | [`docs/test-evidence/`](docs/test-evidence/), empezar por el [índice de evidencia](docs/test-evidence/INDEX.md) (ejecuciones clave por categoría de la rúbrica, con los fallos incluidos; en inglés) |
| Criterios de aceptación a tests y ejecuciones | [`docs/ca-traceability.md`](docs/ca-traceability.md) (cada CA de los specs 001-005: test, ejecución guardada, estado honesto; en inglés) |
| Guion del video de demo | [`docs/video-script.md`](docs/video-script.md) |

## Acceso a la demo

| Qué | Dónde |
|---|---|
| Front del jugador (sportsbook, cupón de apuestas, dinero simulado) | <https://gannar.sealwise.org> |
| Back office (reglas, niveles, simulador, conciliación) | <https://gannar-backoffice.sealwise.org> |
| Operador (puede editar reglas y forzar niveles) | `operator` / `operator-demo` |
| Viewer (solo lectura) | `viewer` / `viewer-demo` |
| Jugador (cinco cuentas de demo fijas, sin registro) | `player1` ... `player5` / `player-demo` |

- Las credenciales de la demo son públicas a propósito (spec 004), para que el operador pueda cambiar las reglas globales. **Las reglas y cada override de jugador se restauran a la línea base cada hora** mediante un job que publica la línea base como una nueva versión del conjunto de reglas, auditada (D126). Los shards de liability por evento del deploy (K = 8) se mantienen, y también un tope por evento que se haya subido, porque el editor de reglas no puede bajarlo con shards (D151). Los saldos, el ledger y las decisiones nunca se tocan.
- **Dos hosts, un solo deploy** (D914, D916): el host del jugador sirve solo las rutas del jugador y el host del back office solo `/backoffice*`, la API del operador y el simulador; una ruta del otro host es un `404` pelado, y las cookies son por host. Ambas cosas se aplican en la app y en Caddy, y se verifican desde afuera con el smoke público (más abajo).
- **Jugadores de demo fijos, sin registro** (D924): se puede mirar partidos y cuotas sin entrar; elegir una cuota o apostar pide login con `player1`..`player5` (contraseña pública, plata simulada, visibles en la pantalla de login). La sesión es un JWT HS256 (`jose`, algoritmo fijo, emisor, audiencia y vencimiento verificados, 8 h) en una cookie `__Host-` HttpOnly Secure SameSite=Lax; cerrar sesión revoca ese token (por su `jti`) y `POST /api/player/logout-all` cierra todas. El BFF solo deja que una sesión actúe sobre su propio jugador.
- Los resultados de los partidos de la demo se sortean con un secreto del servidor, así que un visitante no puede calcular el resultado de un partido a partir de su id público (D127).

## Para reviewers: carga contra la URL pública, límites por IP, prueba de cada criterio

**Claves.** Las cuentas de demo de arriba son públicas. La provider key (rutas `/v1/*`) se envía en privado y no está en el repositorio.

```
# tráfico de provider con controles de dinero (Node 24, sin instalar nada, sin Docker)
PROVIDER_KEY=<key> node scripts/review-traffic.ts --url https://gannar.sealwise.org
# flujo k6 como un navegador por el host público, sin clave (necesita Docker; docs/public-load-test.md)
node loadtest/run.ts public --url https://gannar.sealwise.org --rate 60 --duration 3m
# escenario k6 de provider contra la URL pública, con la clave privada (necesita Docker)
PROVIDER_KEY=<key> API_URL=https://gannar.sealwise.org BACKOFFICE_URL=https://gannar-backoffice.sealwise.org OPERATOR_USER=operator OPERATOR_PASSWORD=operator-demo node loadtest/run.ts reserve-1000rps --rate 20 --duration 1m
```

El último comando **no se ha corrido contra la URL pública**. El host del jugador no sirve la API del operador, así que el runner inicia sesión y lee la reconciliación por el host del back office (`BACKOFFICE_URL`). El primer comando se corrió contra el `57d6997` desplegado y pasó 13 de 13 ([ejecución](docs/test-evidence/20261221T0336-T175-review-traffic-57d6997-pass.txt)).

**Límites por IP, y por qué.** La demo es un sitio compartido en un solo host casero, con contraseñas públicas, así que un visitante no debe poder quitárselo a los demás ni adivinar contraseñas. La app web permite 300 solicitudes y 20 logins por minuto por dirección en cada una de sus 2 réplicas (`429` con `Retry-After`); cinco contraseñas erróneas de una cuenta desde una dirección la bloquean un minuto; el simulador del navegador tiene un tope de 200 solicitudes por segundo, 120 segundos y 200 jugadores, una corrida a la vez. Estos límites no son la capacidad del servicio: esa se mide con k6 en el stack local ([Rendimiento medido](#rendimiento-medido-15-puntos)).

**Dónde se prueba cada criterio de aceptación:** [`docs/ca-traceability.md`](docs/ca-traceability.md) (en inglés).

## Inicio rápido (local)

Requisitos: Docker, Node 24 para los scripts del repositorio. **El toolchain de JS solo corre en un contenedor, mediante `scripts\pnpm.cmd`** (Windows; conventions/09). Nunca ejecutar `pnpm` en el host.

**Linux y macOS:** `scripts\pnpm.cmd` es un archivo batch de Windows (existe porque Windows Smart App Control bloquea los binarios nativos del toolchain en el host del autor); solo envuelve `pnpm` en un contenedor Linux. En cualquier otro sistema se ejecuta `pnpm` directamente: Node 24 y `corepack enable` (el repositorio fija `pnpm@10.6.4`), y se reemplaza `scripts\pnpm.cmd` por `pnpm` en los comandos de abajo, por ejemplo `pnpm install --frozen-lockfile` y `pnpm -r test`. Cambian dos detalles: levantar primero el Postgres de desarrollo y exportar `TEST_DATABASE_ADMIN_URL=postgres://gannar:gannar_dev@127.0.0.1:5440/postgres` (sin eso los tests buscan `host.docker.internal`, que solo resuelve dentro del contenedor de Windows), y el `--base-url` del simulador pasa a ser `http://127.0.0.1:8080`. Los tests end to end necesitan el Chromium de Playwright (`pnpm exec playwright install chromium`). Los comandos `node scripts/*.ts` y `node loadtest/*.ts` corren tal cual en cualquier sistema con Node 24 y Docker (k6 corre en su propio contenedor; `scripts/check-quality.ts` ya usa `pnpm` directo fuera de Windows). El helper solo de PowerShell `scripts/launch-agent.ts` pertenece al flujo de trabajo de autoría y no hace falta para ejecutar ni revisar el proyecto.

```
scripts\pnpm.cmd install --frozen-lockfile
scripts\pnpm.cmd -r typecheck
scripts\pnpm.cmd -r lint
scripts\pnpm.cmd -r test            # needs the dev Postgres: docker compose -f infra/dev/docker-compose.yml up -d

# Multi-replica stack (T14): PostgreSQL 17, 3 API replicas, Caddy on 127.0.0.1:8080
docker compose -f infra/dev/docker-compose.stack.yml up -d --build --wait
docker compose -f infra/dev/docker-compose.stack.yml --profile web up -d --build   # optional: 2 web replicas
node scripts/smoke.ts               # brings the stack up if needed, then 24 checks (round trip, replays, reconciliation)
node scripts/smoke-public.ts --url https://gannar.sealwise.org --backoffice-url https://gannar-backoffice.sealwise.org   # 24 checks over the public hosts
node scripts/latency-public.ts --url https://gannar.sealwise.org --seconds 600 --rps 4    # one paced demo player; exit 1 if bet, settle or wallet p99 >= 300 ms (D148)
scripts\pnpm.cmd --filter simulator start -- --base-url <url> --provider-key <key> --seed 7 --rate 50 --duration 30 --chaos   # simulator (also on the back office Overview); <url> as seen from the container
node scripts/check-quality.ts       # react-doctor + nestjs-doctor (see Gates de calidad del código)

# Load tests (k6 runs in a pinned container); bash syntax, PROVIDER_KEY is the stack's provider key
PROVIDER_KEY=gannar-stack-provider-key-dev-0001 OPERATOR_USER=operator OPERATOR_PASSWORD=operator-demo node loadtest/run.ts all
node loadtest/run.ts all --scale 0.05 --duration 30s     # quick run at 5% of the rate
node loadtest/chaos/crash-mid-batch.ts                   # 20,000 results with SIGKILL of replicas and of Postgres
node loadtest/run.ts chaos                               # kill-replica and restart-stack under load
node scripts/evidence.ts <task-id> <name> -- <command>   # run any command and save it in docs/test-evidence/
```

Cada ejecución de k6 escribe `docs/test-evidence/<stamp>-T16-<scenario>.md` con los umbrales y el resultado de la conciliación. El smoke check del stack está guardado en [`20261218T1443-T40a-stack-smoke-pass.txt`](docs/test-evidence/20261218T1443-T40a-stack-smoke-pass.txt); el smoke del compose de producción, en [`20261218T1452-T19-prod-smoke-final-pass.txt`](docs/test-evidence/20261218T1452-T19-prod-smoke-final-pass.txt).

## Arquitectura

- **Diagrama 1, sistema** (componentes, recorrido de la apuesta reserve -> debit -> settle con reintentos, eventos fuera de orden, seis escenarios de falla, cada uno enlazado al criterio que lo prueba): [`docs/diagrams/01-system.md`](docs/diagrams/01-system.md).
- **Diagrama 2, producción en AWS** (fuente draw.io [`02-aws-production.drawio`](docs/diagrams/02-aws-production.drawio), exportaciones [PNG](docs/diagrams/02-aws-production.png) / [SVG](docs/diagrams/02-aws-production.svg), justificación por servicio y alternativas descartadas): [`docs/diagrams/02-aws-production.md`](docs/diagrams/02-aws-production.md).
- **Costo mensual en AWS, ambas regiones** (On-Demand, lista pública de precios leída el 2026-12-17, cada precio unitario en la tabla): **US$1.742,50/mes en us-east-1 y US$2.728,94/mes en sa-east-1 (+57%)** - [`docs/aws-cost.md`](docs/aws-cost.md). Los supuestos (1.000 req/s durante 3 h al día, 50 req/s el resto) están en ese archivo; el p99 en AWS no se midió. El diseño sirve los dos hostnames públicos como la demo ([D918](docs/decisions.md)). **Recomendación para jugadores colombianos: us-east-1.** Es la región más barata según nuestras propias cifras (US$1.742,50 contra US$2.728,94 al mes) y desde Bogotá suele quedar más cerca que sa-east-1, con CloudFront y sus ubicaciones de borde en Bogotá por delante. Es una recomendación, no una medición: no se midió aquí la latencia desde Colombia a ninguna de las dos regiones.

Stack (D006): NestJS 11 sobre Fastify, TypeScript en todas partes, PostgreSQL 17 con los pasos críticos para el dinero en PL/pgSQL (D007); Next.js 16, Tailwind v4, shadcn/Radix, lucide-react, TanStack Query, Zustand; UI en `en`, `es`, `pt`. Deploy de la demo: host BOSGAME detrás de Cloudflare Tunnel, dos hostnames (D004, D914); diseño de producción: AWS (diagrama 2).

**Demo desplegada, como se verificó.** Un solo host corre todo el stack: un proxy delante de 3 réplicas de la API, las réplicas web, dos conectores de Cloudflare Tunnel y un PostgreSQL. HTTP plano en los dos hostnames responde `308` a HTTPS mediante una regla de redirección de Cloudflare ([cómo y cómo deshacerla](docs/deployed-verification.md), comprobado en [la corrida de verificación](docs/test-evidence/20261221T0108-T169-verify-deployed-e6ff429-pass.txt)). El deploy además aplica los scripts de operación idempotentes, entre ellos el que publica el piso de cuota en vivo como una versión auditada del conjunto de reglas ([D182](docs/decisions.md), [`deploy-ops`](docs/test-evidence/20261221T0008-T166-deploy-ops-pass.txt)); en el servidor es la versión 3 del conjunto de reglas ([ejecución](docs/test-evidence/20261221T0110-T169-live-floor-on-deployed-pass.txt)).

```
apps/api  apps/web  apps/simulator  packages/{contracts,ui,i18n}  loadtest/{k6,chaos}  infra/{dev,prod}
```

## Consistencia del dinero (25 puntos)

Las reglas están en [`conventions/03-money-and-consistency.md`](conventions/03-money-and-consistency.md). Cada garantía de abajo dice cómo se hace cumplir y cómo se prueba. **Todo test de dinero termina con la verificación de conciliación, y cada garantía también se mostró fallando contra una implementación ingenua** (las ejecuciones en rojo están guardadas), de modo que una ejecución verde significa algo.

| Garantía | Cómo se sostiene | Cómo se prueba |
|---|---|---|
| **Sin saldo negativo, sin gastar fondos retenidos** | `FOR UPDATE` sobre la fila de la billetera, constraints `CHECK` sobre balance y held, una fila de ledger append-only por movimiento | Tests de constraints (T03: [`0045-T03-schema-pass`](docs/test-evidence/20261218T0045-T03-schema-pass.txt), 74 tests). 200 reserves concurrentes de un mismo jugador: solo se aceptan los que alcanza el saldo; la versión ingenua acepta 200 de 200 y rompe 192 débitos ([`1011-T11-same-player-naive-red-FAIL`](docs/test-evidence/20261218T1011-T11-same-player-naive-red-FAIL.txt)) |
| **Los límites duros nunca se superan bajo concurrencia, ni por 1 centavo** | Límites evaluados dentro de la transacción de la billetera; liability del evento mediante un `UPDATE ... WHERE used + x <= cap` condicional, filas de evento bloqueadas en orden ascendente de id (sin deadlocks) | Suite de concurrencia ([`1013-T11-concurrency-pass`](docs/test-evidence/20261218T1013-T11-concurrency-pass.txt), [ejecución del lane](docs/test-evidence/20261218T1017-T11-concurrency-lane-pass.txt)). Rojos ingenuos: [liability del evento 131,57 sobre un tope de 100,00](docs/test-evidence/20261218T1011-T11-event-liability-naive-red-FAIL.txt), [locks multi-evento](docs/test-evidence/20261218T1012-T11-multi-event-locks-naive-red-FAIL.txt) |
| **Sin cobro duplicado, con reintentos, duplicados concurrentes o tras un reinicio** | La idempotency key se reclama primero bajo una clave única `(operation, reserveId)` con el hash canónico del payload; la respuesta se guarda una sola vez (write-once); la misma key con otro payload es `409` (D106) | T06 ([`0218-T06-idempotency-pass`](docs/test-evidence/20261218T0218-T06-idempotency-pass.txt)): 100 reserves idénticos concurrentes, replays también tras reiniciar la API. Rojo ingenuo sin clave única: [fallan 13 de 19](docs/test-evidence/20261218T0214-T06-idempotency-naive-red-FAIL.txt). Retry storm, cada request enviado 3 veces: [`1011-T11-retry-storm-naive-red`](docs/test-evidence/20261218T1012-T11-retry-storm-naive-red-FAIL.txt) vs la suite que pasa; bajo carga, el `retry-storm` de k6 tiene `double_applied == 0` ([ejecución final de k6](docs/test-evidence/20261218T1500-T16-k6-final-pass.txt)) |
| **Resultados fuera de orden o tardíos** | Un settle antes del debit aplica un debit implícito (D008); los eventos de una apuesta desconocida se estacionan en un inbox durable y se drenan cuando llega el reserve; un debit tardío responde `200 ALREADY_APPLIED`; un cancel antes del reserve deja un tombstone | Rojos de T05 en cada caso ([operaciones](docs/test-evidence/20261218T0125-T05-operations-red-FAIL.txt), [settle antes del debit](docs/test-evidence/20261218T0125-T05-settle-before-debit-red-FAIL.txt), [estacionados](docs/test-evidence/20261218T0125-T05-parked-red-FAIL.txt)) y luego [verde](docs/test-evidence/20261218T0220-T06-full-pass.txt), más los rojos ingenuos en `0129-T05-*-naive-red-FAIL` |
| **Nada se pierde ni se duplica en una caída** | El commit del dinero y la respuesta guardada son una sola transacción; el provider reenvía las llamadas sin respuesta con las mismas keys | **20.000 settles más 6.000 debits tardíos en 58,3 s con las 3 réplicas de la API con SIGKILL a mitad del lote y Postgres con SIGKILL por separado: 0 perdidos, 0 duplicados, 0 de 4.000 billeteras difieren** ([`1115-T15-crash-mid-batch-pass`](docs/test-evidence/20261218T1115-T15-crash-mid-batch-pass.txt), [resumen](docs/test-evidence/20261218T1115-T15-crash-mid-batch.md)). **La misma ejecución contra un settle ingenuo paga 613 apuestas dos veces y deja 582 de 4.000 jugadores mal** ([`1113-T15-crash-mid-batch-red-FAIL`](docs/test-evidence/20261218T1113-T15-crash-mid-batch-red-FAIL.txt)); la conciliación propia de la API igual decía OK ahí, y por eso el veredicto también compara contra lo que espera el provider (de dos lados, D116) |
| **Caos bajo carga (D119)** | Una réplica perdida detrás del balanceador es invisible para el cliente (Caddy reintenta los POST porque cada llamada tiene una idempotency key y el body está en buffer) | Cada una de las 3 réplicas con SIGKILL, con 25 s de separación, bajo k6 más un provider testigo: **0 requests fallidos, 0 s de ventana de error por kill, dinero exacto** ([`1346-T17-kill-replica-pass`](docs/test-evidence/20261218T1346-T17-kill-replica-pass.md), [ejecución de caos](docs/test-evidence/20261218T1349-T17-chaos-pass.txt)). Rojo: un settle ingenuo bajo el mismo caos paga doble 106 apuestas ([`1238-T17-chaos-naive-red-FAIL`](docs/test-evidence/20261218T1238-T17-chaos-naive-red-FAIL.txt)). Los reinicios de Postgres y del stack completo no son invisibles (unos 14-19 s de 503/errores de conexión en el cliente); el dinero sigue exacto ([`1348-T17-restart-stack-pass`](docs/test-evidence/20261218T1348-T17-restart-stack-pass.md)) |
| **Conciliación** | Una consulta de snapshot de solo lectura verifica: billetera = apertura + ledger, held = holds abiertos, sin negativos, exposición y liability del evento dentro de los topes; la sirve `GET /v1/backoffice/reconciliation` y es la verificación final de 16 archivos de tests de dinero (D107) | [`0532-T07-reconciliation-pass`](docs/test-evidence/20261218T0532-T07-reconciliation-pass.txt); se mostró que detecta cada tipo de corrupción inyectada ([ejecución en rojo](docs/test-evidence/20261218T0225-T07-reconciliation-detects-corruption-red-FAIL.txt)); cada escenario de k6 termina con una conciliación limpia |
| **Base de datos caída es `503`, no corrupción ni `500`** | Los errores de conexión se mapean a `503 OVERLOADED` + `Retry-After` (D117) | [`1127-T15a-db-down-pass`](docs/test-evidence/20261218T1127-T15a-db-down-pass.txt) |

Las reglas de idempotencia y de orden completas: [spec 003](specs/003-wallet-api.md).

## Modelo de riesgo (20 puntos)

Modelo completo y criterios de aceptación: [`specs/002-risk-model.md`](specs/002-risk-model.md) (decisiones [D111](docs/decisions.md), [D121](docs/decisions.md), [D122](docs/decisions.md), [D109](docs/decisions.md)). Dos capas, para que lo que debe ser exacto sea exacto y lo que es criterio siga siendo editable:

1. **Límites duros** (se verifican de forma atómica dentro de la transacción de la billetera; cada rechazo guarda el límite, el valor y el porqué). Valores base del conjunto de reglas v1, escalados por el nivel del jugador:

| Reason code | Regla (nivel LOW) | Por qué |
|---|---|---|
| `INSUFFICIENT_FUNDS` | stake > balance - held | nunca negativo |
| `STAKE_BELOW_MIN` / `STAKE_ABOVE_MAX` | 0,10 / 500,00 (en vivo 250,00) | polvo y sondeo / limita la pérdida de una sola apuesta; los precios en vivo se mueven más rápido |
| `PAYOUT_ABOVE_MAX` | 50.000,00 por apuesta | limita la liability de una sola apuesta |
| `PLAYER_EXPOSURE_LIMIT` | 100.000,00 de liability neta abierta por jugador | lo que una cuenta puede ganar de una vez |
| `EVENT_LIABILITY_LIMIT` | 2.000.000,00 por evento (la liability neta completa se carga a cada evento de una combinada: conservador a propósito) | pérdida correlacionada en un mismo partido |
| `VELOCITY_LIMIT` | 20 apuestas en 10 s | bots y ráfagas |
| `DAILY_LOSS_LIMIT` | la pérdida neta del día UTC más este stake supera 25.000,00 | acota lo que un jugador pierde en un día, cosa que no hace ningún tope por apuesta ni por apuestas abiertas (D171) |
| `TOO_MANY_SELECTIONS`, `ODDS_OUT_OF_RANGE`, `DUPLICATE_SELECTION`, `CURRENCY_MISMATCH` | 10; 1,01-1000,00 (desde 1,05 si alguna selección es en vivo, una regla publicada después de v1, D182); mismo evento+mercado dos veces; moneda de la billetera | entrada inválida o correlacionada; un lado en vivo casi seguro no es un mercado que una casa deje abierto |
| `PAYOUT_MISMATCH` | el payout declarado difiere de stake x producto(odds) en más de 1 centavo | el provider no puede declarar de menos la liability |
| `PLAYER_BLOCKED` | nivel BLOCKED | bloqueo por operador o por score |
| `MARKET_SUSPENDED`, `ODDS_CHANGED` | en los partidos de la demo: el mercado no se ofrece (el juego en vivo lo cerró) o el precio no es el actual | el precio es del servidor; no se apuesta sobre lo que ya pasó (D132, D146) |
| `EVENT_CLOSED` | el jugador ya liquidó ese partido, así que conoce el resultado | no se apuesta sobre un resultado conocido (D134, D137) |
| `SAME_EVENT_LEGS` | dos mercados del mismo partido en una apuesta | las selecciones correlacionadas no se multiplican como si fueran independientes (D134) |

2. **Score de comportamiento y nivel.** Siete señales calculadas a partir de contadores móviles (EWMA y ventanas fijas, nunca un escaneo):

| Señal | Condición (v1) | Puntos |
|---|---|---|
| `STAKE_SPIKE` | stake >= 5x / >= 10x la EWMA del jugador (>= 5 apuestas de historial) | 20 / 35 |
| `SHARP_PROFIT` | ratio de ganancia sobre las últimas 50 liquidadas >= 0,5 / >= 1,0 (>= 20 liquidadas) | 25 / 40 |
| `LIVE_HEAVY` | proporción de apuestas en vivo sobre las últimas 50 >= 0,8 | 10 |
| `BURST_CADENCE` | >= 10 / >= 20 apuestas en 10 s | 15 / 30 |
| `LIMIT_PROBING` | >= 3 rechazos por límite en 5 min | 20 |
| `LONGSHOT_ACCA` | la proporción de apuestas con cuota combinada >= 50 es >= 0,5 | 10 |
| `HIGH_REJECT_RATIO` | rechazadas / solicitudes >= 0,5 en las últimas 20 | 10 |

Score = min(100, suma). **LOW 0-24 (x1,0), MEDIUM 25-49 (x0,5), HIGH 50-74 (x0,2), BLOCKED >= 75 u override del operador (rechaza todo).** El multiplicador escala los topes de dinero y la velocity. **La escalada es inmediata; la desescalada solo después de 15 minutos de cool-down por debajo del umbral**, para que un jugador que sondea no pueda oscilar entre niveles. Los umbrales y puntos de cada señal están en el conjunto de reglas, de modo que se pueden justificar y ajustar contra los perfiles del simulador en vez de estar escritos a fuego en el código.

3. **Reglas en runtime con auditoría.** Un conjunto de reglas es un documento JSON inmutable y versionado. El operador publica una nueva versión con un motivo obligatorio; los conjuntos inválidos se rechazan con errores por campo; un `baseVersion` desactualizado es `409`, y de 12 publicaciones concurrentes gana exactamente una. Cada réplica la toma mediante `LISTEN/NOTIFY` más un poll de 5 s, sin reiniciar. El `rule_audit` append-only guarda quién, cuándo, antes, después, diff y motivo. Cada decisión guarda la versión del conjunto de reglas, el score, las señales y las verificaciones de límites, y el back office muestra la explicación por apuesta. Un operador puede fijar o quitar el nivel de un jugador con un motivo, también auditado.

Prueba: cada señal marca su perfil del simulador y un jugador casual se mantiene en LOW ([`0932-T10-risk-pass`](docs/test-evidence/20261218T0932-T10-risk-pass.txt), antes 34 fallas de aserción en rojo); publicación de reglas, auditoría, versión desactualizada y concurrencia ([`0801-T09-rules-pass`](docs/test-evidence/20261218T0801-T09-rules-pass.txt), rojo ingenuo de publicación concurrente [ganan 3 de 12](docs/test-evidence/20261218T0557-T09-rules-concurrency-naive-red-FAIL.txt)); escalado por nivel dentro de SQL mostrado contra una variante ingenua que no escala ([`1402-T40a-level-scaling-naive-red-FAIL`](docs/test-evidence/20261218T1402-T40a-level-scaling-naive-red-FAIL.txt)).

**Por qué estos números** ([`docs/risk-justification.md`](docs/risk-justification.md), en inglés; solo datos simulados): con los límites de LOW una apuesta le cuesta a la casa como máximo 49.999,90, las apuestas abiertas de un jugador 100.000 y un evento 2.000.000; un jugador pierde como máximo 25.000,00 netos en un día UTC (D171). Ninguna señal sola puede llevar a HIGH o BLOCKED. Con 200 semillas y 15 minutos simulados, el 19% de los jugadores casuales llega a MEDIUM por un acierto de cuota larga (más en sesiones largas), sin que se rechace por eso ninguna de sus apuestas (0%), así que se mantiene el valor por defecto (D165); los high rollers son el falso positivo caro (87% en MEDIUM o más, 23% de sus apuestas rechazadas a causa del nivel).

## Rendimiento medido (15 puntos)

**La respuesta corta.** En una PC de desarrollo sin otro uso, el código final pasa todos los umbrales a 1.000 req/s durante 5 minutos. A 1.200 req/s una ejecución pasa y otra falla, así que no es un pase seguro. No pasa todo: `hot-event` falla su límite de iteraciones descartadas, 1.500 req/s falla, y el host de la demo es mucho más lento (**unas 200 a 300 req/s**, sobre un commit anterior). El dinero concilió después de cada ejecución que llegó a la conciliación.

**Ejecuciones finales, PC de desarrollo** (16 núcleos, sin otro uso, 3 réplicas, K = 8, k6 en la misma máquina, 2026-12-20). La suite a 1.000 req/s está guardada como [fallida](docs/test-evidence/20261220T1939-T150-suite-1000-FAIL.txt) por `hot-event`; los otros cuatro escenarios pasan todos los umbrales.

| Escenario (tasa completa) | p99 de reserve | Resultado |
|---|---|---|
| `reserve-1000rps`, 1.000 req/s, 5 min | 90,8 ms (debit 27,6 ms), 995,7 req/s | pasa ([ejecución](docs/test-evidence/20261220T1930-T16-reserve-1000rps.md)) |
| `reserve-1000rps` a 1.200 req/s, 5 min, primera ejecución | 307,1 ms (debit 128,2 ms), 1.192,4 req/s, sin errores del servidor | **falla**: p99 de reserve, 612 iteraciones descartadas, límite 360 ([ejecución](docs/test-evidence/20261220T1919-T16-reserve-1000rps.md)) |
| `reserve-1000rps` a 1.200 req/s, 5 min, segunda ejecución | 89,9 ms (debit 35,5 ms), 1.194,8 req/s | pasa ([ejecución](docs/test-evidence/20261220T1925-T16-reserve-1000rps.md)) |
| `hot-event` | 244,4 ms, sin requests fallidos | **falla**: 123 iteraciones descartadas, límite 60 ([ejecución](docs/test-evidence/20261220T1935-T16-hot-event.md)) |
| `same-player-burst` | 286,3 ms | pasa ([ejecución](docs/test-evidence/20261220T1936-T16-same-player-burst.md)) |
| `retry-storm` | 15,1 ms | pasa ([ejecución](docs/test-evidence/20261220T1936-T16-retry-storm.md)) |
| `settle-storm` | 112,6 ms (settle 19,7 ms) | pasa ([ejecución](docs/test-evidence/20261220T1937-T16-settle-storm.md)) |

- **A 1.200 req/s hay poco margen.** Además de las dos ejecuciones de arriba, se conserva un [pase anterior sobre un commit más viejo](docs/test-evidence/20261220T1327-T143-official-1200-pass.txt) (p99 92,8 ms); no describe el código final.
- **1.500 req/s falla.** No se volvió a correr sobre el código final: las últimas corridas, de 2 minutos cada una, son anteriores al contador de decisiones (D179) y fallan el p99 de reserve y las iteraciones descartadas, sin errores del servidor ([1](docs/test-evidence/20261220T1651-T147-ab-base-1-FAIL.txt), [2](docs/test-evidence/20261220T1657-T147-ab-base-3-FAIL.txt)). Un diagnóstico anterior vio PostgreSQL limitado por CPU, commits en cola en el flush del WAL y k6 compitiendo por la misma máquina ([ejecución](docs/test-evidence/20261220T1306-T143-stalls-1500-FAIL.txt)).
  - Menos viajes en la actualización de riesgo pasó el p99 de reserve y siguió descartando iteraciones ([1](docs/test-evidence/20261220T1654-T147-ab-t147-2-FAIL.txt), [2](docs/test-evidence/20261220T1700-T147-ab-t147-4-FAIL.txt)). No está en main: a 1.200 req/s el código con ese cambio descartó requests con 503 y el anterior no (D180).
  - Esperar menos en los commits no dio una ganancia medible (D176), y ningún otro ajuste de réplicas, pool o memoria fue mejor (D177).
- **El caos pasó** en la misma máquina ([ejecución](docs/test-evidence/20261220T1946-T150-chaos-pass.txt)): `kill-replica` 0 fallidos de 88.015 requests (p99 de reserve 73 ms), `replica-down` 0 fallidos de 88.022 (43 ms), `restart-stack` con el dinero intacto y 27,6% de requests fallidos mientras PostgreSQL o el stack estaban caídos. La [prueba de caída](docs/test-evidence/20261220T1949-T150-crash-pass.txt) con 20.000 resultados pasó sobre el mismo código.

**Antes de las ejecuciones finales, el mismo día, sobre `7bed6e2`** (se conservan). Las dos suites están guardadas como fallidas ([ejecución 1](docs/test-evidence/20261220T0228-T127-clean-k6-all-1-FAIL.txt), [ejecución 2](docs/test-evidence/20261220T0237-T127-clean-k6-all-2-FAIL.txt)). p99 de reserve; los umbrales son los de la tabla de más abajo.

| Escenario (tasa completa) | Ejecución 1 | Ejecución 2 |
|---|---|---|
| `reserve-1000rps`, 5 min | **falla**: p99 319,2 ms, iteraciones descartadas, 994,3 req/s | pasa: p99 31 ms, 996 req/s |
| `hot-event` | pasa: p99 171,4 ms | **falla**: p99 671,6 ms, iteraciones descartadas |
| `same-player-burst` | pasa: p99 215,1 ms | pasa: p99 253,9 ms |
| `retry-storm` | pasa: p99 14,2 ms | pasa: p99 15,8 ms |
| `settle-storm` | pasa: p99 237,9 ms | pasa: p99 25,5 ms |

- **No está probado que `hot-event` esté arreglado.** El cambio de T127 (una sola espera por contador de evento, D168) estaba en ese código; el escenario pasó una vez y falló otra, y en la ejecución final de arriba sigue fallando por iteraciones descartadas.
- **1.100 req/s no pasó:** 1.092,6 req/s durante 5 min, p99 de reserve 339,3 ms e iteraciones descartadas por encima del límite, sin 5xx, conciliación limpia ([ejecución](docs/test-evidence/20261220T0249-T128-clean-rate-steps-pass.txt); el archivo dice `pass` porque el script salió con 0; los umbrales de k6 que están adentro fallaron).
- **El caos también pasó** entonces ([ejecución](docs/test-evidence/20261220T0243-T127-clean-chaos-all-pass.txt)): `kill-replica` 0 fallidos de 88.017 requests (p99 de reserve 60 ms), `replica-down` 0 fallidos de 88.023 (36 ms), `restart-stack` con el dinero intacto y 22,5% de requests fallidos mientras PostgreSQL estaba caído.

**Host de la demo** (medido sobre un commit anterior al de las ejecuciones finales; Ryzen 3 5400U, 4 núcleos y 8 hilos, una copia descartable del stack en `108a439`, k6 en los mismos 4 núcleos, así que el generador compite con el servicio). Solo se corrió `reserve-1000rps`:

| Ofrecido | Logrado | p99 reserve / debit | Resultado | Conciliación |
|---|---|---|---|---|
| 200 req/s, 2 min | 198,9/s | 10,3 / 4,7 ms | pasa (una ejecución) | limpia ([ejecución](docs/test-evidence/20261220T0311-T128-bosgame-rate-idle-pass.txt)) |
| 300 req/s, 2 min | 297,5/s | 320,4 / 44,6 ms | **falla**: p99, iteraciones descartadas | limpia ([mismo archivo](docs/test-evidence/20261220T0311-T128-bosgame-rate-idle-pass.txt)) |
| 300 req/s, línea de tiempo por segundo | 298/s | bajo 300 ms | **falla**: 70 iteraciones descartadas (límite 45), en dos trabas | no se corrió ([ejecución](docs/test-evidence/20261220T0314-T128-bosgame-timeline-300-FAIL.txt)) |
| 300 req/s, 2 min, host todavía cargado | 291,8/s | 3.728 / 769 ms | **falla** | limpia ([ejecución](docs/test-evidence/20261220T0305-T128-bosgame-rate-capacity-pass.txt)) |
| 1.000 req/s, 5 min | 960/s | más de 300 ms | **falla**: requests fallidos, 5xx, p99, descartadas | **no se llegó**: el runner se detuvo por un error de permisos de archivo ([ejecución](docs/test-evidence/20261220T0257-T128-bosgame-k6-all-FAIL.txt)) |
| 1.100 req/s, 5 min, host todavía cargado | 1.036,8/s | más de 300 ms | **falla** | **no se llegó**, mismo error ([ejecución](docs/test-evidence/20261220T0302-T128-bosgame-rate-steps-pass.txt)) |

**Sobre las trabas.** Son segundos en los que la latencia salta y k6 descarta iteraciones. Con estas ejecuciones no se guardaron muestras de CPU. La medición anterior en la PC de desarrollo ([`disk-vs-tmpfs`](docs/test-evidence/20261219T2342-T125-disk-vs-tmpfs-pass.txt), D167) vio más presión de CPU en la máquina virtual de Docker durante los segundos lentos; no se estableció si es causa o efecto. Una corrida de diagnóstico a 1.000 req/s en la PC sin otro uso, sobre un commit anterior, tuvo [0 segundos lentos de 176](docs/test-evidence/20261220T1303-T143-stalls-1000-pass.txt); eso no identifica qué las causó. De la ejecución fallida a 1.200 req/s de arriba no se guardaron muestras por segundo, así que no se sabe si fue una traba.

### Ejecuciones anteriores, sobre `db353d0` (se conservan, incluidas las fallidas)

**Qué se midió:** toda la suite de k6 a tasa completa de una sola vez el 2026-12-20 (UTC) sobre el código de servicio de `db353d0` (T125), después de reiniciar Docker Desktop y con las aplicaciones de escritorio cerradas, en el stack local multi-réplica (3 réplicas de la API, Caddy, PostgreSQL 17) con K = 8 shards por evento como en producción y con k6 en la misma máquina de 16 núcleos. La suite está guardada como **fallida** ([`0046-T125-k6-all-clean-machine-FAIL`](docs/test-evidence/20261220T0046-T125-k6-all-clean-machine-FAIL.txt)): cuatro escenarios pasan; `hot-event` no. Es una sola ejecución, y ejecuciones anteriores del mismo código fallaron más (abajo). La URL pública se midió aparte y solo en latencia (subsección siguiente); AWS no se midió (ver limitaciones).

| Escenario (tasa completa) | Requests | p50 / p95 / p99 | Umbrales | Conciliación |
|---|---|---|---|---|
| `reserve-1000rps`: reserve + debit mixtos, 1.000 req/s durante 5 min | 299.896 (995,6/s) | reserve 9,7 / 22,3 / 95,1 ms; debit 4,6 / 10,4 / 29,2 ms | p99 < 300 ms, 0 5xx: **pasa** | limpia, 2.005 billeteras ([ejecución](docs/test-evidence/20261220T0037-T16-reserve-1000rps.md)) |
| `same-player-burst`: una billetera, 400 reserves concurrentes | 402 | reserve 106,3 / 193,2 / 226,4 ms | como máximo 10 aceptados, 0 sobregiros, 0 5xx, p99 < 2 s: **pasa** | limpia ([ejecución](docs/test-evidence/20261220T0043-T16-same-player-burst.md)) |
| `retry-storm`: cada request duplicado y reenviado, 50 grupos/s durante 1 min | 57.005 (945,7/s) | reserve 5,0 / 9,0 / 13,3 ms | `double_applied == 0`, respuestas consistentes: **pasa** | limpia ([ejecución](docs/test-evidence/20261220T0043-T16-retry-storm.md)) |
| `settle-storm`: 20.000 settles/min durante 1 min (con debit implícito) | 56.190 (501,3/s) | settle 6,1 / 10,9 / 15,8 ms; reserve 8,3 / 15,1 / 35,8 ms | p99 < 300 ms, 0 5xx: **pasa** | limpia ([ejecución](docs/test-evidence/20261220T0044-T16-settle-storm.md)) |
| `hot-event`, K = 8: todas las apuestas sobre un evento, 1.000 req/s durante 1 min, justo después de `reserve-1000rps` | 58.969 (963,0/s) | reserve 12,1 / 458 / **1.675 ms** | p99 < 300 ms, 0 5xx: **falla** (621 `503`, 1.051 iteraciones descartadas) | limpia, 4.005 billeteras ([ejecución](docs/test-evidence/20261220T0042-T16-hot-event.md)) |

**Limitación: los holds que abandona una carga pueden perjudicar a la siguiente.** `reserve-1000rps` nunca cobra el 70% de sus apuestas (unos 210.000 holds en 5 minutos, sobre eventos distintos del de `hot-event`). Vencen 120 s después y llegan más rápido (700/s) de lo que los libera el único proceso de expiración (unos 490/s bajo carga), así que todavía los está liberando mientras corre `hot-event` y compite con sus reserves en el mismo PostgreSQL. Esa ejecución descartó con `503 Retry-After` y cruzó el p99; el dinero concilió. `hot-event` corrido solo tras el mismo reinicio pasó: 59.983 requests, reserve p99 131,5 ms, 38 descartadas ([ejecución](docs/test-evidence/20261220T0029-T16-hot-event.md), [log](docs/test-evidence/20261220T0030-T125-hot-event-after-docker-restart-pass.txt)), y `reserve-1000rps` solo también ([log](docs/test-evidence/20261220T0029-T125-reserve-after-docker-restart-pass.txt)). La causa es la contención de la expiración medida antes (D158); esta ejecución no tiene muestras de locks propias. **Qué lo resolvería:** en el código, un proceso de expiración que se frene mientras haya requests en cola (los holds durarían más, así que los límites rechazan más: falla cerrado). El diseño en AWS da a la base su propio escritor db.r7g.xlarge y saca el generador de carga del host, lo que agrega margen, pero sigue siendo un solo escritor, así que no elimina la competencia. Ninguna de las dos cosas está construida ni medida.

**Ejecuciones fallidas del mismo código, antes del reinicio.** No se bajó ningún umbral ni tasa en ninguna. La primera suite a tasa completa falló `reserve-1000rps` (p99 467,8 ms, 338 `503`) y `hot-event` (94 descartadas) ([`2255-T125-k6-all-full-rate-FAIL`](docs/test-evidence/20261219T2255-T125-k6-all-full-rate-FAIL.txt)). Tres ejecuciones de `hot-event` sobre stacks limpios descartaron 1.980, 173 y 127 iteraciones, reserve p99 1.529 / 272 / 256 ms ([`hot-event-k8-3runs-FAIL`](docs/test-evidence/20261219T2346-T125-hot-event-k8-3runs-FAIL.txt)). Otras dos de `reserve-1000rps` fallaron: p99 e iteraciones descartadas ([`2359-reserve-idle-machine-FAIL`](docs/test-evidence/20261219T2359-T125-reserve-idle-machine-FAIL.txt)) y, con las aplicaciones de escritorio cerradas, 425 descartadas contra un límite de 300 ([`0016-reserve-apps-closed-FAIL`](docs/test-evidence/20261220T0016-T125-reserve-apps-closed-FAIL.txt)). El dinero quedó limpio en todas. Así que un buen resultado acá depende del estado de la máquina de prueba.

**Los mismos escenarios también han dado mejor antes.** Sobre `935299a`, el 2026-12-19, `reserve-1000rps` pasó con reserve p99 97,6 ms y 0 errores ([ejecución](docs/test-evidence/20261219T1134-T16-reserve-1000rps.md)). Para distinguir una regresión de la máquina, se corrieron las dos imágenes alternadas durante 170 s: la vieja falló 2 de 2 y la actual 1 de 2 ([`ab-reserve`](docs/test-evidence/20261219T2319-T125-ab-reserve-935299a-vs-db353d0-pass.txt)). Las fallas son trabas cortas de algunos segundos. También ocurren con los datos de PostgreSQL en RAM, así que no hace falta el disco para provocarlas, y los segundos lentos vienen con 2 a 6 veces la presión de CPU habitual en la máquina virtual de Docker ([`disk-vs-tmpfs`](docs/test-evidence/20261219T2342-T125-disk-vs-tmpfs-pass.txt), [scripts](docs/test-evidence/20261219T2350-T125-diagnostic-scripts.md)). No se identificó qué inicia una traba (D167).

**Por qué se descartan iteraciones (T95, D158), medido con una línea de tiempo por segundo ([`loadtest/timeline.ts`](loadtest/timeline.ts)).** Dos causas, ambas del servicio o de la máquina y no de k6, por eso no se cambió k6:

1. **Arranque en frío.** En el primer segundo el reserve tiene p50 de unos 200 ms y p99 de unos 450 ms (en régimen estable: unos 11 ms), así que se agotan los 200 usuarios virtuales preasignados. Sobre un stack recién levantado, las ejecuciones cortas descartaron de 68 a 157 iteraciones, todas en ese primer segundo, en 4 de 4 ([`cold-start-all-seconds`](docs/test-evidence/20261219T1324-T95-cold-start-all-seconds-pass.txt); una serie anterior: de 76 a 108, [`cold-start-before`](docs/test-evidence/20261219T1309-T95-cold-start-before-pass.txt)). Las ejecuciones completas sobre un stack limpio quedan en el límite: 52 y 59 descartadas (pasan), 64 (falla, p99 176 ms, [`hot-official-fresh`](docs/test-evidence/20261219T1313-T95-hot-official-fresh-FAIL.txt)). Se probó abrir todo el pool de la base al arrancar y se descartó: de 36 a 114 descartadas ([`cold-start-pool-warm`](docs/test-evidence/20261219T1312-T95-cold-start-pool-warm-pass.txt)).
2. **Holds abandonados que vencen bajo carga.** `hot-event` nunca cobra sus apuestas, así que sus holds vencen 120 s después. Si en ese momento hay otra ejecución en curso, el job de expiración y cada apuesta nueva esperan las mismas filas de liability del evento: 252 descartadas y p99 de 713 ms, con el dinero igualmente limpio ([`hot-official-expiring`](docs/test-evidence/20261219T1316-T95-hot-official-expiring-FAIL.txt), [muestras de locks](docs/test-evidence/20261219T1305-T18-measure-T95-hot-run3.md)); una ejecución así también respondió 5xx ([línea de tiempo](docs/test-evidence/20261219T1300-T95-hot-timeline-warm-FAIL.txt)). **Cambiado en T97 (D159):** expira una sola réplica a la vez, con una pausa de 20 ms entre lotes. En la versión repetible de este escenario ([`loadtest/expiring.ts`](loadtest/expiring.ts)), la ejecución durante la que vencen 60.000 holds pasó de reserve p99 748 ms y 339 descartadas ([antes](docs/test-evidence/20261219T1358-T97-expiring-before3-FAIL.txt)) a 212 ms y 46 descartadas, y luego 163 ms y 41 ([después](docs/test-evidence/20261219T1407-T97-expiring-after-pass.txt), [repetición](docs/test-evidence/20261219T1415-T97-expiring-after2-pass.txt)). El precio entonces era liberar más tarde, hasta 120 s después del TTL. **T99 (D160):** ahora un atraso se vacía ejecución tras ejecución, sin esperar el siguiente tick de 5 s; en el mismo escenario la liberación más tardía pasó de 125 s a 39 s después del TTL, con p99 de 188 ms y 39 descartadas ([antes](docs/test-evidence/20261219T1434-T99-expiring-before-FAIL.txt), [después](docs/test-evidence/20261219T1441-T99-expiring-after-pass.txt); debit, settle y cancel rechazan un hold vencido desde el TTL).

**La historia del ajuste (D118).** La primera ejecución a tasa completa **falló**: reserve p99 de 1.113 ms y unos 17,9 mil `503 OVERLOADED` descartados ([`1135-T16-k6-FAIL`](docs/test-evidence/20261218T1135-T16-k6-FAIL.txt)), con el dinero igual consistente. En vez de adivinar, un sampler ([`loadtest/measure.ts`](loadtest/measure.ts): wait events de `pg_stat_activity`, `pg_locks`, gauges del pool, `pg_stat_statements`, estadísticas de WAL) encontró la causa: no eran las apuestas sino el job de expiración de holds. Un lote de 500 expiraciones retenía hasta 500 locks de billetera y todas las filas de liability de evento durante 0,3-0,9 s, y todos los reserves quedaban en cola detrás. Otras cuatro hipótesis se probaron con datos y se **descartaron** (lock de la fila de evento con K = 1, sobresuscripción del pool de conexiones, ajustes de Postgres como `commit_delay`, el generador de carga en el mismo host). El arreglo fue acortar la retención del lock sin debilitar ningún lock: lotes de 25 drenados en un loop, mismo SQL y mismo orden de locks.

| | reserve p50 / p95 / p99 | 5xx (503 descartados) |
|---|---|---|
| Antes ([línea base de T18](docs/test-evidence/20261218T1142-T18-measure-baseline.md)) | 9,0 / 458 / **837 ms** | 12.638 |
| Después, lote de 25 ([`1155-T18-expiry-batch-25-pass`](docs/test-evidence/20261218T1155-T18-expiry-batch-25-pass.txt)) | 9,3 / 26,9 / **66,7 ms** | 0 |

Descartado con datos: más shards de eventos, pools más grandes, `synchronous_commit = off` o `fsync = off` (nunca: durabilidad), un umbral de shed más alto (era un síntoma). Tabla completa y razonamiento: [D118](docs/decisions.md).

**Compromiso de la billetera caliente.** Cada operación de dinero sobre una billetera retiene el lock de la fila de esa billetera hasta que hace commit: reserve unos 1,6 ms, debit y settle unos 0,8 ms, más unos 0,6 ms del commit durable ([`1206-T18-measure-lock-hold-low-rate`](docs/test-evidence/20261218T1206-T18-measure-lock-hold-low-rate.md)). Así, una billetera procesa aproximadamente 400 reserves por segundo, y 400 apuestas concurrentes sobre la misma billetera se esperan entre sí (p99 1.609,5 ms en la [ejecución de `935299a`](docs/test-evidence/20261219T1140-T16-same-player-burst.md); 174,5 ms en una [ejecución anterior](docs/test-evidence/20261218T1457-T16-same-player-burst.md). Después se repitió: 16 ejecuciones sobre el mismo código dieron p99 de 132 a 662 ms ([stack recién levantado](docs/test-evidence/20261219T1222-T92-burst-head-fresh-pass.txt), [junto a `hot-event`](docs/test-evidence/20261219T1228-T92-burst-head-after-hot-pass.txt), [en el orden de la suite](docs/test-evidence/20261219T1235-T92-burst-head-t60-order-pass.txt)) y 7 ejecuciones sobre el [commit de la ejecución anterior](docs/test-evidence/20261219T1236-T92-burst-f63a14c-fresh-pass.txt) dieron de 149 a 403 ms, así que no se encontró una regresión; la ejecución de 1,6 s no se reprodujo y su causa no está identificada). Es deliberado: el lock es lo que hace imposible un doble gasto, y la fila de decisión hace commit junto con el dinero. Sacar la escritura de la decisión del lock sería más rápido y rompería "decisión y dinero hacen commit juntos", por eso se rechazó. El tráfico repartido entre muchos jugadores no se ve afectado.

**Capacidad de failover (D119, D147).** La suite de caos mata réplicas con 1.000 req/s ofrecidos y exige 0 requests fallidos y reserve p99 bajo 300 ms. **Las dos últimas ejecuciones lo cumplieron** (la de la máquina sin otro uso, arriba, y antes T125, código de servicio de `db353d0`, después del reinicio de Docker, [`chaos-after-docker-restart-pass`](docs/test-evidence/20261220T0037-T125-chaos-after-docker-restart-pass.txt)): `kill-replica` 0 fallidos de 88.019 requests, reserve p99 50 ms ([informe](docs/test-evidence/20261220T0033-T17-kill-replica-pass.md)); `replica-down` 0 fallidos de 88.022, p99 34 ms ([informe](docs/test-evidence/20261220T0034-T17-replica-down-pass.md)); `restart-stack` mantuvo el dinero intacto y falló el 21,5% de sus requests mientras PostgreSQL estaba caído ([informe](docs/test-evidence/20261220T0036-T17-restart-stack-pass.md)). **Dos ejecuciones buenas no cierran T58, que sigue abierta: la anterior a ellas no cumplió.** El dinero fue exacto en todas las ejecuciones. En esa ejecución anterior ([`chaos-all-FAIL`](docs/test-evidence/20261219T2326-T125-chaos-all-FAIL.txt)) `kill-replica` pasó (100% de 87.956 requests, reserve p99 184 ms); `replica-down` falló (96,8% exitosos, p99 1.614 ms; los primeros errores llegaron 52 s después de matar la réplica, en ráfagas, [informe](docs/test-evidence/20261219T2324-T17-replica-down-FAIL.md)); `restart-stack` mantuvo el dinero intacto y falló el 22,7% de sus requests mientras PostgreSQL estaba caído. El test de caída volvió a pasar ([`crash-mid-batch-pass`](docs/test-evidence/20261219T2328-T125-crash-mid-batch-pass.txt): 20.000 settles y 6.000 debits tardíos, nada perdido ni duplicado). Dos ejecuciones anteriores sobre `935299a` cumplieron el objetivo seguidas ([primera](docs/test-evidence/20261219T1150-T60-chaos-all-pass.txt), [segunda](docs/test-evidence/20261219T1158-T60-chaos-all-2-pass.txt)): `kill-replica` y `replica-down` con 100% de requests exitosos y reserve p99 entre 43 y 76 ms. `restart-stack` mantuvo el dinero intacto pero cruzó los umbrales de k6 mientras PostgreSQL estaba caído (cerca de 21-22% de requests fallidos). Ejecuciones anteriores, con el umbral de load shed en 300: 3 de 5 ejecuciones con una réplica caída hasta el final y 2 de 6 ejecuciones sobre un stack nuevo matando cada réplica por turno cumplieron ambos límites; la peor perdió 8,9% de los requests como `503 OVERLOADED` con `Retry-After`. El límite de p99 también se cruza sin matar nada (341 y 453 ms en dos de tres ejecuciones de control), así que parte de la cola viene del host y su disco de Docker (esperas de `WALWrite`), no del failover. Detalle de cada ejecución: [D147](docs/decisions.md). Antes del arreglo de D119 se perdía entre el 20% y el 27% de los requests porque el balanceador reintentaba los POST con el body vacío ([`1242-T17-kill-replica-FAIL`](docs/test-evidence/20261218T1242-T17-kill-replica-FAIL.md)); se encontró en el log de Caddy y se arregló con `request_buffers` (D119).

**Latencia pública a través de Cloudflare (T41).** [`1653-T41-public-latency-final-pass`](docs/test-evidence/20261218T1653-T41-public-latency-final-pass.txt): `node scripts/latency-public.ts --url https://gannar.sealwise.org --seconds 120 --rps 3`. Es **un solo jugador de demo, con el ritmo en unos 3 req/s para quedar por debajo del límite por IP del BFF; no es una prueba de carga** (los números de carga son las ejecuciones de k6 de arriba). Recorre el flujo completo por el host público, 76 rondas, todas las llamadas `200` y todas las apuestas `ACCEPTED`:

| Ruta | n | p50 / p95 / p99 (ms) | máx (ms) |
|---|---:|---|---:|
| session | 1 | 170 / 170 / 170 | 170 |
| match | 76 | 39 / 70 / 309 | 309 |
| bet (reserve + debit) | 76 | 53 / 314 / 355 | 355 |
| settle | 76 | 50 / 122 / 846 | 846 |
| wallet | 76 | 40 / 97 / 302 | 302 |

Con 76 muestras por ruta el p99 es la solicitud más lenta, no un percentil estable; léase como "ninguna solicitud tardó más de 0,85 s". **Por lo tanto, esa corrida no demostró que el camino público cumpla p99 < 300 ms** (bet 355, settle 846). El script ahora toma unas 500 muestras por ruta y separa Cloudflare y el túnel de nuestro stack (D148); su primera corrida en producción ([`0518-T59-latency-public-before-FAIL`](docs/test-evidence/20261219T0518-T59-latency-public-before-FAIL.txt)) no es válida: la sonda de apuestas respondió `400` todas las veces, así que no se midió ninguna apuesta. La sonda se corrigió para hacer apuestas reales e informar el tiempo de conexión aparte del tiempo del origen (T75, T83) y se volvió a correr, 600 s cada vez:

| Corrida desde | Resultado |
|---|---|
| La PC del dueño ([ejecución](docs/test-evidence/20261219T0601-T59-latency-public-after-probe-fix-FAIL.txt)) | **falla**: p99 de apuesta 305 ms (n=449); la liquidación no se midió (todas las apuestas fueron rechazadas, `EVENT_CLOSED`) |
| El propio servidor de la demo, saliendo por Cloudflare y volviendo ([ejecución](docs/test-evidence/20261219T0627-T59-latency-public-from-bosgame-pass.txt)) | pasa: p99 de apuesta 77 ms (n=125), billetera 63 ms (n=932), liquidación 39 ms (solo n=5) |

Es decir, el borde, el túnel y el origen responden bajo 300 ms, y la red del visitante se suma: desde la PC del dueño el p99 de apuesta quedó apenas por encima del objetivo. La muestra chica de liquidación la respalda la corrida de carga pública (p99 de liquidación 78 ms, [informe](docs/test-evidence/20261219T0534-T61-public-load.md)).

**Ejecución anterior a tasa completa.** La primera suite que pasó completa, antes de que el catálogo de partidos, el outbox de riesgo, los roles de base de datos y el calendario en vivo cambiaran el camino del dinero, es [`20261218T1500-T16-k6-final-pass`](docs/test-evidence/20261218T1500-T16-k6-final-pass.txt) (reserve p99 64,4 ms a 995,8 req/s; no incluía `hot-event`).

**Smoke público, 24 de 24 verificaciones** ([`1651-T41-public-smoke-two-hosts-pass`](docs/test-evidence/20261218T1651-T41-public-smoke-two-hosts-pass.txt)) contra los dos hostnames públicos: health y readiness, `/metrics` no público, una sesión de demo, una apuesta aceptada y liquidada, el stake que sale y vuelve al saldo, una repetición de settle que no mueve el dinero dos veces, y la separación de hosts (cada host responde `404` para las rutas del otro).

## Front del jugador y back office (10 puntos)

Construidos con la identidad visual de GANNAR ([`docs/design-tokens.md`](docs/design-tokens.md), `design/gannar/`); i18n `en`, `es`, `pt`; accesibilidad verificada con axe en los tests end to end.

- **UI de sportsbook como gannar.com** (D917): lista de partidos con secciones En vivo / Hoy / Mañana / Próximos, página de evento con grupos de mercados plegables, cupón de apuestas como panel derecho (escritorio) o bottom sheet (móvil), y una pestaña Mis apuestas con la acción de liquidar. Los mercados son genéricos (clave, etiqueta, selecciones), así que un catálogo más rico se enchufa sin reescribir las pantallas. El front de la demo hace apuestas simples y combinadas de hasta 3 selecciones, una por partido; el servidor pone el precio y valida cada selección, y si se rechaza una se rechaza toda la apuesta (D949). El 3 es una regla de producto del front: la API del proveedor admite más selecciones (10 con las reglas por defecto). Nada se muestra como funcional sin tener algo detrás: no hay búsqueda ni casino, el botón Cajero ejecuta la recarga de demo, y las otras monedas del menú de saldo figuran como no disponibles en la demo (D943).
- **Partidos en vivo** (D146, D161, D927): un calendario de partidos con diez partidos en juego en todo momento (un inicio cada 3 minutos, unos cuatro goles por partido), reloj acelerado de 30 minutos, precios que se mueven, feed de goles y tarjetas, mercados suspendidos tras un gol o una roja, y "cambió la cuota, aceptar" en el cupón. Una selección que ya no se ofrece o cambió de precio nunca se apuesta (D929), y una apuesta reintentada es la misma apuesta (D930).
- **Menú de cuenta y banderas** (D128, D924, D925): menú de saldo (billetera USD con total, retenido y disponible, D943), nombre del jugador de demo, últimas 5 apuestas, enlace al historial, recarga de demo, cerrar sesión, menú de idioma con banderas SVG en línea.
- **Vista de operaciones en vivo** (D928): solicitudes por segundo, p50/p95/p99 por etapa, rechazos por motivo y las decisiones más lentas de los últimos 5 minutos.
- **Página de juego responsable** (D128): `/responsible-gaming` en el host del jugador.
- **Back office**: editor de reglas con auditoría, niveles y overrides de jugadores, decisiones con su explicación, conciliación y el simulador de actividad ([spec 004](specs/004-apps.md)).
- **Simulador**: perfiles con semilla (`casual`, `high_roller`, `sharp`, `bot`, `prober`, `chaser`) que manejan la API real; una semilla da la misma secuencia de requests ([spec 004](specs/004-apps.md)).

## Gates de calidad del código

Regla del dueño ([`conventions/14`](conventions/14-code-quality-doctors.md), D915, D129): `apps/web` debe pasar react-doctor con **cero hallazgos**, y `apps/api` nestjs-doctor con **puntaje de al menos 98 y cero errores**. Última ejecución guardada ([`2031-T110-quality-pass`](docs/test-evidence/20261219T2031-T110-quality-pass.txt)): **react-doctor: sin problemas; nestjs-doctor: 100/100**, gate aprobado. Líneas base antes del trabajo, conservadas como ejecuciones fallidas: web 53/100 con 1 error y 16 advertencias ([`1613-T41c`](docs/test-evidence/20261218T1613-T41c-react-doctor-baseline-FAIL.txt)), API 89/100 con 5 errores ([`1621-T41d`](docs/test-evidence/20261218T1621-T41d-nestjs-doctor-baseline-FAIL.txt)).

- Ambos corren **sin conexión** (`--no-telemetry`) mediante `node scripts/check-quality.ts`, en un contenedor, en **cada push** (`.githooks/pre-push`) **y en CI** (`.github/workflows/code-quality.yml`), así que `--no-verify` no hace pasar código por debajo del umbral. El hook se activa en cada clon (`git config core.hooksPath .githooks`), y el workflow de CI todavía no corrió: el repositorio no tiene remoto hasta que se publique.
- **react-doctor no tiene puntaje aquí, a propósito:** calcula su puntaje de 0 a 100 solo mediante una API remota, así que la ejecución usa `--no-score` y no envía nada afuera. Cero hallazgos es un umbral más estricto que un puntaje mínimo. nestjs-doctor calcula su puntaje en local, por eso sí informa 100/100.
- Los hallazgos se corrigieron en la raíz, con dos supresiones acotadas y comentadas para react-doctor (D915); en la API, las correcciones son una capa de servicio y un `@Public()` explícito (D129).

## Seguridad

Encontrado en las revisiones de fase de T40 (incluida una revisión de seguridad); los hallazgos importantes se **arreglaron y cada arreglo se escribió primero como un test que falla**:

- **Cualquier visitante podía mover el dinero de cualquier jugador a través del BFF web** (la provider key se adjuntaba a cada llamada del navegador). Arreglado (D913, [`1351-T40b-bff-pass`](docs/test-evidence/20261218T1351-T40b-bff-pass.txt), rojo [`1328`](docs/test-evidence/20261218T1328-T40b-bff-red-FAIL.txt)): una sesión de jugador firmada por navegador, una lista estrecha de rutas deny-by-default, payout y resultado decididos en el servidor y devueltos como un ticket firmado, límites por IP y una verificación cross-site (`Sec-Fetch-Site`/`Origin`) en cada ruta que no sea GET.
- **La API corría como dueña de la base de datos.** Ahora usa un rol limitado: sin DDL, sin `TRUNCATE`, sin `DISABLE TRIGGER`, sin UPDATE/DELETE sobre las tablas append-only (D124, [`1436-T40a-app-role-pass`](docs/test-evidence/20261218T1436-T40a-app-role-pass.txt)).
- **El rate limit de login era por réplica**, así que 3 réplicas daban 3 veces los intentos. Ahora se comparte mediante Postgres (D125).
- **El operador público podía romper la demo para todos.** El permiso no se puede quitar (las credenciales públicas son el flujo del revisor), así que un job restaura las reglas base y borra los overrides cada hora, con auditoría (D126).
- **Los resultados de la demo se podían calcular a partir del id del partido.** Ahora se sortean bajo un secreto HMAC (D127).
- **Arreglos de dinero y riesgo:** un payout de cuota larga por encima del máximo de dinero daba `500`, ahora es una apuesta rechazada con una decisión (D123); una key cuyo evento estacionado terminó en dead-letter respondía `202 PARKED` para siempre, ahora `409` (D120); la actualización de riesgo se reintenta y la afirmación del spec sobre el desfase de nivel se corrigió de "un evento" a "acotado por el tope de velocity" (D121); bajar el tope de liability de evento con K > 1 shards se rechaza (D122).
- **El back office y el camino del jugador usan roles de base de datos separados**, el del back office sin escrituras de dinero (D144).
- **El límite de login se podía pasar con solicitudes en paralelo** (20 de 20 contraseñas erróneas verificadas contra un límite de 5). Ahora cada intento se cuenta antes de verificarlo (D149).
- La última revisión ([`docs/security-review.md`](docs/security-review.md)) no encontró problemas altos. Los de severidad baja se corrigieron después (D931-D933, D156, D157), salvo: los límites del BFF por réplica y el acceso del operador público al simulador (aceptados), y los backups de la base, que son privados pero quedan sin cifrar en el mismo host.
- Base: sesiones de operador `HttpOnly; Secure; SameSite=Strict`, argon2id con hash señuelo, roles deny by default, provider key comparada en tiempo constante, CSP con nonces, límites de body y load shedding. Tabla de amenazas: [`docs/threat-model.md`](docs/threat-model.md).

## Decisiones clave y alternativas descartadas

Todas en [`docs/decisions.md`](docs/decisions.md), cada una con contexto, razón y lo que se descartó. Las que sostienen el diseño:

| Decisión | Elegido | Descartado |
|---|---|---|
| [D007](docs/decisions.md) pasos críticos para el dinero en PL/pgSQL | Un round trip, una transacción, locks retenidos unos 1-2 ms | Todo en TypeScript con varios round trips bajo un lock; locks en Redis o colas en memoria (una segunda fuente de verdad, que se pierde en una caída) |
| [D008](docs/decisions.md) settle antes del debit | Debit implícito; eventos de apuestas desconocidas estacionados en un inbox durable | Rechazar los settles tempranos; estacionarlos hasta el debit (las apuestas podrían quedar colgadas para siempre) |
| [D016](docs/decisions.md) / [D142](docs/decisions.md) liability de evento | K = 8 contadores repartidos, aplicado por un script del dueño: con todas las apuestas sobre un mismo evento a 300 req/s, el p99 de reserve pasó de 1.959 ms (K = 1) a 53 ms | K = 1 (una fila caliente); bloquear todos los shards cerca del tope (riesgo de deadlock). Costo: conservador cerca del tope, y el editor de reglas no puede bajar el tope por evento en caliente |
| [D106](docs/decisions.md) idempotencia | Reclamar primero bajo una clave única + hash canónico del payload, respuesta guardada write-once | Check-then-insert (fallan 13 de 19 tests); guardar 409/422 como respuestas reproducibles |
| [D111](docs/decisions.md) score de riesgo | Contadores y EWMA, el nivel escala los límites, escalada inmediata, cool-down de 15 minutos | Escanear el historial en cada apuesta; un job con timer para desescalar |
| [D109](docs/decisions.md) reglas en runtime | Versiones inmutables, publicación con guarda, `LISTEN/NOTIFY` + poll | Filas de reglas mutables; un advisory lock para publicar; NOTIFY desde el código de la aplicación |
| [D116](docs/decisions.md) prueba de caída | Veredicto de dos lados (expectativa del provider y billetera) | Confiar en la conciliación propia de la API (decía OK mientras se pagaban doble 613 apuestas) |
| [D118](docs/decisions.md) ajuste | Acortar la retención del lock de expiración | Ajustar pools o Postgres, relajar la durabilidad, sacar la fila de decisión del lock |
| [D119](docs/decisions.md) failover | Caddy bufferiza los bodies para que funcionen los reintentos de POST | Subir los umbrales de falla (oculta una réplica caída por más tiempo) |
| [D924](docs/decisions.md) login del jugador | JWT HS256 en una cookie `__Host-` HttpOnly, tokens revocados guardados hasta que vencen | Sesión anónima por navegador (D913), registro abierto, confiar en el navegador para el payout o los resultados |
| [D145](docs/decisions.md) eventos de riesgo | Una fila outbox en la transacción del dinero, aplicada enseguida o por un sweeper: una caída ya no pierde ninguno | Llevar las siete señales a SQL bajo el lock de la billetera |
| [D146](docs/decisions.md) catálogo de la demo | Un calendario de partidos con reloj acelerado de 30 minutos, derivado del id del partido | Un feed de cuotas real (fuera de alcance); una lista fija de partidos |
| [D930](docs/decisions.md) apuesta reintentada en la web | Una key por intento de apuesta; el servidor deriva de ella el `reserveId` | Un `reserveId` elegido por el cliente |
| [D901](docs/decisions.md) diseño en AWS | ECS Fargate, RDS Multi-AZ, sin NAT | CloudFront sobre la API del provider, NAT gateway, ElastiCache, SQS |

## Pruebas y evidencia

- **Guiado por tests (conventions/13):** para cada criterio de aceptación primero se guarda la ejecución que falla (`*-red-FAIL.txt`) y después la que pasa. Donde el riesgo es una race o una caída, **también se ejecuta una implementación ingenua** para mostrar que el test puede fallar (los rojos ingenuos se conservan). Las ejecuciones fallidas no se borran.
- **Última ejecución completa: 1.529 tests pasando** ([ejecución](docs/test-evidence/20261219T2052-T113-full-tests-pass.txt); typecheck y lint del mismo código en [esta ejecución](docs/test-evidence/20261219T2053-T113-full-static-pass.txt)): api 785, web 523, repo 52, contracts 44, i18n 42, helpers de k6 34, ui 31, simulator 18. Los controles de calidad se guardaron por última vez una tarea antes ([`T110`](docs/test-evidence/20261219T2031-T110-quality-pass.txt)).
- **End to end:** Playwright con verificaciones de accesibilidad axe contra la API real y el build de producción de la web, 126 pasaron en el stack local ([`2025-T106-e2e-pass`](docs/test-evidence/20261219T2025-T106-e2e-pass.txt)).
- **Smoke público:** todas las verificaciones pasaron sobre los dos hostnames públicos ([`0140-T54-k8-prod-public-smoke-pass`](docs/test-evidence/20261219T0140-T54-k8-prod-public-smoke-pass.txt)).
- **En el servidor desplegado** (tabla en [Resultados en una pantalla](#resultados-en-una-pantalla)): `scripts/review-traffic.ts`, `scripts/verify-deployed.ts`, `scripts/failover-deployed.ts` y un recorrido de solo lectura con Playwright. La primera contabilidad del failover estaba mal en el script de prueba, no en el servidor; se conserva como ejecución fallida con el SQL que lo muestra ([corrida 3](docs/test-evidence/20261221T0045-T159-failover-deployed-run3-script-accounting-FAIL.txt)).
- **Carpeta de evidencia:** [`docs/test-evidence/`](docs/test-evidence/) tiene más de 1.000 archivos guardados; cerca de un tercio son ejecuciones en rojo o fallidas conservadas a propósito.
- Contrato: `contracts/openapi.yaml` pasa lint ([`0003-T00-openapi-lint-pass`](docs/test-evidence/20261218T0003-T00-openapi-lint-pass.txt)) y los schemas zod de `packages/contracts` se prueban contra sus ejemplos, así que la API y el contrato no pueden divergir.

## Supuestos

- Se confía en que el proveedor envía `potentialPayout` y `selections`, y se autentica con una clave; la API igualmente verifica el pago contra stake x producto(cuotas) (`PAYOUT_MISMATCH`) y todos los límites.
- El dinero es simulado, en la moneda de cada billetera; no hay KYC, medios de pago ni feed de cuotas real (fuera de alcance en el enunciado).
- Carga: 1.000 req/s durante 3 h al día, 30 días al mes, y 50 req/s el resto del tiempo, es la base del costo en AWS de [`docs/aws-cost.md`](docs/aws-cost.md).
- En el front de la demo una apuesta nombra un partido; por la API del proveedor puede tener varios. Cualquier evento puede llegar antes del débito (D008) o más de una vez (idempotencia, D106).
- Las credenciales de la demo son públicas a propósito; el reinicio por hora evita que el operador público rompa la demo (D126).

## Límites conocidos y números honestos

- **El tope por evento no se puede bajar en caliente.** La responsabilidad por evento está repartida en K=8 shards, así que el editor de reglas no puede bajar el tope por evento mientras el stack corre (D142, D151).
- **El objetivo de T58 no se cumplió en todas las ejecuciones.** El objetivo era 0% de errores y p99 de reserve menor a 300 ms con réplicas matadas bajo carga. Las últimas ejecuciones lo cumplieron ([código final](docs/test-evidence/20261220T1946-T150-chaos-pass.txt), [máquina sin otro uso](docs/test-evidence/20261220T0243-T127-clean-chaos-all-pass.txt), [tras reiniciar Docker](docs/test-evidence/20261220T0037-T125-chaos-after-docker-restart-pass.txt)); la anterior a ellas no lo cumplió en `replica-down` ([T125](docs/test-evidence/20261219T2326-T125-chaos-all-FAIL.txt)), así que T58 sigue abierta; dos anteriores sí ([primera](docs/test-evidence/20261219T1150-T60-chaos-all-pass.txt), [segunda](docs/test-evidence/20261219T1158-T60-chaos-all-2-pass.txt)); las previas no, con 3 de 5 y 2 de 6 en verde (ver [D147](docs/decisions.md) y las ejecuciones fallidas, por ejemplo [`T58-kill-replica-1-shed300-FAIL`](docs/test-evidence/20261219T0124-T58-kill-replica-1-shed300-FAIL.txt)). El dinero fue exacto en todas.
- **Las pruebas de carga públicas no demuestran 1.000 req/s.** La corrida de k6 que imita a un navegador va a 5 req/s por el límite por IP del BFF ([docs/public-load-test.md](docs/public-load-test.md)). La API del proveedor, a través de Cloudflare y el túnel, aguantó unas 100 req/s durante 180 s ([ejecución](docs/test-evidence/20261219T1336-T61-provider-load-public-100rps-pass.txt), hecha con `scripts/review-traffic.ts`, no con k6): 19.500 requests, p99 140 ms sobre todas, sin 5xx, conciliación limpia. La máquina de origen comparte la IP pública de la red de casa con el servidor, así que no es una corrida desde fuera de esa red, y no se encontró el punto donde se saturan el túnel o la subida. La prueba de 1.000 req/s es una corrida del stack local: reserve p99 90,8 ms sobre el código final ([`reserve-1000rps`](docs/test-evidence/20261220T1930-T16-reserve-1000rps.md)); una corrida anterior del mismo día falló con 319,2 ms ([ejecución](docs/test-evidence/20261220T0218-T16-reserve-1000rps.md)).
- **La suite a tasa completa nunca pasó de una sola vez.** Sobre el código final solo falla `hot-event`, por iteraciones descartadas ([suite](docs/test-evidence/20261220T1939-T150-suite-1000-FAIL.txt)). Los resultados variaron según el estado de la máquina de prueba: antes, el mismo día, la ejecución 1 falló `reserve-1000rps` y la 2 falló `hot-event` ([1](docs/test-evidence/20261220T0228-T127-clean-k6-all-1-FAIL.txt), [2](docs/test-evidence/20261220T0237-T127-clean-k6-all-2-FAIL.txt); suites anteriores: [0046](docs/test-evidence/20261220T0046-T125-k6-all-clean-machine-FAIL.txt), [2255](docs/test-evidence/20261219T2255-T125-k6-all-full-rate-FAIL.txt)). La medición limpia a tasa completa (T60) no está cumplida y sigue abierta. Causas medidas antes (no explican todas las trabas): trabas cortas de la máquina de prueba (afectan también al código anterior), el primer segundo en frío y, hasta T97, la contención de locks con el job de expiración cuando durante la carga vencían holds abandonados del mismo evento (ver "Por qué se descartan iteraciones" arriba, D158, D159).
- **Los holds abandonados se liberan a un ritmo limitado.** Expira una sola réplica a la vez: unos 490 holds por segundo bajo 1.000 req/s y 820 en reposo, medido con todos los holds en un mismo evento ([con carga y en reposo](docs/test-evidence/20261219T1441-T99-drain-rate-windows-pass.txt)). Si los holds que nunca se cobran siguen llegando más rápido que eso, el atraso crece sin límite; sus fondos y la liability del evento siguen retenidos, así que los límites rechazan más apuestas (falla cerrado).
- **Resultados hasta ahora.** T61 desde la PC del dueño pasó ([informe](docs/test-evidence/20261219T0534-T61-public-load.md): p99 de apuesta 114 ms, p99 de liquidación 78 ms, 0 errores inesperados), y la conciliación de producción posterior está limpia ([`T61-prod-reconciliation-pass`](docs/test-evidence/20261219T0538-T61-prod-reconciliation-pass.txt)). El test de caída ([`crash-pass`](docs/test-evidence/20261220T1949-T150-crash-pass.txt)) pasa. Cada escenario de k6 a tasa completa pasó en alguna ejecución; ninguna suite entera pasó (ver "Rendimiento medido").
- **Los inputs de fecha nativos muestran mm/dd/yyyy,** sea cual sea el idioma de la UI, porque el formato lo decide el navegador.
## Limitaciones conocidas

- **Los números de 1.000 y 1.200 req/s son locales, y 1.200 no pasó siempre.** Salen del stack en una sola máquina de 16 núcleos. El host de la demo (4 núcleos, k6 en la misma máquina) aguanta unas 200 a 300 req/s y no sostuvo 1.000 (medido sobre un commit anterior). Sobre la URL pública la mayor tasa guardada es de unas 100 req/s durante 180 s ([ejecución](docs/test-evidence/20261219T1336-T61-provider-load-public-100rps-pass.txt), con el origen en la IP pública del servidor), y el host de la demo y el túnel no son el diseño de producción. El diseño en AWS es un diseño más un modelo de costos, **no está desplegado ni probado con carga**.
- **Lo que no da la corrida de failover desplegada** ([ejecución](docs/test-evidence/20261221T0037-T159-failover-deployed-run4-pass.txt)):
  - `docker kill` cuenta como detención manual para `restart: unless-stopped`, así que los contenedores matados siguieron caídos hasta que el script los arrancó. Que Docker reinicie un proceso que se cae solo no queda probado con esta corrida. Para cerrarlo: matar el proceso dentro del contenedor y ver que vuelve.
  - Con todas las réplicas de la API caídas no hay servicio, y el host único es un solo dominio de falla (un PostgreSQL, un proxy, una máquina). La salida es el diseño en AWS (diagrama 2), que no está desplegado.
  - Un corte más largo que el TTL de 120 s del hold hace que los holds venzan antes de que llegue su débito: el dinero se libera, nunca se cobra (corrida 3: 144 holds, [prueba SQL](docs/test-evidence/20261221T0045-T159-failover-deployed-run3-script-accounting-FAIL.txt)).
- **El back office de producción muestra 217 dead letters en su resumen.** Vienen de la corrida 3 de failover: su script igual envió resultados de apuestas a las que el servidor ya no podía aplicarlos, y el servidor rechazó y guardó cada uno (`REFUSED_RESULT`); no se movió dinero. La tabla es append-only, así que quedan ([explicación](docs/deployed-verification.md)).
- **El flujo de apuesta desde el front no se repitió en el sitio público** (no hay una cuenta permitida para eso); el mismo camino por la API se comprobó ahí ([ejecución](docs/test-evidence/20261221T0108-T169-verify-deployed-e6ff429-pass.txt)) y el flujo del front lo cubren los tests end to end locales.
- **Un único nodo de PostgreSQL en el host de la demo.** Es un punto único de falla ahí; el diseño en AWS usa RDS Multi-AZ. No se probó un corte de energía del host (los tests de caída matan procesos, con `synchronous_commit` activo).
- **Los reinicios de Postgres o del stack completo son visibles para los clientes** (unos 14-19 s de 503 y errores de conexión en las ejecuciones de caos, 17 a 26 s en la última); solo una réplica perdida es invisible. El dinero sigue exacto en ambos casos.
- **Capacidad de failover.** Con 1.000 req/s ofrecidos y una réplica matada, las últimas ejecuciones de caos pasaron, pero varias anteriores descartaron con `503 Retry-After` o cruzaron el p99 de 300 ms. El dinero sigue exacto. Las ejecuciones fallidas están guardadas (D147, D167). Próximos pasos, sin probar: el generador de carga en su propia máquina, PostgreSQL en su propio disco o host y después 4 réplicas de la API en más de un host.
- **Una billetera caliente se serializa** a aproximadamente 400 reserves por segundo, por diseño (ver arriba).
- **Desfase en la actualización de riesgo.** Los contadores se aplican después del commit del dinero, así que los requests de un mismo jugador decididos mientras una actualización está en curso usan el nivel anterior; el desfase está acotado por el tope de velocity del nivel anterior (D121). Una caída ya no pierde el evento: viaja como una fila outbox en la transacción del dinero (D145).
- **Sin repetir o sin correr:** carga contra la API del proveedor desde fuera de la red de casa, en rampa hasta saturar el túnel (las corridas públicas de T61 fueron el host web a 5 req/s y la API del proveedor a unas 100 req/s desde la misma IP pública de la red de casa), una medición de latencia pública desde fuera de la red de casa que pase (ver arriba) y una corrida de prueba en AWS. Para cerrarlos, en ese orden: la suite completa con k6 en una máquina que no comparta la CPU con el stack, con muestras de CPU y locks durante las trabas, k6 y la sonda de latencia desde una máquina en la nube con una provider key temporal, y el stack de AWS por unas horas.
- **A los jugadores de k6 se les verifica la consistencia interna**, no contra una expectativa del provider (k6 no guarda registro de lo que envió); el provider testigo de las ejecuciones de caos es exacto de dos lados.
- **Solo demo:** los resultados de los partidos salen de un generador con semilla, el operador de la demo es público, los límites por IP son por réplica web, los jugadores de demo son compartidos y su contraseña es pública, y las traducciones es/pt no fueron revisadas por un hablante nativo.
- **Solo fútbol, con partidos inventados.** No se construyeron más deportes (T49); la UI acepta mercados genéricos, así que se enchufan sin reescribir pantallas (D917).
- **No se ofrecen draw no bet ni hándicap asiático** (T50, descartado por el dueño). Devuelven el stake o la mitad, lo que es un nuevo camino del dinero donde un error es un cobro equivocado, así que no se construyó en el tiempo disponible. Cómo se haría: agregar resultados `VOID` y `HALF_WIN` / `HALF_LOSS` con una tabla de resultados en la [spec 003](specs/003-wallet-api.md) (devolución y liberación del hold, y la responsabilidad liberada por el mismo monto), liquidarlos dentro de la misma transacción PL/pgSQL, probarlos con un test de propiedades sobre cada línea de cuartos y cada marcador, y volver a correr las suites de caída y de settle-storm contra eso.
- **Gates de calidad:** react-doctor no tiene puntaje aquí porque su puntaje necesita una API remota (ver Gates de calidad del código).
