# T102 (lane B): the side menu stays in view like the bet slip (owner report 2026-12-19, with screenshot)

First `git merge main`. Containers allowed (check `docker ps`); no public URL.

On desktop, when the match list scrolls, the bet slip on the right stays at the top but the left side menu scrolls away, leaving an empty column. The left menu must stay in view below the header exactly like the bet slip (sticky, same top offset), and scroll on its own when it is taller than the viewport (the last item must be reachable by mouse and keyboard). The mobile drawer does not change. Apply it to every page that shows the side menu.
Test first (a Playwright e2e that scrolls the list and checks the menu is still in the viewport at 1920x900 and 1440x900; red run saved), then e2e for the touched pages in en/es/pt with axe clean, web tests, typecheck, `-r lint`, check-quality, COMMIT and report. Edit files only with Edit and Write.
