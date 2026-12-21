# Language and i18n

- **Everything in the repository is English**: identifiers, file names, folders, table and column names, JSON keys, env vars, branch names, comments, doc comments, tests and test names, commit messages, specs, docs, plan, reports, logs and error messages.
- **No Spanish (or Portuguese) word anywhere in the repo**, with these exceptions: the `es` and `pt` locale files, and `README.es.md` and `AI.es.md` (Spanish twins of `README.md` and `AI.md`, kept in sync, D005, D192).
- UI text goes only through i18n, never as a literal in a component. Locales: **`en` (source of truth), `es`, `pt`**. Same keys in all three; a test fails if a key is missing in any locale.
- i18n library: `next-intl`, messages in `packages/i18n/messages/{en,es,pt}.json`.
- Default locale `en`; the user can switch locale in both the player front and the back office; the choice persists in a cookie.
- Money, odds and dates are formatted per locale with `Intl`, never by hand.
- API error responses carry a stable machine `code` (English); the UI maps `code` to a translated message. The API never returns translated text.
- Chat with the owner stays in Spanish; that never leaks into files.
