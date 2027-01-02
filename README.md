# Spinestack

A game diary and collection. Plain HTML, CSS and JavaScript modules, served by a Cloudflare Worker with a D1 database.

## Layout

- `index.html`, `css/`, `js/`: the app
- `_worker.js`, `worker/`: the server
- `wrangler.jsonc`: Cloudflare settings

## Secrets (set in Cloudflare, never in this repo)

| Name | What it's for |
| --- | --- |
| `IGDB_ID`, `IGDB_SECRET` | Box art and search for every platform (Twitch app keys) |
| `STEAM_KEY` | Achievements and Steam library import |
| `RA_KEY` | RetroAchievements |
| `XBL_KEY` | Xbox achievements (OpenXBL) |
| `SYNC_CODE` | A password you choose; protects the routes that use your own accounts |
| `STRIPE_SECRET`, `STRIPE_PRICE_YEARLY`, `STRIPE_PRICE_LIFETIME`, `STRIPE_WEBHOOK_SECRET` | Payments, if you turn Pro on |

Accounts and the daily cover need the `DB` binding, which `wrangler.jsonc` declares.

## Run it locally

    npx wrangler dev

Put test secrets in `.dev.vars`, which Git ignores.
