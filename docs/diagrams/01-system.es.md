# Diagrama 1 - Sistema: componentes, recorrido de la apuesta y fallas

> Versión en inglés, con todos los diagramas: [01-system.md](01-system.md)

## Componentes

```
Jugador            Proveedor de apuestas          Operador
   |                        |                        |
   +------------------------+------------------------+
                            |
              Cloudflare (HTTPS, 2 nombres, 1 túnel)
                            |
                 cloudflared x2  (conectores del túnel)
                            |
                 Caddy  (proxy y balanceador)
                   |                     |
        /v1/* (API de proveedor)     páginas
                   |                     |
          API x3 (NestJS)  <---------  Web x2 (Next.js: front y back office)
                   |
              PostgreSQL 17  (una sola instancia)
                   |
       migrate (al desplegar) · backup diario
```

| Pieza | Qué hace |
|---|---|
| Cloudflare Tunnel | Publica la demo con HTTPS sin abrir puertos en la casa |
| cloudflared x2 | Dos conectores: si uno cae, sigue el otro |
| Caddy | Reparte entre las réplicas, chequea su salud y reintenta |
| API x3 | Decide las apuestas. Cada una corre además las tareas de fondo |
| Web x2 | Front del jugador y back office. Llama a la API con la clave, que nunca llega al navegador |
| PostgreSQL | La única fuente de verdad del dinero |

**Seguridad:** tres redes separadas (borde, aplicación y base). La base no tiene salida a internet. La API usa un usuario sin permisos para borrar el ledger, y el back office usa otro que no puede escribir dinero.

## Recorrido de una apuesta

```
Proveedor         API                        PostgreSQL
   |  reserve      |                             |
   |-------------> |  valida los datos           |
   |               |  wallet_reserve ----------> |  clave única
   |               |                             |  bloquea la billetera
   |               |                             |  aplica límites
   |               |                             |  escribe ledger y decisión
   |  aceptada     | <---------------------------|  COMMIT
   | <-------------|                             |
   |  debit        |  cobra lo retenido          |
   |  settle       |  paga si ganó               |
```

- **Se responde solo después del `COMMIT`.**
- **Repetido:** devuelve la misma respuesta guardada.
- **Settle antes del debit:** hace el debit implícito.
- **Apuesta desconocida:** el evento espera en el inbox.
- Después de confirmar, se actualiza el puntaje de riesgo del jugador.

## Ciclo de vida de una apuesta

Reglas: **disponible = saldo − retenido**. `reserve` retiene, `debit` cobra, `settle` paga. Se responde siempre después de guardar (`COMMIT`).

### Estados

```
              +--> cancelled   (se anula: devuelve lo retenido)
              |
reserved -----+--> expired     (no llegó el debit en 120 s)
   |
   v
debited ------+--> settled     (ganada: paga · perdida · nula: devuelve)
              |
              +--> cancelled   (devuelve el dinero)
```

### Camino normal, con reintentos

| Paso | El proveedor manda | Qué pasa | Respuesta |
|---|---|---|---|
| 1 | `reserve` R, 20 | Clave única, bloquea la billetera, aplica límites, retiene 20 | `ACCEPTED` o `REJECTED` |
| 2 | El mismo `reserve` otra vez | No se mueve dinero | La respuesta guardada |
| 3 | R con otro contenido | No se aplica nada | `409` conflicto |
| 4 | `debit` R | Saldo −20, retenido −20 | `DEBITED` |
| 5 | `settle` R, ganada, 45 | Saldo +45, estado final | `SETTLED` |
| 6 | El mismo `settle` | No paga dos veces | La respuesta guardada |

Si el `debit` no llega a tiempo, una tarea libera lo retenido y un `debit` posterior recibe `409 RESERVE_EXPIRED`.

### Eventos fuera de orden

**El resultado llega antes del cobro**
```
reserve R  ->  aceptada, retiene
settle R   ->  cobra implícitamente y paga, en una sola transacción
debit R    ->  "ya aplicado", no mueve dinero
```

**El resultado llega antes de la reserva**
```
settle R   ->  202 PARKED (se guarda en el inbox, ya confirmado)
reserve R  ->  se acepta y se aplica el resultado guardado, una sola vez
```
Si en 24 horas no se puede aplicar, pasa a la lista de fallidos (`dead_letters`), visible en el back office.

**La anulación llega antes de la reserva**
```
cancel R   ->  202 PARKED (deja una marca)
reserve R  ->  rechazada: ya estaba anulada
```

## Qué pasa si algo falla

| Falla | Efecto |
|---|---|
| Cae una réplica de la API | Nada visible: Caddy reintenta en otra |
| Caída a mitad de un lote | No se pierde ni se duplica: el proveedor reenvía |
| Cae la base | `503` hasta que vuelve; el dinero queda exacto |
| Se reinicia todo | Unos 14 a 19 segundos de errores |
| Sobrecarga | `503` para reintentar |

**Puntos únicos de falla de la demo:** PostgreSQL, Caddy y el propio equipo. En el diseño de AWS se resuelven con varias zonas.
