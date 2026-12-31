# Meals for Two

**Live site: https://geoff-maddock.github.io/meals-for-two/**

This is a private household app, not a service for the general public. There are no sign-ups, and visitors only see the starter recipes.

A small shared meal planner for a two-person household. Plan the week, record what each of you ate, keep a pantry, and get a shopping list that leaves out what you already have.

- **Week**: breakfast, lunch and dinner for each day. Each person marks what they ate, or that they're skipping, fending for themselves or eating out, for one meal or a whole day. They can add what they ate instead, and see their own nutrition totals. Drag a meal by its handle, or tap the handle, to move it to another day or slot. Every planned recipe shows which ingredients you have, bought or still need.
- **Calendar**: look ahead by month and block in reservations, trips and other plans, for one or both of you. Tap any date to add to it.
- **Nutrition**: each person's daily average for the week against their own goals, and what to add when protein, fiber, fruit and vegetables or fish run low. General guidance, not medical advice.
- **Ideas**: nine suggestions a week, scored on what you've both hearted, what's in the pantry, variety, and what you haven't had lately. Each one says why it was picked. Paste recipe links there to add your own ideas.
- **Recipes**: 24 starter recipes, plus your own. Import from a link, or paste the text when a site blocks imports. Imports are cut down to the ingredients, a few short steps and nutrition. Heart what you like, add a photo if you want one, and look back at each person's favorites, when they were hearted and how often you've had them.
- **Shopping**: ingredients added up across the week and sorted by aisle. Ticked items move to the pantry when you're done.
- **Pantry**: what's in the fridge, freezer and cupboards, and what's running low.

It's built for phones first. To put an icon on your home screen, tap "Add to your phone" at the bottom of the week for the steps on iPhone and Android.

## Run it

You need Node 24 or newer. There is nothing to install.

```sh
npm run setup   # names and passwords for the two of you
npm start       # http://localhost:4310
npm test
```

`npm run setup` can be run again to change a name or password. Restart the app afterwards.

## Put it online

The same app also runs on GitHub Pages with no server. Pushing to `main` publishes it. The household's data lives in a second, **private** GitHub repository, as one JSON file, and `npm run online` connects the two: it asks for a fine-grained GitHub key limited to that repository, locks it with each person's password, and publishes the locked copy as `public/key.json`.

- Visitors see the starter recipes. The plan, pantry, shopping list, your own recipes and what each person ate need a password.
- **This is light protection.** The locked key is public, so someone determined could guess a short password and then read or change the meal data. They would reach nothing else, as long as the key is limited to that one repository. Deleting the key on GitHub shuts everyone out.
- A job in the data repository reads recipe links, which takes up to a minute.
- The online copy and one run with `npm start` don't share data. `node scripts/export.js out.json` writes the local data in the online format.

## Who can see and change what when you run it yourself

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
