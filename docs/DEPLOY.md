# Put your own copy online

## Deploy the website

It's a static site, so any static host works (GitHub Pages, Netlify, Vercel, Cloudflare Pages, S3).

**GitHub Pages**

1. Create a repository and push this folder to `main`.
2. Repository → **Settings → Pages → Build and deployment → Deploy from a branch → `main` / `/ (root)`**.
3. Wait ~1 minute; the site appears at `https://<user>.github.io/<repo>/`.
4. Generate the indexable pages, sitemap and robots.txt for that address and commit them:
   `node tools/build-pages.mjs --site=https://<user>.github.io/<repo>/` (`tools/deploy-push.sh` runs it on every deploy)
5. Open the site → **Admin → Settings → Site** and paste the same URL. Alert e-mails and Telegram messages use it to link back to charts.

Everything on the free tier is fetched by the visitor's browser from public, CORS-enabled APIs, so the static site needs no server and no keys.

## The backend (optional but already set up)

Accounts, cross-device sync, alerts that fire while the browser is closed, the public
track record, news and the admin panel run on **Supabase** (Postgres + edge functions).
The site degrades gracefully without it — every backend call fails soft.

- Project URL and publishable key live in `js/config.js`. The publishable key is safe in
  client code: every table is protected by row-level security, and the tables only the
  server may touch (`admin_emails`, `auth_codes`, `rate_limits`) have RLS on with no policies at all.
- API secrets (Telegram, Resend, Stripe, the cron secret) are stored in **Supabase Vault**
  and are readable only by the service role — never by a browser.
- One edge function, `cv`, is routed by path: `/cv/account`, `/cv/admin`, `/cv/alerts-check`,
  `/cv/track-signals`, `/cv/news-fetch`, `/cv/telegram`, `/cv/stripe`, `/cv/selftest`.
- `pg_cron` runs alerts every minute, news at :07/:27/:47, signal tracking at :05/:20/:35/:50
  and a cleanup at 03:30.
- `/cv/selftest` returns a fixed result computed by the deployed engine. If it ever stops
  matching `{"score":-20,"action":"SELL","probUp":0.964211}`, the server engine has drifted
  from the browser engine.
- The whole database schema is in `supabase/migrations/`, in the order it was applied.
  To run your own copy, create a Supabase project, apply them in order (SQL editor, or
  `supabase link` then `supabase db push`), change the project address inside
  `private.call_cv()` (in `20260912115252_schedule_background_jobs.sql`) to your own, and
  put your project URL and publishable key in `js/config.js`. Then create the two
  secrets the jobs and the Telegram webhook check, each a long random string:
  `select vault.create_secret('<random>', 'cron_secret');` and
  `select vault.create_secret('<random>', 'telegram_webhook_secret');`. Without the
  first every scheduled job is refused; without the second the bot ignores every
  message.
- Sync merges each piece of a user's data separately (`js/lib/cloudsync.js`): whichever
  device changed something since the two last agreed wins. When two devices changed the
  same thing, the saved copy is kept, and demo or real trades only the other device had
  are set aside for the Trading page to offer back; two AI accounts meeting for the first
  time keep the one that has run longest, with trades or not (an AI account counts as
  soon as it starts, so a new device takes it before its first trade). Saves go through `public.sync_user_data()`,
  which only writes the keys that changed.

### First-run checklist (Admin panel)

1. Sign up on the site with the e-mail that should own it, then make it an admin
   (SQL: `update profiles set is_admin = true where email = '...';`).
2. **Admin → Settings → Site**: public site URL and a contact address.
3. **Admin → Settings → Premium plan**: price, currency, period, and either enable Stripe
   or write the manual payment instructions shown to buyers.
4. **Admin → API keys** (all optional):
   - *Resend* API key + from-address → enables verification codes, password resets and e-mail alerts.
   - *Telegram* bot token from @BotFather → saving it registers the webhook automatically and the bot answers `/price`, `/signal`, `/alerts`.
   - *Stripe* secret key + webhook secret → card checkout for Premium. Point the Stripe webhook at the URL shown on that page.
     Checkout only returns buyers to `https://umer-78.github.io` (or localhost); for another domain, set the
     `SITE_ORIGINS` secret on the edge function, e.g. `https://example.com,https://www.example.com`.
5. **Admin → Jobs**: press *Run now* on each job once to confirm it works.

Without any of those keys the site still runs: alerts show in the browser, Premium can be
granted by hand from the admin panel, and news/track record keep working.

## Rebrand

Edit `APP_NAME` / `TAGLINE` in `js/config.js`, the `<title>` and meta tags in `index.html`,
the icons (`icon.svg`, `icon-192.png`, `icon-512.png`, `manifest.webmanifest`), the link-preview image `og-image.png` and the site address in the `og:` and canonical tags and the
colours in `css/app.css` (`--platinum`, `--sapphire` and the tokens beside them).
