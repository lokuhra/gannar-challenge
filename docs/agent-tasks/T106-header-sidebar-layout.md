# T106 (lane B): header and side menu laid out like gannar.com (owner request 2026-12-19)

Queued after T103, do it together with T105 (same header). First `git merge main`. References: `design/gannar/reference-header.png`, `design/gannar/reference-home-sidebar.png`; ours today: `design/gannar/ours-before-T106.png`. Containers allowed; no public URL.

1. Side menu: theirs is a full-height column flush with the left edge, starting right under the header with no gap, no outer margin, no rounded card, down to the bottom of the viewport, with flat rows and section headers as full-width bands. Ours is an inset card that looks cut. Match theirs, keeping the sticky behaviour of T102 (own scroll), language switcher and responsible-gaming entry.
2. Header: the left block (hamburger + the product switch) has exactly the width of the side menu with the divider; the logo and the content start where theirs do relative to the menu; same header height, spacing and control sizes. Balance button and green button as in T105. Do not add icons that do nothing (search, bell, chat) unless they open something real.
3. Keep the demo banner (required for honesty); the menu's top offset must account for it, also after scrolling.
4. In the screenshot, a finished match shows the red "EN VIVO" badge next to "FIN": a finished match must not carry the live badge (test first).
TDD with a red run saved first; e2e for the touched pages en/es/pt with axe at 390, 1280 and 1920, web tests, typecheck, `-r lint`, check-quality. Save side-by-side screenshots against the reference in docs/test-evidence/T106-screens/. COMMIT and report. Edit files only with Edit and Write.
