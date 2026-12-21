# Uso de IA

> Versión en inglés: [AI.md](AI.md)

Entregable obligatorio (CA-15), escrito para quienes evalúan. Cuenta cómo se usó la IA, qué se le delegó y qué decidió el dueño, en qué se equivocó y qué lo detectó, y qué no demuestra el trabajo hecho con IA. Solo hechos y enlaces. La entrada escrita después de cada tarea (qué se pidió, qué se conservó, qué se descartó, qué se verificó, con sus archivos de evidencia) está en [`docs/ai-log.md`](docs/ai-log.md); cada decisión, con las alternativas descartadas, está en [`docs/decisions.md`](docs/decisions.md). Esos documentos están en inglés.

## Herramientas

- **Claude Code** escribió casi todo el código, las pruebas, los diagramas y los documentos. Modelos: Claude Opus para el supervisor y para las tareas donde un error descalifica (dinero, idempotencia, concurrencia, durabilidad ante caídas, reglas de riesgo, autenticación, ajuste de rendimiento, diseño en AWS); Claude Sonnet para el resto. El modelo figura en el pie de cada commit y en cada entrada del registro.
- **Skills** de NestJS, Fastify, PostgreSQL, React, k6, diagramas, TDD y revisión, listadas en [`CLAUDE.md`](CLAUDE.md) y fijadas en `skills-lock.json`.
- **Controles que corrieron los agentes:** Vitest, Playwright con axe, k6 en una imagen fijada, react-doctor, nestjs-doctor, Redocly, mermaid-cli, `pnpm audit`, la lista pública de precios de AWS.

## Cómo se organizó el trabajo

Tres tipos de sesión ([`conventions/10`](conventions/10-loop-and-autonomy.md), [`conventions/12`](conventions/12-models-and-orchestration.md), D011, D013, D014, D017):

- **Supervisor** en `main`: convirtió la consigna en especificaciones ([`specs/`](specs/)), el contrato OpenAPI congelado y un plan de dos carriles ([`IMPLEMENTATION_PLAN.md`](IMPLEMENTATION_PLAN.md)); envió una tarea por vez a cada carril; leyó la evidencia y los diffs; integró; informó al dueño cada ticket terminado.
- **Dos loops de programación**, cada uno en su propio worktree de git: **carril A** (backend, base de datos, pruebas de carga, infraestructura) y **carril B** (web, simulador, UI, diagramas). Cada loop es una sesión nueva por tarea que sigue [`PROMPT.md`](PROMPT.md). Donde un error descalifica, la sesión del carril delegó la tarea completa en un subagente Opus y después repitió ella misma la verificación.
- **Guiado por especificaciones:** cada tarea apunta a un criterio de aceptación (CA-n) de una especificación. Cuando falta algo en una especificación, el agente decide, lo anota en `docs/decisions.md` y cambia la especificación en el mismo commit.
- **TDD con evidencia guardada** ([`conventions/13`](conventions/13-tdd.md), D015): la ejecución que falla se guarda antes que la que pasa, en [`docs/test-evidence/`](docs/test-evidence/). Para carreras y caídas también se corre una implementación ingenua, para mostrar que la prueba puede fallar. En el commit `1b6cd02`: 747 commits y 2.608 archivos en `docs/test-evidence/`, 787 de ellos nombrados como ejecuciones en rojo o fallidas, conservadas a propósito.
- **Revisiones independientes con contexto nuevo**, y cada hallazgo real convertido en una tarea que empieza por la prueba (tabla más abajo).

## Qué se delegó y qué decidió el dueño

**Decisiones del dueño** (requisitos, stack, destino del deploy y reglas de trabajo; no las tomaron los agentes):

- Los requisitos, el stack, el destino del deploy (D004), el README bilingüe, la regla de TDD, la organización en carriles y el presupuesto de tokens (D011, D013, D015, D016, D017).
- Las pantallas de referencia de la UI (identidad GANNAR) y pedidos de producto posteriores al ver el sitio funcionando: los partidos de demo en vivo con reloj acelerado de 30 minutos (D146), el ingreso del jugador sin registro (D924), las listas al estilo de una casa de apuestas.
- Qué no hacer sin permiso: push, deploy, publicar, correr las herramientas de JavaScript en la máquina anfitriona, cargar la URL pública (D152: la prueba de carga pública la inicia el dueño).
- El dueño revisó el producto funcionando y envió los hallazgos que se convirtieron en tareas (por ejemplo, las capturas de T67 y T68).

**Delegado a los agentes** (con el dueño revisando el resultado al final, como dice el modo autónomo de `PROMPT.md`):

- Todas las elecciones dentro de las especificaciones: las señales de riesgo, el puntaje y los niveles, los límites duros, el diseño SQL, la idempotencia, el ajuste de rendimiento. Están en `docs/decisions.md` (más de 160 decisiones numeradas) con las opciones descartadas.
- El código, las pruebas, los diagramas y el diseño y costo en AWS.
- Las revisiones del trabajo de los propios agentes, hechas por sesiones separadas con contexto nuevo.

## Dónde se equivocó la IA y qué lo detectó

Son hallazgos, no una afirmación de que el sistema final no tenga ninguno. Los tres primeros son los que más enseñan.

| Error | Cómo se detectó | Qué cambió |
|---|---|---|
| **Revisión de T67, H1.** El nuevo calendario de partidos (D146) cambiaba la instancia de un partido de demo de una ventana de 90 minutos a una ventana por calendario. Una apuesta abierta en el momento del deploy se había cotizado sobre la instancia vieja, y sus resultados y el cierre del evento habrían seguido el calendario nuevo. | La revisión de la rama de T67 antes de integrar y desplegar; el plan conserva las condiciones bajo "Before merge and deploy" ([`IMPLEMENTATION_PLAN.md`](IMPLEMENTATION_PLAN.md), T67). El registro de los hallazgos y de qué se hizo con cada uno está en [`docs/review-T67-record.md`](docs/review-T67-record.md). | Las apuestas `LM-` abiertas se marcan en `prefixture_bets` y conservan su instancia vieja (D146); las migraciones se renumeraron por encima de lo que producción ya había aplicado; el deploy detiene las réplicas viejas antes de migrar. Primero la ejecución en rojo (8 fallas), después una prueba de paridad entre el minuto de partido en SQL y `clockAt`. Una segunda revisión de todo lo que llega a producción, [`docs/diff-review-83900ef-main.md`](docs/diff-review-83900ef-main.md), no encontró nada de gravedad alta y agregó una prueba que actualiza una base con datos ([evidencia](docs/test-evidence/20261219T0451-review-83900ef-prod-upgrade-data-pass.txt)). |
| **T76, una falsa alarma.** La prueba de carga pública desde la PC del dueño mostraba `401` en una de cada dos iteraciones de apostar y de mis apuestas. Parecía un error de sesión del producto. | Se leyó el script y el código del BFF en vez de cambiar el BFF: k6 vacía las cookies de cada usuario virtual al inicio de cada iteración, mientras la marca `signedIn` del script seguía entre iteraciones. Un navegador conserva la cookie. | El script fija `noCookiesReset: true` (D155). No cambió código del producto. La primera ejecución quedó como [`FAIL`](docs/test-evidence/20261219T0522-T61-public-load-from-owner-pc-FAIL.txt); la repetición pasó ([`pass`](docs/test-evidence/20261219T0537-T61-public-load-from-owner-pc-2-pass.txt)), seguida de una conciliación limpia en producción (commit `1861c70`). |
| **Sonda de T59, una medición mal hecha.** La sonda de latencia pública informaba que la ruta `bet` era rápida, pero sus 605 solicitudes de apuesta habían respondido `400`: medía un rechazo, no una apuesta. | Se leyó la línea de estados de la ejecución guardada, [`20261219T0518-T59-latency-public-before-FAIL.txt`](docs/test-evidence/20261219T0518-T59-latency-public-before-FAIL.txt) (`"bet 400":605`). | T75: la sonda elige un partido que todavía no empezó, lo lee de nuevo y hace una apuesta real con una clave nueva cada vez; primero una prueba unitaria en rojo. La misma ejecución mostró que las solicitudes lentas eran conexiones nuevas, no nuestro origen, así que no se tocó código a ciegas (D148). Con la sonda corregida, apostar, liquidar y la billetera quedan debajo de 300 ms desde el servidor de la demo a través de Cloudflare (liquidar con solo 5 muestras); desde la PC del dueño el p99 de apostar fue 305 ms (T59). |
| La conciliación de la propia API decía OK mientras 613 apuestas se pagaban dos veces (prueba de caída de T15) | La prueba compara contra lo que espera el proveedor, en ambos sentidos, no contra el veredicto de la API ([rojo](docs/test-evidence/20261218T1113-T15-crash-mid-batch-red-FAIL.txt)) | Se amplió la prueba; la corrección quedó demostrada con la ejecución en verde |
| El servidor web del jugador permitía que cualquier visitante moviera el dinero de cualquier jugador (T40, H1 de esa revisión) | Revisión de seguridad (D913) | Sesión firmada por visitante; el servidor decide el pago y el resultado (T40b) |
| La API se conectaba a la base como su dueña; un combinado muy largo respondía `500`; una clave en la cola de fallidos respondía `202` para siempre; lo que decía la especificación sobre la demora del nivel estaba mal | Revisiones de fase en T40 (D124, D123, D120, D121) | Corregido empezando por la prueba (T40a) |
| El límite de ingresos se podía pasar con solicitudes en paralelo (20 contraseñas erradas verificadas con un límite de 5) | [`docs/security-review.md`](docs/security-review.md), reproducido antes con una prueba que fallaba (D149) | Contar antes de verificar; [rojo](docs/test-evidence/20261219T0303-T40-login-burst-red-FAIL.txt), [verde](docs/test-evidence/20261219T0304-T40-login-burst-pass.txt) |
| El reinicio horario de la demo no podía restaurar las reglas una vez que el deploy fijaba K = 8; el README decía que sí (F1). El front desplegado podía apostar dos veces en un reintento (F2). Un resultado rechazado no se guardaba (F3). | La autoevaluación que el agente escribió "como un evaluador que quiere hacernos fallar", [`docs/self-check.md`](docs/self-check.md). F1 se encontró leyendo el código y la versión activa, no con una prueba | D151, D930, D150, cada una con una prueba en rojo primero. La primera estimación de la autoevaluación fue 77/100 y la última es 84/100; las dos las hizo el propio autor y probablemente sean optimistas |
| Perder réplicas costaba entre 20% y 27% de las solicitudes: el proxy reintentaba los POST con el cuerpo vacío (T17) | Prueba de caos y el log del proxy, no una suposición (D119) | Proxy corregido; la tasa de la prueba se fijó en la que mide la conmutación (700 req/s) y volvió a 1.000 req/s cuando se subió el umbral de descarte (D147) |
| La primera ejecución a tasa completa falló (p99 de reserva 1.113 ms); las primeras hipótesis sobre la cola de latencia estaban mal (T18) | Un muestreador; cuatro hipótesis descartadas con datos; la causa era el lote de vencimiento de reservas (D118) | Se corrigió el lote; los pools y la durabilidad no se tocaron |
| Una ejecución del simulador contra la API real pasó sin controlar nada (T24a) | Se leyó el resultado: las billeteras salían como no concluyentes | Aserciones que no pueden pasar en vacío |
| La página de apuesta podía apostar a una cuota que el jugador no había visto; una apuesta reintentada podía colocarse dos veces | Uso de la UI en vivo y las revisiones (D929, D930) | Control de precio en el BFF y una clave por intento |
| Pruebas que dependen del tiempo: los flujos contra la API real tomaban partidos que el calendario de T67 ya había terminado | El control completo de T62 ([evidencia](docs/test-evidence/20261219T0300-T62-cost-full-FAIL.txt)) y `docs/e2e-live-list-findings.md` | Las pruebas eligen el partido según su fase; el producto no cambió |
| El p99 de 76 muestras públicas parecía un problema de latencia | Se leyó el resultado viejo: el p99 era una sola solicitud (D148) | Una medición que separa borde, túnel y origen antes de cualquier cambio de código |
| El nuevo piso de cuotas en vivo (T164) lo borraba el reinicio horario de la demo una hora después de publicado | Una revisión independiente con contexto nuevo respondió NO-GO ([`T164b`](docs/agent-tasks/T164b-reset-keeps-floor.md)) | El reinicio conserva el piso en vivo; primero en rojo ([`T164b-red`](docs/test-evidence/20261221T0020-T164b-red-FAIL.txt)) |
| La corrección conservaba **cualquier** piso más alto, así que un visitante con la contraseña pública de operador podía ponerlo en 500.00 y apagar las apuestas en vivo para siempre | Una segunda revisión independiente respondió NO-GO ([`T164c`](docs/agent-tasks/T164c-cap-the-kept-floor.md)) | El reinicio conserva como máximo el 1.05 de la política ([rojo](docs/test-evidence/20261221T0033-T164c-floor-cap-red-FAIL.txt), [verde](docs/test-evidence/20261221T0034-T164c-floor-cap-green-pass.txt), D182) |
| La primera prueba de conmutación en el servidor informó saldos mal en todas las billeteras que listó: el script de la prueba contaba como cobradas 144 reservas vencidas | Una consulta SQL de solo lectura sobre el libro del servidor antes de creerle a cualquiera de los dos lados: 3.872 reservas, 3.728 débitos, 144 liberaciones, ninguna apuesta debitada dos veces, 40 de 40 billeteras correctas ([ejecución 3](docs/test-evidence/20261221T0045-T159-failover-deployed-run3-script-accounting-FAIL.txt)) | Se corrigió la contabilidad del script y se repitió ([ejecución 4](docs/test-evidence/20261221T0037-T159-failover-deployed-run4-pass.txt)); el servidor no cambió |

## Respuestas descartadas

| Propuesto o probado primero | Por qué se descartó |
|---|---|
| Locks en Redis o colas en memoria para el dinero | Una segunda fuente de verdad, que se pierde en una caída (D007) |
| Dejar en espera una liquidación adelantada hasta que llegue su débito | La apuesta podía quedar pendiente para siempre; en su lugar, débito implícito (D008) |
| Confiar en la conciliación de la propia API en la prueba de caída | Ver la tabla de arriba (D116) |
| Ajustar pools y PostgreSQL o aflojar la durabilidad por el p99 de 1,1 s | Medido y rechazado; la causa era el lote de vencimiento de reservas (D118) |
| Sacar la fila de decisión fuera del lock de la billetera | Más rápido, pero la decisión y el dinero dejarían de confirmarse juntos |
| Cambios de `DB_POOL_MAX` y calentamiento del WAL para corregir el p99 en la conmutación | Dentro de la variación entre ejecuciones; el objetivo se informa como no cumplido (D147) |
| Cambiar código por un p99 público de 76 muestras | El p99 era una sola solicitud; primero medir (D148) |
| Iniciar sesión en cada iteración del script de carga público | Esconde el error de las cookies y gasta el límite de ingresos por dirección (D155) |
| Editar la migración de calendario de T67 ya revisada | Se agregó una segunda migración; las dos se renumeraron por encima de lo que producción había aplicado |

## Resumen de prompts y método

Los prompts fueron cortos y vivieron en archivos, no en el chat.

- **Un prompt fijo en un archivo** ([`PROMPT.md`](PROMPT.md)): "tomá la primera tarea sin marcar de tu carril", "escribí primero la prueba del criterio de aceptación y guardá su ejecución en rojo", "nunca marques algo que esté en rojo", "decidí con la opción simple y segura, anotala y seguí". El mensaje del supervisor por tarea nombra la tarea y los límites del momento (por ejemplo, "solo archivos de prueba sueltos y typecheck, el supervisor está midiendo en esta máquina").
- **Prohibiciones dichas una vez:** sin push ni deploy sin permiso, las herramientas de JavaScript solo en contenedor, nunca debilitar una prueba ni una regla de dinero.
- **"Mostralo contra una implementación ingenua"** para cada carrera y cada caída. Esto encontró más que cualquier instrucción de "tener cuidado": las ejecuciones ingenuas en rojo están guardadas junto a las verdes.
- **"Escribilo como un evaluador que quiere hacernos fallar"** para la autoevaluación, y **revisiones con contexto nuevo** para seguridad, diff y especificaciones; al revisor no se le dice lo que cree el autor.
- **Medir antes de ajustar:** primero un muestreador, hipótesis descartadas con datos (T18, T58, T59).
- **Archivos de convenciones antes que memoria:** una regla del dueño pasa a ser un archivo en `conventions/` y una línea en `CLAUDE.md`.

Prompts literales que funcionaron, citados tal como se escribieron (en inglés). Todos los de cada tarea están en [`docs/agent-tasks/`](docs/agent-tasks/).

> **TDD (`conventions/13-tdd.md`):** write the test of the acceptance criterion first and save its failing run (`node scripts/evidence.ts <task> <name>-red -- <command>`), then write the minimum code to pass, then refactor.

De [`PROMPT.md`](PROMPT.md), en cada tarea.

> Run `git merge main` first. Act as a strict GANNAR reviewer who wants to fail us.

De [`T114`](docs/agent-tasks/T114-brief-audit.md), la auditoría de la entrega contra la consigna.

> Production runs commit 4dac5b4. Run `git merge main` first, then review `git diff 4dac5b4..main` (product and infra code, not evidence files) as an attacker and as a strict reviewer, with fresh eyes, including your own work.

De [`T122`](docs/agent-tasks/T122-predeploy-review.md), la revisión antes de un deploy.

> Red test first: reproduce it deterministically against Postgres (hold one transaction open) for settle and cancel. If it cannot happen, say why and stop.

De [`T129`](docs/agent-tasks/T129-reserve-id-lock.md), una carrera vista en el código y todavía no reproducida.

> If `hot-event` (dropped_iterations) or replica-down fails, find the cause from measurements and fix it in your folders (red test first; never weaken money, locking, idempotency or durability), then run again. If it cannot be fixed, document why with numbers.

De [`T125`](docs/agent-tasks/T125-k6-current-code.md), la corrida de carga y caos.

## Cómo se verificó cada cosa

- **Con pruebas, guardadas:** la última corrida de todo el workspace son 1.724 pruebas en verde, con typecheck y lint ([`20261221T1105-T182-main-merge-check-pass.txt`](docs/test-evidence/20261221T1105-T182-main-merge-check-pass.txt)); los últimos controles de calidad guardados son [`20261221T1106-T182-quality-doctors-pass.txt`](docs/test-evidence/20261221T1106-T182-quality-doctors-pass.txt).
- **Con ejecuciones de carga, caos y caída, guardadas:** la suite k6 a tasa completa (la última, [`20261220T1939-T150-suite-1000-FAIL.txt`](docs/test-evidence/20261220T1939-T150-suite-1000-FAIL.txt), falla solo `hot-event`, más dos corridas a 1.200 req/s, una [que pasa](docs/test-evidence/20261220T1930-T150-official-1200-b-pass.txt) y otra [que falla](docs/test-evidence/20261220T1924-T150-official-1200-a-FAIL.txt); ninguna suite pasó entera de una vez, ver el README), seis corridas con k6 en una segunda máquina (D188: 1.000 req/s 3 de 3, 1.200 req/s 0 de 3, `docs/test-evidence/*T176-remote-*`), la corrida de caída con 20.000 resultados con su versión ingenua en rojo (T15), caos con carga con su versión ingenua en rojo (T17) y la corrida pública desde la PC del dueño ([`docs/public-load-test.md`](docs/public-load-test.md)).
- **Con revisiones:** [`docs/security-review.md`](docs/security-review.md) (T40: un hallazgo medio corregido; de los bajos, S2, S3 y S5-S8 corregidos, S9 en parte, S4 aceptado), [`docs/diff-review-83900ef-main.md`](docs/diff-review-83900ef-main.md) (nada alto; M1 corregido, M2-M4 y L1-L2 sin cambios), [`docs/self-check.md`](docs/self-check.md).
- **Por el supervisor:** archivos de evidencia y la parte riesgosa de cada diff antes de integrar.
- **Por el dueño:** el producto funcionando y los requisitos de arriba.

## Límites del trabajo con IA

- **Los agentes califican en parte su propio trabajo.** La autoevaluación y su 84/100 los escribió el propio autor. Las revisiones fueron sesiones separadas de la misma familia de modelos, sin un revisor humano de seguridad y sin más escáner que `pnpm audit --prod`; no se atacó el sistema desplegado.
- **No verificado por una persona ni por una prueba:** los textos en es y pt por un hablante nativo; el archivo `.drawio` se revisó como XML y por sus exportaciones, nunca se abrió en draw.io; el diseño en AWS y su costo no están desplegados ni probados con carga; un corte de energía del servidor; la CI de GitHub Actions no corrió (no había remoto al hacer la autoevaluación).
- **Las afirmaciones de rendimiento tienen límites.** En una PC de desarrollo sin otro uso, 1.000 req/s durante 5 minutos pasa todos los umbrales en las últimas corridas (p99 de reserva 90,8 ms el 2026-12-20; 3 de 3 con k6 en una segunda máquina el 2026-12-21, D188) y falló en algunas anteriores; a 1.200 req/s una corrida pasa (89,9 ms) y otra falla (307,1 ms e iteraciones descartadas, sin errores del servidor), y desde la segunda máquina pasan 0 de 3; en la última suite completa `hot-event` falla su límite de iteraciones descartadas, y 1.500 req/s falla (código más viejo). La suite y las pruebas de caos y caída no se repitieron después de los cambios de calentamiento y keepalive (D185, D187). El servidor de la demo (4 núcleos) sostiene solo unas 200 req/s y falla a 400 (código desplegado, k6 en la PC, D191). Corridas anteriores del mismo día fallaron en distintos escenarios, y la causa de esas pausas cortas no se identificó. El dinero cuadró después de cada corrida que llegó a la conciliación. El objetivo con una réplica caída se cumplió en las últimas pruebas de caos y no en las anteriores, así que no está demostrado que se cumpla siempre (D147). La latencia pública pasa desde el servidor de la demo (liquidar con 5 muestras), no desde la PC del dueño (p99 de apostar 305 ms, liquidar no se midió ahí). El tráfico de proveedor por la URL pública a unas 108 req/s durante 180 s respondió con p99 140 ms y sin errores 5xx (T61, origen en la misma IP pública que el servidor). El generador de carga compartía la máquina con el sistema probado.
- **Los umbrales de riesgo no tienen datos reales detrás:** están ajustados contra los perfiles de nuestro propio simulador. [`docs/risk-justification.md`](docs/risk-justification.md) los mide con muchas semillas: el 19% de los jugadores casuales simulados llega a MEDIUM en 15 minutos (más en sesiones largas, D165) y el 87% de los que apuestan fuerte.
- **Hallazgos de revisión abiertos:** en la revisión de seguridad, S4 (aceptado) y S9 (los volcados de la base son privados pero no están cifrados); en la revisión del diff, M2-M4 y L1-L2 (ninguna regla de dinero entre ellos).
- **El registro es una foto de su momento.** Los números de una entrada vieja de `docs/ai-log.md` son de esa tarea. Cuando el registro y el código no coinciden, mandan el código y las ejecuciones guardadas.
