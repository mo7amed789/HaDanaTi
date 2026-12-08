# Hadanaty on Cloudflare Workers + D1

This branch ports the API from Express + `node:sqlite` to a Cloudflare Worker with a D1
database. `main` is untouched.

## What changed

- `worker/index.ts` , Worker entry point. Answers `/api/*` from the existing route modules and
  falls back to the built SPA in `dist/` for everything else.
- `worker/express-lite.ts` , the small Express-compatible layer the routers run on: `Router()`,
  path params, router-level middleware, JSON bodies, cookies, `res.status/json/send/cookie`.
- `server/db/database.ts` , same exported `db` object, now backed by D1. `db.prepare(...).all/get/run`
  are async, so every call site awaits them.
- `worker/schema.sql` , the full schema plus demo seed, generated from `data/hadanaty.db`
  (tables first, then inserts in foreign-key order, then indexes).
- `worker/gen-schema.py` , regenerates `schema.sql` from `data/hadanaty.db`.
- `server.ts` , the old Node entry point, kept for reference but unused on this branch
  (`npm run dev` / `npm start` do not work here; use `npx wrangler dev`).

## Local development

```bash
npm install
npm run build
npx wrangler d1 execute hadanaty --local --file=worker/schema.sql
npx wrangler dev --local --port 8787
```

Demo logins (password `Password123!` for all of them):

- `admin@hadanaty.eg` , platform owner
- `amal.admin@hadanaty.eg`, `zohour.admin@hadanaty.eg`, `nujoom.admin@hadanaty.eg` , nursery admins

## Live

The demo runs at <https://hadanaty.hadanaty.workers.dev> on a D1 database in the same
Cloudflare account, and `database_id` in `wrangler.toml` is the real one.

Demo logins, all with password `Password123!`:

- `admin@hadanaty.eg` for the platform owner view
- `nujoom.admin@hadanaty.eg` for a nursery admin
- `nujoom.teacher@hadanaty.eg` for a teacher
- `gasser.elsherif@hadanaty.eg` for a parent
- `nujoom.driver@hadanaty.eg` for a driver

## Deploy

```bash
npx wrangler login
npx wrangler d1 create hadanaty        # then put the returned database_id in wrangler.toml
npx wrangler d1 execute hadanaty --remote --file=worker/schema.sql
npm run build
npx wrangler deploy
```

`wrangler.toml` ships with a placeholder `database_id`, so replace it with the real one before
deploying.

Free-tier notes: D1 free includes 5 GB storage, 5M rows read per day and 100k rows written per
day; Workers free includes 100k requests per day. The seed writes ~2.6k rows, which fits.
