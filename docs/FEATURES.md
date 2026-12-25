# What each page does

| Area | What it does |
|---|---|
| **Markets** | Top 250 coins (CoinGecko, CoinPaprika fallback), live prices via Binance WebSocket, 1h/24h/7d change, sparklines, global market cap, BTC/ETH dominance, Fear & Greed gauge, trending, top gainers/losers, heatmap, watchlist |
| **Coin page** | Live candlestick chart (1-second to weekly candles) with zoom/pan/pinch, EMA 20/50/200, Bollinger, volume, RSI, MACD, support/resistance, backtest markers and the AI forecast cone. Coins Binance does not list stream live from Gate.io, HTX or OKX over WebSocket; if the socket is blocked the chart polls every 20 s, and after a gap (a sleeping tab, a dropped socket) it fetches the missing candles instead of drawing past them |
| **Trade signal** | Buy/Sell score (−100…+100) from 9 indicator groups, multi-timeframe confluence, entry zone, stop-loss, three take-profits, exit rules and reasons |
| **AI forecast** | Leads with the 80% and 90% price ranges and how often ranges like them held in testing, then the chance of rise, shrunk by how far its direction held up on that timeframe (none on 5m, 15m, 1h, 4h and 1d, where it says so, and the ranges are centred on today's price instead of the model's lean). Where it was measured to help (5m, 1h, 4h) it also says whether a bigger or smaller move than usual is coming. An ensemble of 7 models trained in the browser on that coin's own history, each weighted by its accuracy on data it never saw |
| **History & cycles** | The long-range study: finds every past 45-day stretch whose *shape* matched today's, shows what price did 7/30/90 days later, overlays those charts on today's, adds year-by-year paths and monthly seasonality — and publishes how often that method was actually right on this coin |
| **Pattern comparison** | Same idea on the trading timeframe: overlays today's chart on the most similar past charts and shows what happened next |
| **History vs now** | Compares the latest 7/30/90/365 days with the previous period and the same dates 1 and 2 years ago |
| **Backtest** | Equity curve vs buy & hold, win rate, drawdown, trade list |
| **Futures** | Funding rate, annualised funding, basis, open interest and its 12h change, long/short account ratios, top-trader positioning, plus a live liquidation feed |
| **Order book & trades** | Live Binance depth and recent trades |
| **Exchanges** | Same coin on 10 exchanges (Binance, Coinbase, Kraken, OKX, Bybit, Gate.io, Bitget, HTX, Gemini, Crypto.com): price, spread, volume, best buy/sell venue |
| **Signal scanner** | Ranks the top 20/30/50 coins by signal score and the same full forecast as the coin page, on the same 1,500 candles; filters for rising, falling, oversold and overbought, and a sortable 80% range column (where price should end 8 times in 10 — the part of the forecast that tested accurate). Coins Binance does not list are read from Gate.io, HTX or OKX; coins with only CoinGecko or demo data are skipped and counted |
| **Compare** | Up to 6 coins: normalised performance, volatility, max drawdown, return/risk, correlation matrix |
| **Tools** | Coin ↔ currency converter (PKR and 15 more), a “what if I had bought regularly” DCA backtest on real daily closes vs a lump sum, and a position-size calculator from your stop-loss (risk %, fees, reward:risk). Calculators only, no trading |
| **Trading** | Three accounts side by side: demo trades you place yourself from any coin page, real trades you record (or import from a Binance trade-history CSV), and an AI running a tested strategy on simulated money with fees counted. The page states that strategy's measured result against buy-and-hold first, and the AI reviews its own trade log to switch filters on or off. A "What drove the result" panel explains any account's result in numbers: how trades ended, the win rate needed to break even, fees, the coins that cost most, and whether positions ever added up to more than the account. Nothing here places an order |
| **AI learning** | Grades every indicator reading, the forecast and the trader against what the market did next. An indicator only earns a vote after 30+ calls with a 95% range clear of 50% |
| **Wallet** | Holdings with live P&L, allocation donut, per-coin hold/exit hints; watch-only BTC, ETH, BNB Chain, Polygon and Solana addresses |
| **Price alerts** | Browser notifications while the site is open, plus server-side alerts by e-mail and Telegram while it is closed |
| **Track record** | Public page scoring every signal the server logged *before* the outcome was known, against the hit rate of always calling the more common outcome. A live check fits the same trust the coin page uses to the graded rows, counting coins on one candle as one observation, and says whether the live record supports showing a direction on each timeframe |
| **News** | Headlines from 5 crypto outlets, tagged by coin, refreshed every 20 minutes |
| **AI Assistant** | Chat about any coin. Answers are grounded in live data, signals, backtest, the forecast and the multi-year history study. It also explains about 40 trading terms ("what is RSI?"), how its own method works, and how to check whether a coin is a scam |
| **Accounts** | Optional sign-in keeps the watchlist, holdings, wallet addresses, chart drawings, settings and all three Trading accounts the same on every device |
| **Premium** | One-off payment for server-side alerts, VIP trade ideas and the full track record (Stripe or manual activation) |
| **Admin panel** | Traffic, users, premium grants, trade-idea publishing, site settings, API keys and manual job runs |
| **16 currencies** | Prices convert to USD, PKR, EUR, GBP, AED, SAR, INR, TRY, NGN, IDR, BRL, JPY, CNY, RUB, ZAR, BDT |
| **Installable (PWA)** | Add to home screen, works offline for the shell, app icon and shortcuts |

## The built-in AI (no API key)

1. **Forecast engine** (`js/lib/predict.js`) runs in a Web Worker and uses seven models:
   - chart pattern matching against the coin's history
   - similar past moves (the empirical odds after comparable moves and RSI levels)
   - gradient-boosted decision trees
   - a neural network (two-model bag)
   - logistic regression
   - nearest neighbours
   - Holt trend model

   Every model is validated walk-forward on the most recent ~36% of history. Weights come from each model's edge over a coin flip.
2. **History engine** (`js/lib/history.js`) works on daily candles so it can reach back through previous bull and bear markets. It z-normalises shape (so a $300 chart can match a $30,000 one), finds the closest past windows, measures what happened next, and then **replays the whole method through the coin's own past to report its real hit rate**. When nothing in history closely resembles today, it says so instead of inventing a verdict.
3. **Language model** (`js/ai/engine.js`): [WebLLM](https://github.com/mlc-ai/web-llm) runs a Qwen 3.5 model directly on the visitor's GPU via WebGPU. Free, private, cached after the first download:

   | Model | Download |
   |---|---|
   | 0.8B | ≈0.6 GB |
   | 2B | ≈1.4 GB |
   | 4B | ≈2.6 GB |

   The LLM rewrites verified numbers from the analyst, which keeps small models accurate. Each model has a 4,096-token window shared by the question and the answer, so the prompt is budgeted in tokens (instructions and question, then the analyst's answer, then the last turn of the chat, then the raw data with its least useful detail dropped first) and always leaves at least 700 tokens for the reply. Every price, percentage and level in the model's answer is checked against the data it was given: one or two unknown figures are pointed out under the answer, and more than that brings back the analyst's own answer instead.
4. **Rule-based analyst** (`js/lib/analyst.js`) answers instantly on every device, including phones without WebGPU.
5. *Optional:* any OpenAI-compatible endpoint (for example your own Ollama server) can be set under **AI Assistant → Advanced**. Ollama only answers other websites when started with `OLLAMA_ORIGINS` set to the site's address; LM Studio needs CORS turned on.
