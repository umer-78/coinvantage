# CoinVantage

[![CI](https://github.com/umer-78/coinvantage/actions/workflows/ci.yml/badge.svg)](https://github.com/umer-78/coinvantage/actions/workflows/ci.yml)

**Live crypto prices, charts and price-range forecasts, with every forecast's test results shown beside it.**

[![CoinVantage: the Markets page](.github/preview.jpg)](https://umer-78.github.io/coinvantage/)

**Open it:** https://umer-78.github.io/coinvantage/ (no account needed; signing in keeps your lists the same on every device)

> An educational tool, not financial advice. It never places trades and never asks for exchange keys, private keys or seed phrases. Simulated and past results do not promise future returns.

## What it is like to use

| | |
| --- | --- |
| ![A coin's page](docs/images/coin.webp) | ![The Wallet page](docs/images/wallet.webp) |
| **A coin's page** answers first: the likely range, what the charts say together, and what would change it. The tests behind each answer fold open under it. | **Wallet** shows what your coins are worth, what they were worth on each past day, and whether the same money in Bitcoin would have done better. |
| ![The Trading page](docs/images/trading.webp) | ![Markets on a phone](docs/images/phone.webp) |
| **Trading** keeps three accounts apart: practice with simulated money, the AI trader, and a record of your real trades. | **On a phone** the prices come first, movers are a swipe away, and it installs like an app. |

The pictures use the app's built-in demo prices.

- **Find anything:** Ctrl K (or `/`) searches coins and pages, and remembers the coins you opened last.
- **Markets:** the top 250 coins live, with quick views for rising, falling and most traded, a heatmap, and a tick box to put up to six coins on one chart.
- **Charts:** 1-second to weekly candles, 12 indicators, drawing tools, support and resistance, and the forecast's range drawn ahead of the price.
- **Ask:** an assistant that answers from live data and the app's own tests. It runs on your device; no API key.
- **More:** a scanner, futures data, ten exchanges side by side, news, price alerts, a converter, a regular-buying calculator, a position-size calculator and 16 currencies.

Every page is described in [docs/FEATURES.md](docs/FEATURES.md).

## What the forecasts can and cannot do

Each one was tested on data it had never seen, on 106 coins, and the result is on the page next to it.

| | Result |
| --- | --- |
| **Price range** | The 80% range held about 8 times in 10 on every chart, across about 540,000 tests. |
| **Up or down** | No better than chance on any chart. The app says so and shows no direction. |
| **Bigger or smaller move than usual** | Told apart on 5-minute, 15-minute and 1-hour charts. |
| **The AI trader's rules** | Simply holding the same coins made more on every chart. On the daily chart the trader fell about a third as far on the way. |

The method, every result and the ideas that failed are in [docs/ACCURACY.md](docs/ACCURACY.md). A **Track record** page scores each signal logged before its outcome was known.

## The 3D wheel

The wheel behind the pages is a reading of the market, not decoration. Its pockets are the largest coins, green or red by their last 24 hours and brighter for a bigger move. The ball settles in the day's biggest riser, and the candles behind it are Bitcoin's last 72 hours, or the open coin's. Point at a pocket to name its coin, click to open it, drag to turn the view. It loads after the prices, draws only while something moves, holds still for people who ask for less motion, and steps down in quality on a slow device.

## Run it

Plain HTML, CSS and JavaScript modules, with no build step for the app itself.

```bash
node tools/serve.mjs 8080      # then open http://localhost:8080
node --test tests/*.test.mjs   # unit tests
node tools/smoke.mjs           # loads every page in a real browser (needs playwright)
```

Two things are generated and committed. Re-run them when you change their sources (a test fails if you forget):

```bash
npm install && npm run build:world   # the 3D scene, bundled with the parts of three.js it uses
npm run build:pages                  # the pages search engines read, the sitemap and the preload list
```

To put your own copy online, with or without accounts and alerts, follow [docs/DEPLOY.md](docs/DEPLOY.md).

## Project layout

```
index.html              app shell
sw.js                   service worker (offline shell)
manifest.webmanifest    PWA manifest, icons, shortcuts
css/app.css             design system (Midnight: midnight panels, platinum, sapphire for the AI), responsive layout
fonts/                  Archivo (SIL Open Font Licence, text beside it)
js/world/               the 3D world behind every page: what it shows (mapping.js), how it is drawn, and world.min.js, the built file the page loads
js/app.js               router, navigation, live ticker, currency, sync, alerts
js/search.js            the search box: coins, pages, the coins opened last
js/config.js            app name, API endpoints, AI models, currencies, backend keys
js/i18n.js              English/Urdu strings and RTL switching
js/api/                 market data, exchanges, futures, WebSocket hub, FX rates, Supabase client
js/lib/                 indicators, signals + backtest, forecast engine, history engine, analyst, worker
js/ai/                  in-browser LLM engine and context builder
js/charts/              canvas candlestick chart, line chart, sparkline/donut/gauge/treemap
js/views/               pages: markets, coin, advice, trader, learn, scanner, track, futures, news, compare,
                        tools, exchanges, wallet, alerts, premium, account, admin, legal, auth, assistant
supabase/functions/cv/  edge function: account, admin, alerts, news, track, telegram, stripe + engine copy
supabase/migrations/    the database schema, one file per change, in the order applied
tools/                  local server, accuracy evaluation, 3D bundle, page and sitemap builders, browser smoke test
tests/                  unit tests (node --test)
```

## Data sources

- Binance public market data (`data-api.binance.vision`, `data-stream.binance.vision`) and USD-M futures (`fapi`, `fstream`)
- CoinGecko and CoinPaprika public APIs
- alternative.me Fear & Greed
- Public tickers from 10 exchanges
- mempool.space / blockstream (BTC), PublicNode RPC (EVM), Solana RPC
- open.er-api.com (currency rates, CoinGecko fallback)
- RSS from Cointelegraph, CoinDesk, Decrypt, Bitcoin Magazine, The Block

If every source is unreachable, clearly-labelled demo data is shown instead.

## Security and trust

- **Content-Security-Policy** on every page (`index.html`, copied into each generated page):
  scripts only from the site, the pinned jsDelivr CDN and the hash-pinned import map, so
  inline scripts and inline handlers do not run; `object-src 'none'`, `base-uri 'self'`,
  `form-action 'self'`, `frame-src 'none'`. `connect-src` names every host the app reads
  from, and `tests/security.test.mjs` checks the policy. GitHub Pages cannot send headers
  and a meta tag cannot refuse framing, so `js/app.js` hides the page inside another
  site's frame.
- **Untrusted text and links:** everything from APIs, news feeds and users is escaped
  (`esc`), and every outside `href`/`src` goes through `safeUrl` (https only, no
  `javascript:`/`data:`). The assistant's markdown only links to in-app `#/` routes.
- **Custom AI endpoint:** `checkCustomAI` in `js/ai/engine.js` accepts only
  `http://localhost` / `127.0.0.1` or a short list of https providers (also in
  `connect-src`), a sane model name and key. Requests go with no cookies, no referrer
  and no redirects.
- **AI answers** name what they were based on (live data, signals, forecast, your
  simulated account) and who wrote the words. A language model only rewords the
  built-in analyst's answer; if it quotes figures that are not in the data, the
  analyst's answer is shown instead.

## Known notes

- The page's Content-Security-Policy allows exactly one inline script, the import map
  that points `three` at its pinned jsDelivr build, by its SHA-256 hash. Change the map
  and update the hash in the same meta tag; `tests/world.test.mjs` fails until they match.
- Without WebGL, or when three.js cannot load, `html` gets `no-webgl` and every page
  keeps a plain midnight background; nothing else depends on the world. It
  moves on its own on the Markets page while its headline is on screen, and gently
  (24 frames a second) at the top of other pages; scrolled into a page's panels, or
  with reduced motion, it draws only for a glide or a live price (at most every five
  seconds), and it pauses in a hidden tab.

- `pg_net` sits in the `public` schema because that is where Supabase installs it; the
  scheduled jobs call it through `private.call_cv()`.
- `get_posts` is an intentionally public `SECURITY DEFINER` function: it is the only way
  anonymous visitors read trade ideas, and it nulls out the body, entry, stop-loss and
  targets of premium posts before returning them.

## Licence

MIT licence (see [LICENSE](LICENSE)).
