# HadanaTi — Go Live on Cloudflare (Free)

The site and the API run on Cloudflare Workers + D1. One deploy serves both.
No server to rent. The free limits fit a nursery with about 300 children.

## The only manual step: sign in

I cannot sign in for you. Run this once on your computer:

```
npx wrangler login
```

It opens your browser. Sign in to Cloudflare (free account is enough).

## Deploy in one command

```
powershell -ExecutionPolicy Bypass -File scripts\deploy.ps1
```

The script does all of this for you:

1. Checks your Cloudflare sign-in.
2. Creates the `hadanaty` D1 database (or finds it) and writes its id into `wrangler.toml`.
3. Creates all tables in the cloud database. Only the three plans are filled. No users yet.
4. Asks you for three secrets. Type them when asked. They are stored only in Cloudflare:
   - `JWT_SECRET` — long random text, at least 32 characters. Use a password manager to make one.
   - `PLATFORM_OWNER_EMAIL` — your email. This is your platform-owner login.
   - `PLATFORM_OWNER_PASSWORD` — at least 12 characters.
5. Builds the site and deploys it.
6. Prints the live URL (looks like `hadanaty.<you>.workers.dev`).

Then open `<live-url>/api/health`. You should see `"status":"ok"`.
Sign in with the owner email and password from step 4. That first sign-in creates your owner account.

Never put secret values in code, in `.dev.vars` for production, or in git.
`.dev.vars` is for local tests only. Local test values are in `.dev.vars.example`.

## Registration flow (how new nurseries join)

1. A nursery owner opens the site and clicks **"سجّل حضانتك مجانًا"** on the login page.
2. Step 1: nursery name, city, phone, address.
3. Step 2: choose a plan (public prices come from `/api/public/plans`). Trial is 14 days free. No card.
4. Step 3: owner name, email, phone, password (10+ characters, confirmed twice).
5. The server creates the nursery, a `trial` subscription on the chosen plan, the owner account, and an `admin` membership. It returns a login session, so the owner lands straight in the dashboard.
6. If the email already exists, the person must prove the current password first. Otherwise the request is refused (401). This stops account takeover.
7. The nursery admin adds staff in **الإعدادات والفريق** (Settings & team): teacher, driver, or extra admin. Each person gets an email + password (10+ characters) and can be disabled at any time.
8. Parents are added by the nursery admin per child (Children → link parent). A parent only ever sees their own children.

## Security already in place

- Passwords: PBKDF2-HMAC-SHA256 with a random salt per password. Plain passwords are never stored.
- Login tokens: HS256 JWT, 7 days. Server checks the signature and expiry on every request.
- Every request re-loads the user, the nursery membership, and the role from the database. A token alone grants nothing.
- Platform-owner routes check the database flag, never a claim in the token.
- Parents and teachers are scoped to their own children/classes on the server, not just in the UI.
- Login and registration use a Durable Object rate limiter keyed by client IP;
  the Cloudflare Rate Limit binding and isolate-local counter remain fallback
  layers for environments where the Durable Object binding is unavailable.
- CORS reflects the request origin with credentials; security headers are set (nosniff, no framing, no referrer leak).
- The platform owner is created only from Cloudflare secrets, only when the users table is empty. No default account exists.

## Local development

```
npm run cf:dev        # Worker + local D1 on http://127.0.0.1:8791
npm run cf:typecheck  # Worker type check
npm run build         # front-end build into dist/
npm run cf:deploy     # build + deploy
```

Local tests use `.dev.vars` (copy `.dev.vars.example`). Local D1 state lives in `.wrangler/state`.
Delete that folder to reset the local database to empty (plans only).

## Staging

Staging is configured as the `hadanaty-staging` Wrangler environment and uses
the separate D1 database `46f110c3-4839-4f4a-8677-bd7882d9d086`. Its schema
migrations are applied, and it must also use different secrets from production.

The database and migrations are already prepared. To verify or recreate the
configuration without deploying:

```
powershell -ExecutionPolicy Bypass -File scripts\setup-staging.ps1
```

Then set staging-only secrets separately:

```
npx wrangler secret put JWT_SECRET --env staging
npx wrangler secret put PLATFORM_OWNER_EMAIL --env staging
npx wrangler secret put PLATFORM_OWNER_PASSWORD --env staging
```

Only after reviewing the staging database and secrets should you deploy it:

```
npx wrangler deploy --env staging
```

Never copy production database ids, secrets, users, or customer data into the
staging environment.

## After you go live

- Change nothing else. Sign-ups work immediately.
- To charge a nursery: Platform dashboard → record a subscription payment. This sets the subscription to `active` for 30 days.
- When a trial ends, ask the nursery to pay, then record the payment. Unpaid nurseries keep their data; block access from the platform dashboard if needed.
- Back up: export D1 any time with `npx wrangler d1 export hadanaty --remote --output=backup.sql`.
