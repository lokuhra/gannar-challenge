# Billetera con gestión de riesgo - challenge técnico de GANNAR

> English version: [README.md](README.md)

Un servicio que decide en tiempo real si acepta una apuesta deportiva, limita cuánto puede perder la casa y mantiene consistentes los saldos simulados con 1.000 solicitudes por segundo, reintentos, resultados fuera de orden y caídas. Incluye el front del jugador, un simulador de actividad y un back office con la identidad visual de GANNAR.

**Estado:** en desarrollo. Los specs están en [`specs/`](specs/), el contrato de la API en [`contracts/openapi.yaml`](contracts/openapi.yaml), el plan de tareas en [`IMPLEMENTATION_PLAN.md`](IMPLEMENTATION_PLAN.md), las decisiones en [`docs/decisions.md`](docs/decisions.md) y las ejecuciones de pruebas guardadas en [`docs/test-evidence/`](docs/test-evidence/).

El README final (cómo ejecutarlo, reglas de riesgo y niveles, garantías y cómo se prueban, decisiones y alternativas, supuestos, costo mensual en AWS, resultados de la prueba de carga, qué falta) es la tarea T42.

## Rendimiento hasta ahora (T18, D118)

En el stack local de varias réplicas (3 réplicas de la API, Caddy, PostgreSQL 17, k6 en la misma máquina de 16 núcleos), la suite k6 completa pasa a tasa completa: reserve p50 9,3 ms / p99 62 ms a ~996 req/s durante 5 minutos, cero 5xx, conciliación limpia (`docs/test-evidence/20261218T1204-T18-k6-all-pass.txt`). La cola no venía de las apuestas sino del job que expira holds: un lote de 500 expiraciones retenía cientos de locks de billetera y todas las filas de liability por evento durante ~0,3-0,9 s. Con lotes de 25 el p99 de reserve bajó de 837 ms a 62-67 ms.

**Compromiso de la billetera caliente.** Cada operación de dinero sobre una billetera retiene el lock de su fila hasta el commit: reserve ~1,6 ms, debit y settle ~0,8 ms, más ~0,6 ms del commit durable. Así, una billetera procesa ~400 reserves por segundo. 50 apuestas simultáneas sobre la misma billetera se esperan entre sí: p50 ~100-120 ms, p99 ~130-200 ms. Es deliberado. El lock es lo que hace imposible un doble gasto, y la fila de decisión se confirma junto con el dinero. El tráfico mixto sobre muchos jugadores no se ve afectado.
