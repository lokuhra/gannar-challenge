# Visual identity (GANNAR)

The player front and the back office use GANNAR's colors, typography and visual components (the brief says so explicitly; see https://gannar.com).

- The tokens, logos and font are in `design/gannar/` and documented in `docs/design-tokens.md` (from the owner's scraping of gannar.com). `packages/ui` imports `design/gannar/tokens.css` and maps it to the shadcn variables; both apps use only those tokens. Never hand-pick a color in a component.
- Follow the component specs of `docs/design-tokens.md` section 3 (header, sidebar, buttons with the hover rim, cards, badges, inputs, pill-row tables).
- The wordmark is shown only next to a visible "Technical challenge demo - simulated balances" banner (D009). The site's commercial display font is not redistributed.
- Accessibility: every control labelled and keyboard reachable, visible focus, AA contrast on the dark theme, no information by color alone (risk levels also carry a text label).
- Use the `impeccable`, `frontend-design`, `accessibility` and `web-design-guidelines` skills for UI work.
