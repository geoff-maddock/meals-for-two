# Design

**Goal.** Two people share one plan, one pantry and one shopping list, mostly from their phones. The public can look, and only the two of them can edit.

**Not goals.** Accounts for other people, medical-grade nutrition, barcode scanning, or price tracking.

## Choices

- **One app, two homes.** `src/app.js` answers every request, either behind Node (`src/server.js`) or inside the browser on GitHub Pages (`src/hosted.js`). Online, each edit is replayed on the newest copy if the other person saved first.
- **Nothing to install.** Node's own HTTP server, SQLite and test runner cover what's needed, and the front end is one plain module. The online version uses a bundled copy of sql.js, in `vendor/`.
- **Ideas come from a scoring rule, not a paid AI service.** It costs nothing, needs no key, and can say why it picked each meal. See `src/ideas.js`.
- **The shopping list is worked out, not stored.** Only ticks and extra items are saved, so changing the plan changes the list.
- **The pantry tracks whether you have something, not how much.** Exact stock is too much work to keep up. The "Already have" section shows the week's amounts so you can check.
- **Photos are shrunk in the browser and stored outside the main data**, in `data/photos/` or the data repository's `photos/`. Only signed-in people see them.
- **Nutrition tips look at full days only**, and count the rest of the plan as eaten, so the tips arrive in time to shop. Goals: 28 g fiber (FDA), 400 g fruit and vegetables a day (WHO), fish twice a week (American Heart Association). Protein starts at the FDA's 50 g and each person can change it. See `src/nutrition.js`.
- **Zero servings means leftovers.** The meal counts toward nutrition and adds nothing to the shopping list.
- **Plans on the calendar are only shown to signed-in people**, since they say when nobody is home.
- **Each build goes in its own folder**, so a browser never mixes files from two versions.
- **Skipping, fending for yourself and eating out belong to a time, not a dish.** They're kept as one row per person, day and meal with no `plan_id`, so they still hold if the plan changes. Only skipping a single dish of several is tied to that dish.
- **A meal both people skipped, replaced by fending or eating out, or have other plans for drops off the shopping list.** If only one skips, the amounts stay, since there may be leftovers. Change the servings to cook less.

## Layout

| File | What's in it |
| --- | --- |
| `src/app.js` | Every API route, as one function from `Request` to `Response` |
| `src/server.js`, `src/db.js` | Node HTTP and SQLite around it. The storage interface is three calls, so another host such as Cloudflare Workers with D1 needs only new versions of these two |
| `src/ingredients.js`, `src/foods.js` | Reading ingredient lines, adding them up, estimating nutrition |
| `src/import.js`, `src/fetch-page.js` | Recipes from pages or pasted text. Fetching is limited to public web addresses |
| `src/simplify.js` | Cuts imports to the short form by removing and joining sentences. It never writes new ones, and the link to the original is kept |
| `src/hosted.js`, `src/snapshot.js`, `src/locked-key.js` | The online version: saving to GitHub, the JSON format, and the password-locked key |
| `scripts/read-links.js` | Reads recipe links as a job in the data repository |
| `src/ideas.js`, `src/starters.js` | Weekly ideas and the starter recipes |
| `public/` | The screens |
