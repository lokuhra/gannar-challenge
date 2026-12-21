# Lighthouse (T179)

Lighthouse 12.8.2 against the production build on the local stack (not the deployed server), 3 runs per page and preset, medians. Repeat with `node scripts/lighthouse.ts` (`--pages`, `--presets` to narrow).

## Final medians

Performance, before -> after. "Before" is `*-T179-lighthouse-baseline-local-pass.txt`, "after" is `*-T179-lighthouse-final-pass.txt` in `test-evidence/`.

| Page | Mobile | Desktop |
|---|---|---|
| `/` | 79 -> 89 | 99 -> 99 |
| `/live` | 75 -> 87 | 99 -> 99 |
| `/login` | 77 -> 87 | 100 -> 100 |
| `/backoffice/login` | 97 -> 95 | 100 -> 100 |

Accessibility, best practices and SEO are 100 on every page and preset (best practices was 96 on the player pages before).

Performance 100 is **not** reached on mobile. The loop stopped on its other condition: three iterations in a row without a gain.

## What changed

| Change | Effect on mobile |
|---|---|
| `zod` without JIT on the client | Best practices 96 -> 100 (no `eval` probe under the CSP) |
| Match list rendered in slices (`useDeferredValue`) | `/live` 75 -> 87 |
| `contracts` read from source in the web build | `/login` 77 -> 85, about 97 KB less JavaScript (gzip) |
| Translation catalogues out of the client bundle | `/login` 85 -> 86, about 18 KB less |
| Stylesheet inlined | `/login` 86 -> 89 |

## Measurement noise

- The same build moves a few points between sessions: `/login` measured 87 to 90.
- `/` depends on the demo feed. When a league title is the largest element, LCP waits for the match list, which the browser fetches after loading the JavaScript: 4.3 s and a score near 78, against about 2.9 s and 90 when the demo banner is the largest element. The control run `*-T179-lighthouse-10-control-pass.txt` shows both.
- `/backoffice/login` went 97 -> 95 (it measured 94 midway, before the inlined stylesheet). The inlined stylesheet makes the HTML larger: first paint there is 0.95 s against 0.76 s before.

## What is left, and why

| Left | Why it stays |
|---|---|
| LCP 2.4 to 3.0 s on mobile (static text) | Lighthouse's simulation counts the JavaScript run before that paint. What remains is mostly React, Next's router, Radix (header menus and drawers) and `zod` |
| Total blocking time 200 to 350 ms | React hydration. Splitting it with Suspense boundaries gained nothing |
| `/` when the match list is the LCP element | Needs the list rendered on the server. Not tried: live odds, clocks and local time formatting would move to the server, with a risk of hydration mismatches |
| Unused JavaScript, about 80 to 90 KiB | Part of React, Radix and `zod`. Removing more means lazy menus or rewriting the contract schemas with `zod/mini` |
| `ui` ships every component (about 9 KB, gzip) | `sideEffects` removes them but did not move the median, so it was reverted |
| Legacy JavaScript, 14 KiB | A stub for Next's polyfills clears the audit but did not move the median, so it was reverted |
| Back/forward cache blocked | `cache-control: no-store` on purpose; it stays |

## After the owner's run on the deployed build (T182)

JavaScript that the HTML of `/` asks for at start, production build, `nomodule` scripts left out. Two local runs of `/` were saved around the polyfill change ([before](test-evidence/20261221T1028-T182-lighthouse-before-pass.txt), [with it](test-evidence/20261221T1031-T182-lighthouse-polyfills-pass.txt): mobile 89 and desktop 99 in both). No agent run after the on-demand change.

| Build | Scripts | Bytes | Bytes, gzip | Chunks with Next's polyfills |
|---|---|---|---|---|
| Before (`d9cbc76`) | 14 | 963,896 | 295,457 | 1 |
| Polyfills replaced (`af8fd88`, D955) | 14 | 962,588 | 295,035 | 0 |
| Closed controls on demand (`2e2111a`, D956) | 17 | 825,890 | 254,247 | 0 |

In all, 138,006 bytes less (41,210 gzip). The figures replace the "Legacy JavaScript" and `ui` rows of the table above.

## On the public URLs

Performance / accessibility / best practices / SEO.

### Owner's runs on `85fe4b8` (2026-12-21)

Chrome DevTools, **mobile**, **one run each** (not a median). **No saved report file exists for them:** the figures are the owner's reading.

| Page | Mobile |
|---|---|
| `/` | 99 / 100 / 100 / 100 |
| `/live` | 100 / 100 / 100 / 100 |
| `/login` | 97 / 100 / 100 / 100 |
| Back office login | 99 / 100 / 100 / 100 |

### Earlier agent runs (Lighthouse 12.8.2 in a container)

Not comparable with the table above: another tool setup and machine.

| Commit | Runs | Performance, desktop (`/`, `/live`, `/login`, back office login) | Performance, mobile (same order) | Other categories | Evidence |
|---|---|---|---|---|---|
| `e446582`, before the T179 work | 1 | 99, 100, 100, 100 | 75, 77, 79, 98 | accessibility and SEO 100; best practices 96 on the player pages, 100 on the back office | [run](test-evidence/20261221T0518-T180-lighthouse-e446582-pass.txt) |
| `7f56b0c` | median of 3 | 100, 100, 100, 100 | 89, 90, 90, 97 | 100 everywhere | [run](test-evidence/20261221T1024-T181-lighthouse-7f56b0c-pass.txt) |
