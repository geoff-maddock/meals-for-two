# Meals for Two

A small shared meal planner for a two-person household. Plan the week, record what each of you ate, keep a pantry, and get a shopping list that leaves out what you already have.

- **Week**: breakfast, lunch and dinner for each day. Each person marks what they ate, skipped or swapped for eating out, and sees their own nutrition totals. Every planned recipe shows which ingredients you have, bought or still need.
- **Ideas**: nine suggestions a week, scored on what you've both hearted, what's in the pantry, variety, and what you haven't had lately. Each one says why it was picked. Paste recipe links there to add your own ideas.
- **Recipes**: 24 starter recipes, plus your own. Import from a link, or paste the text when a site blocks imports. Imports are cut down to the ingredients, a few short steps and nutrition. Heart what you like, then look back at each person's favorites, when they were hearted and how often you've had them.
- **Shopping**: ingredients added up across the week and sorted by aisle. Ticked items move to the pantry when you're done.
- **Pantry**: what's in the fridge, freezer and cupboards, and what's running low.

## Run it

You need Node 24 or newer. There is nothing to install.

```sh
npm run setup   # names and passwords for the two of you
npm start       # http://localhost:4310
npm test
```

`npm run setup` can be run again to change a name or password. Restart the app afterwards.

## Who can see and change what

Anyone who can open the app can look at the plan, recipes, shopping list and pantry. Changing anything needs one of the two passwords, checked on the server. What each person ate, recipe notes, recent changes, and the copied method of imported recipes are only shown after signing in.

Logins (as salted hashes) are kept in `config.local.json`, and household data in `data/meals.db`. Git ignores both. Back up `data/` yourself.

## Settings

| Variable | Default | What it does |
| --- | --- | --- |
| `PORT` | `4310` | Port to listen on |
| `HOST` | `127.0.0.1` | Address to listen on. The default is this computer only |
| `TRUST_PROXY` | off | Set to `1` only behind an HTTPS proxy that sets `X-Forwarded-For`. It also marks the login cookie as HTTPS-only |
| `MEALS_DB`, `MEALS_CONFIG` | in this folder | Where the data and logins are kept |

## Good to know

Nutrition is estimated from a built-in table of typical values unless you enter your own numbers. Ingredients it doesn't recognise are left out, and the recipe form lists them. The "won't eat" list goes by ingredient names, so don't rely on it for a serious allergy.

How it's put together: [docs/design.md](docs/design.md).
