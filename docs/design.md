# Design

**Goal.** Two people share one plan, one pantry and one shopping list, mostly from their phones. The public can look, and only the two of them can edit.

**Not goals.** Accounts for other people, medical-grade nutrition, barcode scanning, or price tracking.

## Choices

- **A server, not a static page.** A static site would have to ship the passwords to the browser. Here they are checked on the server.
- **No dependencies.** Node's own HTTP server, SQLite and test runner cover what's needed, and the front end is one plain module.
- **Ideas come from a scoring rule, not a paid AI service.** It costs nothing, needs no key, and can say why it picked each meal. See `src/ideas.js`.
- **The shopping list is worked out, not stored.** Only ticks and extra items are saved, so changing the plan changes the list.
- **The pantry tracks whether you have something, not how much.** Exact stock is too much work to keep up. The "Already have" section shows the week's amounts so you can check.

## Layout

| File | What's in it |
| --- | --- |
| `src/app.js` | Every API route, as one function from `Request` to `Response` |
| `src/server.js`, `src/db.js` | Node HTTP and SQLite around it. The storage interface is three calls, so another host such as Cloudflare Workers with D1 needs only new versions of these two |
| `src/ingredients.js`, `src/foods.js` | Reading ingredient lines, adding them up, estimating nutrition |
| `src/import.js`, `src/fetch-page.js` | Recipes from pages or pasted text. Fetching is limited to public web addresses |
| `src/ideas.js`, `src/starters.js` | Weekly ideas and the starter recipes |
| `public/` | The screens |
