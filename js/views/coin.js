import { findCoin, markets, dataStatus, getCandles, exchangeCandles, getCoinProfile, getDepth, getTrades, getTickSize, isTestedSource, isStable, INTERVAL_MS, isSecondInterval, MAX_BARS } from '../api/market.js';
import { compareExchanges } from '../api/exchanges.js';
import { live } from '../api/live.js';
import { streamCandles } from '../api/exstream.js';
import { generateSignal, confluence, geometryFor, upRateFor, scoreAt } from '../lib/signals.js';
import { runForecast, runBacktest, runHistory } from '../lib/compute.js';
import { learnFromChart } from '../lib/learnpass.js';
import { cloudLearning } from '../lib/cloudlearn.js';
import { computeAll } from '../lib/indicators.js';
import { TESTED_ACCURACY, shownProbUp, directionReliable, recheckOverall } from '../lib/predict.js';
import { timingOutlook, TESTED_TIMING, timingTrust, condenseTiming, bestTimingChart } from '../lib/timing.js';
import { remember, DEFAULT_HORIZON } from '../ai/context.js';
import { CandleChart } from '../charts/candles.js';
import { LineChart } from '../charts/line.js';
import { $, $$, icon, coinLogo, skeleton, errorBox, bindSeg, bindTabs, modal, toast } from '../ui.js';
import { esc, safeUrl, usd, compact, pct, amount, changeHtml, dateTime, ago, horizonText, INTERVAL_LABEL, money } from '../format.js';
import { watchlist, settings, load, save } from '../store.js';
import { venuesFor, tradable, TRADE_DISCLAIMER } from '../lib/trade.js';
import { getNews, backendEnabled, getAiRecord } from '../api/backend.js';
import { aiRecordStats, shareText } from '../lib/airecord.js';
import { logActivity, logForecastShown } from '../api/activity.js';
import { tradeSummary } from '../lib/summary.js';
import { newState, openManual, closeManual, equity, DEFAULT_CONFIG, DEMO_NOTICE, rulesForChart, rulesFor, rulesInWords, entryBlocker, blockerText, PER_COIN_RULES, aiSignal, CHART_TESTED, profitGuard, profitGuardText } from '../lib/autotrader.js';
import { forecastForDisplay, forecastFacts, moveSizeCall, FORECAST_TESTED } from '../lib/forecastview.js';
import { fx } from '../api/fx.js';
import {
  loadLedger, saveLedger, newLedger, recordForecast, resolveDueLedger, directionTrustFor, MIN_GRADED_FOR_TRUST,
  rollingAccuracy, learningStatus, accuracySparkline, adaptiveWeights, MIN_FAMILY_CALLS,
  dampenConfidence, threeModelEnsemble, signalMeter, riskWarnings, anomalyFlags,
  sparklineSvg, TREND_WORDS,
} from '../lib/selfimprove.js';

const UNMEASURED = ['1s', '5s', '10s'];
// Evidence folds away under the answer it supports, one press from sight.
const more = (label, html) => (String(html || '').trim() ? `<details class="more"><summary>${label}</summary><div>${html}</div></details>` : '');

export const title = (p) => (p[0] || 'Coin').toUpperCase();
const cssVar = (n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
const SERIES = ['--series-1', '--series-2', '--series-3', '--series-5', '--series-7', '--series-4'];
// Every timeframe the chart offers. Since 2026-11-20 the forecast has a
// measured record on all ten (TESTED_ACCURACY.recheck, FORECAST_TESTED.centred).
const INTERVALS = ['1s', '5s', '10s', '1m', '5m', '15m', '1h', '4h', '1d', '1w'];
// Charts whose candles cover only seconds: the "bigger picture" row points to
// the slower charts instead.

/** What the search for a simple direction rule found on this chart (TESTED_ACCURACY.directionRules). */
function ruleSearchText(iv) {
  const d = TESTED_ACCURACY.directionRules, x = d?.[iv];
  if (!x) return '';
  return ` A search of about a hundred simple direction rules on real candles from ${x.coins} coins (${d.measuredOn}) found none that beat chance on later data on ${iv}: the best one was right ${x.hit}% of the time there, against ${x.majority}% for always naming the commoner direction.`;
}
// Charts the AI trader leaves alone: a typical move there is smaller than the
// fees on a trade, and its rules were tested on 15m and slower charts only.
const AI_SITS_OUT = ['1s', '5s', '10s', '1m', '5m'];
// ...and the slower ones where its tested rules did not make money (profitGuard)
const aiSitsOut = (iv) => AI_SITS_OUT.includes(iv) || !profitGuard(DEFAULT_CONFIG, iv).trades;

export async function render(el, [symParam]) {
  const sym = (symParam || 'BTC').toUpperCase();
  el.innerHTML = skeleton(8, 30);
  const coin = await findCoin(sym);
  if (!coin) { el.innerHTML = await notFound(sym, () => render(el, [symParam])); return; }

  const st = {
    interval: INTERVALS.includes(settings.get().interval) ? settings.get().interval : '1h',
    candles: [], source: '', signal: null, forecast: null, horizon: null, tab: 'forecast', disposed: false, unsub: [], charts: [],
  };
  st.horizon = DEFAULT_HORIZON[st.interval] || 12;
  const pair = coin.binance;

  // A coin pegged to $1 has nothing to forecast: no setups are logged for it.
  const stable = isStable(coin.symbol);

  el.innerHTML = `
    <div class="coin-head">
      ${coinLogo(coin, 44)}
      <div class="coin-id">
        <div class="row"><h1>${esc(coin.name)}</h1><span class="chip">${esc(coin.symbol)}</span>${coin.rank ? `<span class="chip">#${coin.rank}</span>` : ''}
          <button class="star ${watchlist.has(coin.symbol) ? 'on' : ''}" id="star" aria-pressed="${watchlist.has(coin.symbol)}" aria-label="${watchlist.has(coin.symbol) ? 'Remove from watchlist' : 'Add to watchlist'}">${icon('star', 20)}</button></div>
        <div class="row"><span class="price num" id="px">${money(coin.price)}</span><span id="pxChg" style="font-size:16px">${changeHtml(coin.change24h)}</span><span class="chip" id="srcChip">…</span></div>
      </div>
      <div class="row coin-acts">
        <a class="btn" href="#/alerts/${esc(coin.symbol)}">${icon('alerts', 16)} Alert</a>
        ${tradable(coin.symbol) ? `<button class="btn" id="tradeBtn">${icon('exchanges', 16)} Trade</button>` : ''}
        <a class="btn primary" id="askAi" href="#/ai/${esc(coin.symbol)}">${icon('ai', 16)} Ask AI about ${esc(coin.symbol)}</a>
      </div>
    </div>
    ${stable ? `<div class="card" style="border-color:var(--warn);margin-bottom:14px"><p style="margin:0"><b>${esc(coin.symbol)} is a stablecoin</b>, designed to stay worth $1. Forecasts and buy or sell setups are not meaningful for it, so the readings below are for reference only and nothing from this page is logged to your forecast record or the AI's learning.</p></div>` : ''}
    <div class="figures four">
      <div class="stat"><span class="k">Market cap</span><span class="v">${compact(coin.marketCap)}</span></div>
      <div class="stat"><span class="k">Volume 24h</span><span class="v">${compact(coin.volume24h)}</span></div>
      <div class="stat"><span class="k">24h range</span><span class="v" id="range24" style="font-size:16px">${coin.low24h ? `${usd(coin.low24h)} – ${usd(coin.high24h)}` : '—'}</span></div>
      <div class="stat"><span class="k">All-time high</span><span class="v">${usd(coin.ath)}</span><span class="s muted">${coin.ath ? `${pct((coin.price / coin.ath - 1) * 100, 1)} from ATH` : ''}</span></div>
    </div>
    <div class="coin-layout">
      <div class="stack c-chart">
        <div class="card chart-card">
          <div class="chart-tools">
            <div class="seg scroll-x" id="ivSeg">${INTERVALS.map((iv) => `<button data-v="${iv}" class="${iv === st.interval ? 'on' : ''}" title="${esc(INTERVAL_LABEL[iv] || iv)} candles">${iv}</button>`).join('')}</div>
            <button class="btn sm ghost only-s" id="indBtn" aria-expanded="false">${icon('chart', 14)} Indicators</button>
            <button class="btn sm ghost" id="drawBtn" aria-expanded="false">${icon('compare', 14)} Draw</button>
            <div class="toggles" id="toggles"></div>
          </div>
          <div class="draw-tools" id="drawTools" hidden>
            <div class="seg" id="toolSeg">
              <button data-tool="" class="on">Off</button>
              <button data-tool="trend">Trend line</button>
              <button data-tool="hline">Horizontal</button>
              <button data-tool="fib">Fibonacci</button>
              <button data-tool="erase">Erase</button>
            </div>
            <button class="btn sm ghost" id="clearDraw">Clear all</button>
            <span class="fine" id="drawHint">Tap two points on the chart to place a trend line.</span>
          </div>
          <div class="chart-box" id="chart"></div>
          <details class="more chart-help"><summary>How to read and move this chart</summary><p>Scroll or pinch to zoom, drag to pan, double-click to reset. The shaded fan is the AI forecast: the inner band held half of the real outcomes in testing, the outer one 8 in 10, and the bright line runs through its middle (dashed when no direction was measured).</p></details>
        </div>
        <div class="card" id="summaryCard" hidden></div>
      </div>
      <div class="stack c-side">
        <div class="card" id="signalCard">${skeleton(6)}</div>
        <div class="card" id="fcCard">${skeleton(5)}</div>
        <div class="card" id="newsCard" hidden></div>
      </div>
      <div class="card c-tabs">
      <div class="tabs" role="tablist" id="tabs">
        <button data-tab="forecast" class="on">${icon('forecast', 16)} AI forecast</button>
        <button data-tab="patterns">${icon('compare', 16)} Pattern comparison</button>
        <button data-tab="history">${icon('markets', 16)} History &amp; cycles</button>
        <button data-tab="news">${icon('info', 16)} News</button>
        <button data-tab="periods">History vs now</button>
        <button data-tab="backtest">Backtest</button>
        ${pair ? '<button data-tab="book">Order book</button>' : ''}
        <button data-tab="exchanges">Exchanges</button>
        <button data-tab="about">About</button>
      </div>
      <div id="tabBody"></div>
      </div>
    </div>`;

  // Headlines beside the chart, not buried in a tab — the newest few, with the
  // full list one click away.
  (async () => {
    if (!backendEnabled()) return;
    const rows = await getNews({ coin: coin.symbol, limit: 4 }).catch(() => []);
    if (st.disposed || !rows.length) return;
    const card = $('#newsCard', el);
    if (!card) return;
    card.hidden = false;
    card.innerHTML = `
      <div class="card-h"><h3>${esc(coin.symbol)} news</h3><button class="btn sm ghost" id="allNews">See all</button></div>
      <div class="news-mini">${rows.map((r) => `
        <a href="${esc(safeUrl(r.link, '#/news'))}" target="_blank" rel="noopener noreferrer">
          <span>${esc(r.title)}</span>
          <small class="fine">${esc(r.source || '')} · ${esc(ago(new Date(r.published_at).getTime()))}</small>
        </a>`).join('')}</div>
      <p class="fine">Background only — the price model reads price data, not headlines.</p>`;
    $('#allNews', card)?.addEventListener('click', () => {
      const btn = $$('[data-tab]', el).find((b) => b.dataset.tab === 'news');
      btn?.click();
      btn?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    });
  })();

  logActivity('view_coin', coin.symbol, { name: coin.name });

  $('#star', el).addEventListener('click', (e) => {
    const on = watchlist.toggle(coin.symbol);
    const b = e.currentTarget;
    b.classList.toggle('on', on);
    // the label was fixed at "Add to watchlist" whichever state it was in
    b.setAttribute('aria-pressed', String(on));
    b.setAttribute('aria-label', on ? 'Remove from watchlist' : 'Add to watchlist');
  });

  // Hand-off to an exchange. CoinVantage never places the order itself.
  $('#tradeBtn', el)?.addEventListener('click', () => {
    const venues = venuesFor(coin.symbol);
    const sig = st.signal;
    logActivity('trade_link', coin.symbol);
    modal(`<h3>Trade ${esc(coin.symbol)}</h3>
      <p class="fine">Pick where you already have an account. The pair opens ready to trade on their site.</p>
      ${sig?.ok && sig.plan ? `<div class="plan mt">
        <div><div class="k">Signal says</div><div class="v ${sig.tone}">${esc(sig.text)}</div></div>
        <div><div class="k">Stop-loss to set</div><div class="v down">${money(sig.plan.stopLoss)}</div></div>
      </div><p class="fine" style="margin-top:8px">Set the stop-loss on the exchange as soon as the order fills.</p>` : ''}
      <div class="sheet-grid mt">
        ${venues.map((v) => `<a class="sheet-item" href="${esc(safeUrl(v.href, '#/exchanges'))}" target="_blank" rel="noopener noreferrer">${icon('exchanges', 18)}<span>${esc(v.name)}<br><small class="fine">${esc(v.pair)}</small></span></a>`).join('')}
      </div>
      <p class="fine mt">${esc(TRADE_DISCLAIMER)}</p>

      <h3 class="mt">Try it first with a demo trade</h3>
      <p class="fine">Trade ${esc(coin.symbol)} yourself with simulated money at the live price. This is your own demo account, kept separate from the AI trader's. No exchange, no order, no keys.</p>
      <div id="paperWrap">${paperBlock()}</div>`);
    wirePaper();
  });

  // ---------------------------------------------------------- demo trading
  // Shares the AI trader's simulated account so one balance tells the whole story.
  // Your own demo trades are kept in a separate account from the AI trader's,
  // so one person's manual experiments never distort the record the strategy is
  // judged on. Same simulated rules, same live prices, separate balance.
  const PAPER_CFG = 'traderCfg';
  const PAPER_STATE = 'myDemoState';
  // What the chart looked like at the moment of a demo buy (trend, ADX, RSI),
  // so the AI learning page can grade your own buys the same way as the AI's.
  const buyContext = () => {
    try {
      const c = st.candles.slice(0, -1); if (c.length < 210) return null;
      const ind = computeAll(c), i = c.length - 1;
      return { trendUp: !!(ind.ema200[i] && c[i].c > ind.ema200[i]), adx: ind.adx.adx[i] === null ? null : +ind.adx.adx[i].toFixed(1), rsi: ind.rsi[i] === null ? null : +ind.rsi[i].toFixed(1) };
    } catch { return null; }
  };
  const paperCfg = () => ({ ...DEFAULT_CONFIG, ...load(PAPER_CFG, {}) });
  // Demo prices are invented; a trade at one would sit in the account (and sync
  // to every device) as if it had happened at a real price.
  const onDemoPrices = () => st.source === 'demo' || (!st.source && coin.source === 'demo');
  const DEMO_PRICE_MSG = 'Live prices are not loading right now, so the page is showing demo data. Demo trades need a real price — try again once live prices are back.';
  const paperState = () => load(PAPER_STATE, null) || newState(paperCfg());

  function paperBlock() {
    const cfg = paperCfg();
    const state = paperState();
    const pos = state.open[coin.symbol];
    const px = st.lastPrice ?? coin.price;
    const bal = equity(state, { [coin.symbol]: px });
    // in the visitor's currency, like the box it fills (it was a USD number
    // shown as rupees, so the suggestion was off by the exchange rate)
    const suggested = Math.max(1, Math.round(state.balance * 0.1 * (fx.rate || 1)));
    // A sell-side plan's stop sits above the price, which a demo buy cannot use.
    const planStop = st.signal?.ok && st.signal.plan && st.signal.plan.side !== 'short' && st.signal.plan.stopLoss < px ? st.signal.plan.stopLoss : null;
    if (pos) {
      const pnl = (px - pos.entry) * pos.qty;
      return `<div class="plan mt">
        <div><div class="k">Your demo position</div><div class="v">${amount(pos.qty)} ${esc(coin.symbol)}</div></div>
        <div><div class="k">Bought at</div><div class="v">${money(pos.entry, { dp: st.dp })}</div></div>
        <div><div class="k">Open profit / loss</div><div class="v ${pnl >= 0 ? 'up' : 'down'}">${pnl >= 0 ? '+' : '−'}${money(Math.abs(pnl))}</div></div>
        <div><div class="k">Demo balance</div><div class="v">${money(bal)}</div></div>
      </div>
      <div class="row mt" style="gap:8px"><button class="btn primary" id="paperClose">Sell (demo)</button><a class="btn sm ghost" href="#/trader">See all my demo trades</a></div>
      <p class="fine" id="paperMsg"></p>
      <p class="fine">${esc(DEMO_NOTICE)}</p>`;
    }
    return `<form class="row mt" style="gap:8px;align-items:flex-end" id="paperForm">
        <label class="fld" style="flex:1">Amount to put in (${esc(fx.code)})<input class="inp" name="amt" type="number" min="1" step="1" value="${suggested}"></label>
        <button class="btn primary">Buy (demo)</button>
      </form>
      <p class="fine">Demo balance ${money(bal)}. ${planStop !== null ? `A stop-loss at ${money(planStop, { dp: st.dp })} is set for you, matching the signal.` : 'A 5% stop-loss is set for you.'}</p>
      <p class="fine" id="paperMsg"></p>
      <p class="fine">${esc(DEMO_NOTICE)}</p>`;
  }

  function wirePaper() {
    const form = document.querySelector('#paperForm');
    const closeBtn = document.querySelector('#paperClose');
    const msg = () => document.querySelector('#paperMsg');
    const redraw = () => {
      const wrap = document.querySelector('#paperWrap');
      if (!wrap) return;
      wrap.innerHTML = paperBlock();
      wirePaper();
    };
    form?.addEventListener('submit', (e) => {
      e.preventDefault();
      const cfg = paperCfg();
      const state = paperState();
      const px = st.lastPrice ?? coin.price;
      if (onDemoPrices()) { const m = msg(); if (m) { m.textContent = DEMO_PRICE_MSG; m.className = 'fine down'; } return; }
      // The box is in the visitor's currency; the account is kept in USD.
      const usdAmount = (+form.amt.value || 0) / (fx.rate || 1);
      const r = openManual(state, cfg, coin.symbol, px, {
        notional: usdAmount,
        stopPrice: st.signal?.ok && st.signal.plan?.side !== 'short' ? st.signal.plan?.stopLoss : undefined,
        targetPrice: st.signal?.ok && st.signal.plan?.side !== 'short' ? st.signal.plan?.takeProfits?.[0] : undefined,
        ctx: buyContext(),
      });
      if (!r.ok) { const m = msg(); if (m) { m.textContent = r.error; m.className = 'fine down'; } return; }
      save(PAPER_STATE, state);
      logActivity('paper_buy', coin.symbol);
      toast(`Demo buy placed on ${coin.symbol}. No real order was sent.`, 'up');
      redraw();
    });
    closeBtn?.addEventListener('click', () => {
      const cfg = paperCfg();
      const state = paperState();
      const px = st.lastPrice ?? coin.price;
      if (onDemoPrices()) { const m = msg(); if (m) { m.textContent = DEMO_PRICE_MSG; m.className = 'fine down'; } return; }
      const r = closeManual(state, cfg, coin.symbol, px);
      if (!r.ok) { const m = msg(); if (m) { m.textContent = r.error; m.className = 'fine down'; } return; }
      save(PAPER_STATE, state);
      logActivity('paper_sell', coin.symbol);
      toast(`Demo sell done: ${r.trade.pnl >= 0 ? 'a profit' : 'a loss'} of ${money(Math.abs(r.trade.pnl))} after fees.`, r.trade.pnl >= 0 ? 'up' : 'down');
      redraw();
    });
  }

  // ------------------------------------------------------------ chart
  const chart = new CandleChart($('#chart', el), {});
  const TOGGLES = [['ema20', 'EMA 20', '--series-1'], ['ema50', 'EMA 50', '--series-2'], ['ema200', 'EMA 200', '--series-7'], ['bb', 'Bollinger'], ['vwap', 'VWAP', '--series-4'], ['ichimoku', 'Ichimoku'], ['supertrend', 'Supertrend', '--up'], ['keltner', 'Keltner', '--series-5'], ['donchian', 'Donchian', '--text-muted'], ['volume', 'Volume'], ['rsi', 'RSI'], ['macd', 'MACD'], ['levels', 'Levels'], ['markers', 'Signals'], ['projection', 'Forecast', '--accent']];
  $('#toggles', el).innerHTML = TOGGLES.map(([k, label, c]) => `<button class="toggle ${chart.opts[k] ? 'on' : ''}" data-k="${k}">${c ? `<i style="background:var(${c})"></i>` : ''}${label}</button>`).join('');
  $$('#toggles .toggle', el).forEach((b) => b.addEventListener('click', () => {
    const k = b.dataset.k; chart.setOptions({ [k]: !chart.opts[k] }); b.classList.toggle('on', chart.opts[k]);
  }));
  // Twelve indicator chips is a wall of buttons on a phone. On a narrow screen
  // they live behind one button and the chart gets the room instead.
  // --- drawing tools ----------------------------------------------------
  // Drawings are saved per coin and per timeframe, in time/price coordinates,
  // and ride the same sync as the watchlist so they follow the account.
  const drawKey = () => `${coin.symbol}:${st.interval}`;
  const allDrawings = () => load('drawings', {});
  const loadDrawings = () => allDrawings()[drawKey()] || [];
  const saveDrawings = (list) => {
    const all = allDrawings();
    if (list.length) all[drawKey()] = list; else delete all[drawKey()];
    save('drawings', all);
  };
  chart.onDrawingsChange = (list) => saveDrawings(list);
  chart.setDrawings(loadDrawings());

  const HINTS = {
    '': 'Drawing off — the chart pans and zooms as usual.',
    trend: 'Tap two points on the chart to place a trend line. It keeps projecting past the last one.',
    hline: 'Tap once to place a horizontal line at that price.',
    fib: 'Tap a swing low then a swing high (or the reverse) to lay Fibonacci retracements between them.',
    erase: 'Tap any drawing to remove it.',
  };

  $('#drawBtn', el)?.addEventListener('click', (e) => {
    const tools = $('#drawTools', el);
    const open = tools.hidden;
    tools.hidden = !open;
    e.currentTarget.setAttribute('aria-expanded', String(open));
    if (!open) { chart.setTool(null); $$('#toolSeg button', el).forEach((b) => b.classList.toggle('on', b.dataset.tool === '')); }
  });

  $$('#toolSeg button', el).forEach((b) => b.addEventListener('click', () => {
    $$('#toolSeg button', el).forEach((x) => x.classList.remove('on'));
    b.classList.add('on');
    const tool = b.dataset.tool || null;
    chart.setTool(tool);
    const hint = $('#drawHint', el);
    if (hint) hint.textContent = HINTS[b.dataset.tool] || HINTS[''];
  }));

  $('#clearDraw', el)?.addEventListener('click', () => {
    if (!chart.drawings.length) { toast('Nothing to clear on this chart.', 'info'); return; }
    chart.clearDrawings();
    toast('Drawings cleared.', 'info');
  });

  $('#indBtn', el)?.addEventListener('click', (e) => {
    const open = el.querySelector('.chart-tools').classList.toggle('show-toggles');
    e.currentTarget.setAttribute('aria-expanded', String(open));
  });
  const onTheme = () => chart.draw();
  window.addEventListener('cv:theme', onTheme);

  // ------------------------------------------------------------ data flow
  let liveUnsub = null;
  let signalTimer = null;

  async function loadInterval() {
    const iv = st.interval;
    st.forecast = null; st.fcView = null; st.moveCall = null;
    chart.setProjection(null); chart.setMarkers([]); chart.setLevels([]);
    chart.setData([]);
    $('#signalCard', el).innerHTML = skeleton(6);
    $('#fcCard', el).innerHTML = `<div class="row"><span class="spinner"></span><b>Training AI models on ${esc(coin.symbol)} history…</b></div><p class="fine mt">Pattern matching, neural network, gradient-boosted trees and more run in your browser.</p>`;
    try {
      // A 200-period average over 5-second candles covers 17 minutes and just
      // draws noise across the chart. Switch the slow overlays off there, and
      // back on when the reader moves to a real timeframe.
      chart.setDrawings(loadDrawings());
      const fast = isSecondInterval(iv);
      if (fast !== st.wasFast) {
        chart.setOptions({ ema200: !fast, ema50: !fast, bb: false });
        $$('#toggles .toggle', el).forEach((b) => b.classList.toggle('on', !!chart.opts[b.dataset.k]));
        st.wasFast = fast;
      }
      // VWAP restarts every UTC day, so on a daily or weekly candle it is just
      // that candle's average price; the toggle is switched off there.
      const daily = (INTERVAL_MS[iv] || 0) >= 864e5;
      const vwapBtn = $('#toggles .toggle[data-k="vwap"]', el);
      if (vwapBtn) {
        vwapBtn.disabled = daily;
        vwapBtn.title = daily ? 'VWAP restarts each day, so on daily or weekly candles it would only repeat each candle\'s average price.' : '';
        if (daily && chart.opts.vwap) { chart.setOptions({ vwap: false }); vwapBtn.classList.remove('on'); }
      }
      const r = await getCandles(coin, iv, isSecondInterval(iv) ? (MAX_BARS[iv] || 600) : 1500);
      if (st.disposed || iv !== st.interval) return;
      st.candles = r.candles; st.source = r.source; st.tested = isTestedSource(r);
      $('#srcChip', el).textContent = r.source === 'binance' ? `● Live · Binance ${pair}` : r.venue ? `● ${r.venue} · updates every 20s` : r.source === 'demo' ? 'Demo data' : 'CoinGecko (delayed)';
      $('#srcChip', el).className = `chip ${r.source === 'binance' || r.venue ? 'up' : r.source === 'demo' ? 'warn' : ''}`;
      chart.setData(r.candles);
      updateSignal();
      if (liveUnsub) liveUnsub();
      if (r.source === 'binance') {
        // Binance streams 1s candles but nothing between 1s and 1m, so the 5s and
        // 10s charts merge the 1s stream into the bucket that is still open.
        const streamIv = isSecondInterval(iv) ? '1s' : iv;
        const bucketMs = INTERVAL_MS[iv] || 6e4;
        // On a second chart a candle closes every second. Recomputing the whole
        // signal that often would heat the phone for nothing, so cap it at 5s.
        let lastSignalAt = 0;
        const refreshSignal = () => {
          if (!isSecondInterval(iv)) { updateSignal(); return; }
          if (Date.now() - lastSignalAt < 5000) return;
          lastSignalAt = Date.now();
          updateSignal();
        };
        liveUnsub = live.subscribe(`${pair}@kline_${streamIv}`, (m) => {
          const k = m.k;
          let c = { t: k.t, o: +k.o, h: +k.h, l: +k.l, c: +k.c, v: +k.v };
          const n = st.candles.length;
          if (!n) return;
          let closed = k.x;
          if (streamIv !== iv) {
            const t = Math.floor(c.t / bucketMs) * bucketMs;
            const open = st.candles[st.candles.length - 1];
            if (open && open.t === t) {
              c = { t, o: open.o, h: Math.max(open.h, c.h), l: Math.min(open.l, c.l), c: c.c, v: open.v + c.v };
              closed = false;
            } else {
              c = { ...c, t };
              closed = true; // the previous bucket just finished
            }
          }
          chart.update(c);
          st.candles = chart.candles;
          setPrice(c.c);
          if (closed) refreshSignal();
        });
      }
      if (r.venue) {
        // Gate.io, HTX and OKX push candles over WebSocket. A poll stays as the
        // fallback and only fetches once nothing has streamed for 30 s.
        const step = INTERVAL_MS[iv];
        let streamedAt = 0, filling = null;
        // Fetch whatever the chart lacks since its last candle: the newest few
        // on a poll, or the whole gap after the socket or the tab slept.
        const catchUp = () => (filling ??= (async () => {
          const lastT = st.candles[st.candles.length - 1]?.t ?? 0;
          const n = Math.min(1000, Math.max(3, Math.ceil((Date.now() - lastT) / step) + 2));
          const fresh = await exchangeCandles(coin, iv, n, r.source).catch(() => null);
          if (!fresh || st.disposed || iv !== st.interval) return;
          let closed = false;
          for (const c of fresh.candles) { if (c.t >= lastT) { if (c.t > lastT) closed = true; chart.update(c); } }
          st.candles = chart.candles;
          setPrice(st.candles[st.candles.length - 1].c);
          if (closed) updateSignal();
        })().finally(() => { filling = null; }));
        const stopStream = streamCandles(r.source, String(coin.symbol).toUpperCase(), iv, (c) => {
          if (st.disposed || iv !== st.interval || filling) return;
          streamedAt = Date.now();
          const lastT = st.candles[st.candles.length - 1]?.t ?? 0;
          if (c.t > lastT + step) { catchUp(); return; } // candles went by while nothing streamed
          if (c.t < lastT) return;
          chart.update(c);
          st.candles = chart.candles;
          setPrice(c.c);
          if (c.t > lastT) updateSignal();
        }, (on) => {
          const chip = $('#srcChip', el);
          if (chip && !st.disposed && iv === st.interval) chip.textContent = on ? `● Live · ${r.venue}` : `● ${r.venue} · updates every 20s`;
        });
        const timer = setInterval(() => {
          if (!st.disposed && iv === st.interval && Date.now() - streamedAt >= 30e3) catchUp();
        }, 20e3);
        liveUnsub = () => { clearInterval(timer); if (stopStream) stopStream(); };
      }
      runAi();
      runBt();
    } catch (err) {
      $('#chart', el).innerHTML = errorBox(err.message);
      $('#signalCard', el).innerHTML = `<h3>Indicator reading unavailable</h3><p class="muted">${esc(err.message || 'The candle source did not return enough data.')}</p><p class="fine">${err.notListed ? 'Its price above comes from CoinGecko, which has no candles for it either. The AI trader skips it too.' : 'Try another timeframe, or retry when the market source is reachable.'}</p>`;
      $('#fcCard', el).innerHTML = '<h3>AI forecast unavailable</h3><p class="muted">A forecast needs the same candle history as the chart, so none was generated.</p>';
    }
  }

  // The exchange quotes BTC to two decimals and PEPE to eight; show exactly what
  // it quotes rather than a rounded version of it.
  getTickSize(pair).then((dp) => { if (dp !== null && !st.disposed) { st.dp = dp; setPrice(st.lastPrice ?? coin.price); } }).catch(() => {});

  // The 24h change is quoted against the price 24 hours ago, so that anchor is
  // derived once from the figures the coin arrived with and the change is
  // recomputed from it on every tick.
  const anchor24h = Number.isFinite(coin.price) && Number.isFinite(coin.change24h) && coin.change24h !== -100
    ? coin.price / (1 + coin.change24h / 100)
    : null;
  let lo24 = Number.isFinite(coin.low24h) ? coin.low24h : null;
  let hi24 = Number.isFinite(coin.high24h) ? coin.high24h : null;

  function setPrice(p) {
    if (p === null || p === undefined) return;
    st.lastPrice = p;
    const node = $('#px', el);
    if (!node) return;
    const text = money(p, { dp: st.dp });
    node.textContent = text;
    document.title = `${coin.symbol} ${text} · CoinVantage`;

    // These two sat next to a live price showing page-load values, so a coin
    // could tick up for an hour while the badge beside it still read -2%.
    const chg = $('#pxChg', el);
    if (chg && anchor24h) chg.innerHTML = changeHtml((p / anchor24h - 1) * 100);
    const rng = $('#range24', el);
    if (rng && lo24 !== null && hi24 !== null) {
      if (p < lo24) lo24 = p;
      if (p > hi24) hi24 = p;
      rng.textContent = `${usd(lo24)} – ${usd(hi24)}`;
    }
  }

  // Signals: current timeframe + confluence across others
  const mtfCache = {};
  async function updateSignal() {
    if (!st.candles.length) return;
    const sig = generateSignal(st.candles, { interval: st.interval });
    st.signal = sig;
    mtfCache[st.interval] = sig;
    await Promise.all(['15m', '1h', '4h', '1d'].filter((iv) => !mtfCache[iv]).map(async (iv) => {
      try { const r = await getCandles(coin, iv, 300); mtfCache[iv] = generateSignal(r.candles, { interval: iv }); } catch { /* skip */ }
    }));
    if (st.disposed) return;
    remember(coin.symbol, st.interval, { signal: sig });
    drawSignal(sig, confluence(mtfCache));
    if (sig.ok) {
      const lv = [];
      sig.levels.resistances.slice(0, 2).forEach((p, i) => lv.push({ price: p, label: i ? '' : 'Resistance', color: cssVar('--down') }));
      sig.levels.supports.slice(0, 2).forEach((p, i) => lv.push({ price: p, label: i ? '' : 'Support', color: cssVar('--up') }));
      if (sig.plan) lv.push({ price: sig.plan.stopLoss, label: 'Stop-loss', color: cssVar('--warn') }, { price: sig.plan.takeProfits[1], label: 'Target (TP2)', color: cssVar('--series-1') });
      chart.setLevels(lv);
    }
  }

  // The AI signal: what the chart's published trading rule does with this
  // coin right now — buy, hold, sell or wait — and that rule's record on
  // candles it was not picked on, measured exactly this way (one coin, one
  // trade at a time). A definite answer, with the evidence for it.
  let aiSig = { key: '', v: null };
  function aiSignalHtml() {
    // only on real exchange candles: on demo or CoinGecko data its trades would be invented
    if (!st.tested) return `<div class="ai-signal fine"><b>AI signal</b> — none here: ${esc(coin.symbol)} has no exchange candles on this chart (only CoinGecko's line or demo data), and the rules were only tested on exchange candles.</div>`;
    if (AI_SITS_OUT.includes(st.interval)) {
      const bt = st.backtest?.ok && st.backtestIv === st.interval ? st.backtest : null;
      const why = bt && bt.tradeCount >= 5
        ? ` On these candles its rule would have made ${bt.tradeCount} trades and ${bt.totalReturnPct >= 0 ? '+' : '−'}${Math.abs(bt.totalReturnPct).toFixed(1)}% after fees, which is why.`
        : '';
      return `<div class="ai-signal">
        <div class="row spread"><b>AI signal · ${esc(st.interval)}</b><span class="chip" style="font-weight:700">SITS OUT</span></div>
        <p style="margin:6px 0 0">The AI trader works on 15m and slower charts. A typical move on the ${esc(INTERVAL_LABEL[st.interval] || st.interval)} chart is smaller than the fees on a trade, so it does not trade here.${why}</p>
        <p class="fine" style="margin:6px 0 0">Its reading on the charts it does trade is right below.</p></div>`;
    }
    // slower charts where its tested rules did not make money: it sits out there too
    const guard = profitGuard(DEFAULT_CONFIG, st.interval);
    if (!guard.trades) {
      return `<div class="ai-signal">
        <div class="row spread"><b>AI signal · ${esc(st.interval)}</b><span class="chip" style="font-weight:700">SITS OUT</span></div>
        <p style="margin:6px 0 0">${esc(profitGuardText(guard))}</p>
        <p class="fine" style="margin:6px 0 0">Its reading on the other charts is right below.</p></div>`;
    }
    const closed = st.candles.slice(0, -1); // decided on closed candles only
    const key = `${st.interval}|${closed.length}|${closed.at(-1)?.t}`;
    if (aiSig.key !== key) aiSig = { key, v: aiSignal(closed, st.interval, coin.symbol) };
    const a = aiSig.v;
    if (!a) return '';
    const m = (v) => money(v, { dp: st.dp });
    const sg = (v, unit = '%') => `${v >= 0 ? '+' : '−'}${Math.abs(+(+v).toFixed(2))}${unit}`;
    const p1 = (v) => +(+v).toFixed(1);
    const r = a.rules;
    const exitWords = `${r.trailAtr ? `a stop trailing ${r.trailAtr} ATR under the highest price since it bought` : `the target`}${r.signalExitBars ? ` or after ${r.signalExitBars} candles of signal reversal` : ''}`;
    const label = { buy: 'BUY', hold: 'HOLD', sell: 'SELL', wait: 'WAIT' }[a.action];
    const tone = { buy: 'up', hold: 'up', sell: 'down', wait: '' }[a.action];
    const what = a.action === 'buy' ? `It bought on the last closed candle at ${m(a.entry)}. Stop ${m(a.stop)} (${sg(+((a.stop / a.entry - 1) * 100).toFixed(2))}); it sells at ${a.target ? `the target ${m(a.target)}, ` : ''}${exitWords}.`
      : a.action === 'hold' ? `In a trade: bought ${a.barsHeld ?? '?'} candle${a.barsHeld === 1 ? '' : 's'} ago at ${m(a.entry)}, ${sg(a.openPct)} since. Stop now ${m(a.stop)}${a.target ? `, target ${m(a.target)}` : ''}; it sells at ${exitWords}.`
        : a.action === 'sell' ? `Its trade closed on the last candle (${esc(a.why)}) at ${m(a.exit)}: ${sg(p1(a.pnlPct))} from ${m(a.entry)}${a.r !== null ? `, ${sg(a.r, 'R')}` : ''}.`
          : `No buy now: ${esc(a.why)}.${a.last ? ` Its last ${esc(coin.symbol)} trade closed ${ago(a.last.exitAt)} (${esc(a.last.why)}, ${sg(p1(a.last.pnlPct))}).` : ''}`;
    const t = CHART_TESTED[st.interval];
    const x = a.record;
    const rec = !a.tested ? `This rule was never tested on the ${esc(st.interval)} chart, so this signal has no record here. It was tested on ${Object.keys(CHART_TESTED).filter((k) => CHART_TESTED[k]?.standard).join(', ')}.`
      : x ? `How buys like this did on candles the rules were not chosen on (${t.coins ?? CHART_TESTED.coins} coins, ${t.from} → ${t.to}): ${x.n.toLocaleString('en-US')} buys, ${p1(x.winPct)}% won, average ${sg(x.avgR, 'R')} a trade (R = the amount risked between entry and stop; wins averaged ${sg(x.avgWinR, 'R')}, losses ${sg(x.avgLossR, 'R')}). The price was higher ${x.H} candles after a buy ${p1(x.fwdUpPct)}% of the time, against ${p1(x.baseUpPct)}% from any candle${x.fwdLo > x.baseUpPct ? ' — more often than chance.' : ` — no better than chance, so a BUY here is not a forecast that the price will rise.`} A buy at a random candle held as long made ${sg(x.randPct)} a trade, against ${sg(x.avgPct)} for these. As a whole account the rules made ${sg((t.adopt ? t.own : t.standard).ret)} per ${t.block} against ${sg(t.hold)} for holding the same coins.`
        : `Tested as the AI trader's rule: ${sg((t.adopt ? t.own : t.standard).ret)} per ${t.block} against ${sg(t.hold)} for holding the same coins.`;
    // what it did on this coin's own candles: real prices, but the rules were
    // chosen on history that includes many of them, so this flatters it
    const pt = a.past;
    const day = (t) => new Date(t).toISOString().slice(0, st.interval === '1d' || st.interval === '1w' ? 10 : 16).replace('T', ' ');
    const past = pt.trades
      ? `<details class="mt"><summary class="fine" style="cursor:pointer">Its trades on ${esc(coin.symbol)} over these candles: ${pt.trades}, ${pt.wins} won, average ${sg(pt.avgPct)} a trade after fees (holding ${esc(coin.symbol)} from ${esc(day(pt.from))}: ${sg(pt.holdPct)})</summary>
        <div class="tbl-wrap"><table class="tbl fit fine"><thead><tr><th class="l">Bought</th><th class="l hide-p">Sold</th><th class="hide-p">Entry → exit</th><th>Result</th><th class="l">Why it sold</th></tr></thead><tbody>
          ${pt.recent.map((t) => `<tr><td class="l">${esc(day(t.openedAt))}<small class="show-p-block">sold ${esc(day(t.exitAt))}</small></td><td class="l hide-p">${esc(day(t.exitAt))}</td><td class="wrap hide-p">${m(t.entry)} → ${m(t.exit)}</td><td class="${t.netPct >= 0 ? 'up' : 'down'}">${sg(t.netPct)}</td><td class="l wrap">${esc(t.why)}</td></tr>`).join('')}
        </tbody></table></div>
        <p class="fine" style="margin:6px 0 0">The last ${pt.recent.length} shown. Real prices, but the rules were chosen on history that includes many of these candles, so this looks better than it will live; the record above is the one to expect.</p></details>`
      : `<p class="fine" style="margin:6px 0 0">It made no trades on ${esc(coin.symbol)} over these candles (holding from ${esc(day(pt.from))}: ${sg(pt.holdPct)}).</p>`;
    return `<div class="ai-signal">
      <div class="row spread"><b>AI signal · ${a.tested ? `tested ${esc(st.interval)} rule` : `rule untested on ${esc(st.interval)}`}</b><span class="chip ${tone}" style="font-weight:700">${label}</span></div>
      <p style="margin:6px 0 0">${what}</p>
      ${more('Its record', `<p class="fine">${rec} Simulated, fees included; a record is not a promise.</p>
      <p class="fine" id="aiLive" hidden></p>
      ${past}`)}</div>`;
  }

  // What the AI trader does with this coin: whether it holds it, the rules it
  // uses for it, and on the chart it trades, whether its buy rule is met on
  // the last closed candle — asked of the same engine function the trader
  // uses, so this page cannot promise a buy the trader would not make.
  let aiNote = { key: '', html: '' };
  function aiTraderHtml(sig) {
    const saved = load('traderCfg', {}) || {};
    const state = load('traderState', null);
    const lessons = load('traderLessons', []) || [];
    const chart = state?.interval || saved.interval || DEFAULT_CONFIG.interval;
    const universe = saved.universe || DEFAULT_CONFIG.universe;
    const customRules = saved.strategy === 'custom';
    const base = { ...DEFAULT_CONFIG, ...Object.fromEntries(Object.entries(saved).filter(([k]) => ['minAdx', 'maxEntryRsi', 'excluded', 'strategy', 'custom'].includes(k))) };
    const perCoin = !saved.ownRulesOff && saved.strategy !== 'custom' && chart === PER_COIN_RULES.interval ? PER_COIN_RULES.rules : null;
    const rules = rulesFor({ ...rulesForChart(base, chart, lessons), perCoin }, coin.symbol);
    const pos = state?.open?.[coin.symbol];
    const closed = st.candles.slice(0, -1); // the trader decides on closed candles only
    const longSetup = sig?.plan?.side === 'long';
    const key = JSON.stringify([chart, st.interval, closed.at(-1)?.t, !!pos, universe.includes(coin.symbol), rules, longSetup]);
    if (key === aiNote.key) return aiNote.html;
    const sym = coin.symbol;
    let status;
    if (pos) status = `It holds ${sym}: bought ${new Date(pos.openedAt).toISOString().slice(0, 10)} at ${money(pos.entry, { dp: st.dp })}, stop ${money(pos.stop, { dp: st.dp })}, ${pos.tp ? `target ${money(pos.tp, { dp: st.dp })}` : 'trailing stop'}.`;
    else if (!universe.includes(sym)) status = `${sym} is not on its list of coins; add it in Trading → Settings to let it trade this one.`;
    else if (st.interval !== chart) status = `It trades the ${chart} chart; switch this page to ${chart} to see whether its buy rule is met now.`;
    else if (closed.length < 220) status = 'There is not enough history on this chart for its rules yet.';
    else {
      const ind = computeAll(closed), i = closed.length - 1;
      const score = scoreAt(closed, ind, i).score;
      const code = entryBlocker(rules, { symbol: sym, candles: closed, ind, regime: null }, i, score);
      status = code ? `On the last closed ${chart} candle it would not buy: ${blockerText(code, rules, score, { rsi: ind.rsi[i] })}.${longSetup ? ' The long setup above comes from the chart score; the trader buys only on its own tested rule.' : ''}`
        : `On the last closed ${chart} candle its buy rule is met${rules.marketFilter ? ' (its Bitcoin-trend filter is checked on the Trading page)' : ''}; it buys at its next check if it has a free slot and the cash.${longSetup ? '' : ' The chart score shows no long setup above; the trader follows its own tested rule, not the score.'}`;
    }
    const html = `<div class="mt" style="border-top:1px solid var(--border);padding-top:10px"><div class="row spread"><b>AI trader on ${esc(sym)}</b><a class="fine" href="#/trader">Trading →</a></div>
      <p class="fine" style="margin:6px 0 0">${esc(status)}</p>
      ${more('The rules it follows', `<p class="fine">${perCoin?.[sym] ? 'It trades rules chosen on this coin\'s own daily history: ' : customRules ? 'It trades your own rules: ' : `Its rules on ${esc(chart)}: `}${esc(rulesInWords(rules))} Simulated money only.</p>`)}</div>`;
    aiNote = { key, html };
    return html;
  }

  // The server's live record of this signal for this coin and chart, if it is
  // one of the tracked ones: written at each close, before the outcome.
  const aiLiveCache = new Map();
  async function fillAiLive() {
    if (!backendEnabled() || !st.tested) return;
    const key = `${coin.symbol}:${st.interval}`;
    let stats = aiLiveCache.get(key);
    if (stats === undefined) {
      const rows = await getAiRecord({ symbol: coin.symbol, interval: st.interval, limit: 2000 }).catch(() => null);
      stats = rows && rows.length ? aiRecordStats(rows)[st.interval] || null : null;
      aiLiveCache.set(key, stats);
    }
    const node = $('#aiLive', el);
    if (!node || !stats || `${coin.symbol}:${st.interval}` !== key) return;
    const day = new Date(stats.since).toISOString().slice(0, 10);
    node.innerHTML = `<b>Live on the server</b> since ${esc(day)}: ${stats.logged} closed candle${stats.logged === 1 ? '' : 's'} logged; ${stats.buys ? `the price was higher after ${shareText(stats.buyUp, stats.buys)} graded buy${stats.buys === 1 ? '' : 's'}` : 'no buy graded yet'}${stats.trades ? `; ${stats.trades} trade${stats.trades === 1 ? '' : 's'} closed, average ${stats.avgTradePct >= 0 ? '+' : ''}${stats.avgTradePct}% after fees` : ''}. <a href="#/track">Track record →</a>`;
    node.hidden = false;
  }

  function drawSignal(sig, conf) {
    const card = $('#signalCard', el);
    // The plain-English summary is a long read, so it sits under the chart at
    // full width instead of stretching the 360px sidebar far below everything else.
    const sumCard = $('#summaryCard', el);
    if (sumCard) {
      const html = sig.ok ? summaryHtml(sig) : '';
      sumCard.innerHTML = html;
      sumCard.hidden = !html;
    }
    if (!sig.ok) { card.innerHTML = `<h3>Signal</h3><p class="muted">${esc(sig.reason)}</p>`; return; }
    const plan = sig.plan;
    const meter = signalMeter(sig.score);
    const warnings = riskWarnings({
      // the AI's signal card already says why it sits out on short charts
      signal: sig, forecast: st.fcView || st.forecast, backtest: aiSitsOut(st.interval) ? null : st.backtest, interval: st.interval,
      trust: directionTrustFor(st.interval, st.ledger || loadLedger()).trust,
      anomalies: st.anomalies || [],
      noEdgeTimeframe: (TESTED_ACCURACY.noEdge || []).includes(st.interval) || (['1s', '5s', '10s', '1m', '5m', '1w'].includes(st.interval)),
      // Say which kind of "no edge": tested and lost to the baseline, or never tested.
      noEdgeText: TESTED_ACCURACY.recheck?.[st.interval]
        ? `In the latest test (${TESTED_ACCURACY.recheck.measuredOn}, ${TESTED_ACCURACY.recheck[st.interval].n ?? 240} forecasts on ${st.interval} across ${TESTED_ACCURACY.recheck[st.interval].coins ?? 12} coins) the forecast engine called the direction right ${TESTED_ACCURACY.recheck[st.interval].hit}% of the time against ${TESTED_ACCURACY.recheck[st.interval].baseline}% for always naming the commoner direction, ${TESTED_ACCURACY.recheck[st.interval].hit > TESTED_ACCURACY.recheck[st.interval].baseline ? 'ahead of it in this run but not in the runs before, so it is not counted as an edge' : 'so it has no measured edge on this chart'}, and no direction is shown.${ruleSearchText(st.interval)}`
        : typeof TESTED_ACCURACY[st.interval] === 'number'
        ? `In the release test (${TESTED_ACCURACY.testsPerInterval} forecasts on ${st.interval}) the forecast engine was right ${TESTED_ACCURACY[st.interval]}% of the time against a ${TESTED_ACCURACY.baseline[st.interval]}% baseline, so it has no measured edge on this chart. A probability shown here is background, not a reason to act.`
        : `The forecast engine has never been tested on the ${st.interval} chart, so it has no measured accuracy here. A probability shown here is background, not a reason to act.`,
    });
    // "No measured edge" is true of the chart, not news about today: it is said
    // in one line, and the test behind it folds under it.
    const noEdge = warnings.find((w) => w.key === 'no-edge');
    const today = warnings.filter((w) => w !== noEdge);
    const rate = upRateFor(st.interval, sig.score);
    card.innerHTML = `
      <div class="card-h"><h3>${icon('bolt', 16)} Trade signal</h3><span class="fine">${INTERVAL_LABEL[st.interval]} candles</span></div>
      ${aiSignalHtml()}
      <div class="read">
        <div class="row spread"><span class="k">This chart reads</span><span class="fine">${sig.score > 0 ? '+' : ''}${sig.score} of 100</span></div>
        <div class="big ${sig.tone}">${sig.text}</div>
        <div class="meter-track" role="img" aria-label="${esc(meter.label)}: ${sig.score} on a scale from minus 100 to 100"><i class="meter-needle" style="left:${meter.pos}%"></i></div>
        <div class="row spread fine"><span>Strong fall</span><span>Strong rise</span></div>
      </div>
      <div class="mtf" aria-label="The same reading on the other charts">${['15m', '1h', '4h', '1d'].map((iv) => { const x = mtfCache[iv]; return `<div${iv === st.interval ? ' class="on"' : ''}><div class="k">${iv}</div><div class="v ${x?.ok ? x.tone : 'flat'}">${x?.ok ? x.text : '—'}</div></div>`; }).join('')}</div>
      ${conf ? `<p class="fine together">All four together: <b class="${conf.tone}">${conf.text}</b> (${conf.score > 0 ? '+' : ''}${conf.score})</p>` : ''}
      ${more('What a reading like this is worth', `<p class="fine">It measures how strongly the indicators agree right now. It is not a probability and not a trade call. ${rate ? `On ${esc(st.interval)}, readings like this were followed by a higher price <b>${rate.upRatePct}%</b> of the time.` : `How often readings like this were followed by a higher price has not been measured on ${esc(st.interval)} (it was measured on 15m, 1h, 4h and 1d).`} A high score means the move is already extended, not that it will continue.</p>
        ${noEdge ? `<p class="fine">${esc(noEdge.text)}</p>` : ''}`)}
      ${today.length ? `<div class="risk-list mt">${today.map((w) => `<div class="risk-item ${w.level}">${icon('info', 14)}<span>${esc(w.text)}</span></div>`).join('')}</div>` : ''}
      ${plan ? `
        <h3 class="mt" style="margin-bottom:8px">${esc(plan.title)}</h3>
        <p class="fine" style="margin:0 0 8px">${(() => {
          // what trades with exactly these stop and target distances did in testing
          const g = geometryFor(st.interval);
          return g.tested && Number.isFinite(g.ev)
            ? `Not a trade call. Entered at every candle with this stop and target distance, trades on ${esc(st.interval)} ${g.ev >= 0 ? `made ${g.ev.toFixed(3)}R` : `lost ${Math.abs(g.ev).toFixed(3)}R`} each in testing, fees included (R is the amount risked). The AI signal above is the tested rule.`
            : `Not a trade call: levels sized from this chart's volatility, never tested on ${esc(st.interval)}. The AI signal above is the tested rule.`;
        })()}</p>
        <div class="plan">
          <div><div class="k">Entry zone</div><div class="v">${money(plan.entryZone[0])} – ${money(plan.entryZone[1])}</div></div>
          <div><div class="k">Stop-loss</div><div class="v down">${money(plan.stopLoss)} <span class="fine">(${plan.riskPct}%)</span></div></div>
          <div><div class="k">Take-profit 1</div><div class="v up">${money(plan.takeProfits[0])}</div></div>
          <div><div class="k">Take-profit 2 / 3</div><div class="v up">${money(plan.takeProfits[1])} / ${money(plan.takeProfits[2])}</div></div>
        </div>
        <ul class="reasons mt">${(plan.exits || plan.exitRules.map((text) => ({ text }))).map((r) => `<li class="s">${esc(r.text).replace('{price}', r.price != null ? money(r.price) : '')}</li>`).join('')}</ul>`
      : `<h3 class="mt" style="margin-bottom:8px">No trade: wait for a trigger</h3><ul class="reasons">${sig.waitFor.map((w) => `<li class="b">${esc(w)}</li>`).join('')}</ul>`}
      ${aiTraderHtml(sig)}
      ${more(`Why this reading: ${sig.reasons.bullish.length} for a rise, ${sig.reasons.bearish.length} for a fall`, `<ul class="reasons">${sig.reasons.bullish.map((r) => `<li class="b">${esc(r)}</li>`).join('')}${sig.reasons.bearish.map((r) => `<li class="s">${esc(r)}</li>`).join('')}</ul>`)}`;
    fillAiLive();
  }

  // The plain-English version of the numbers below it: what to buy, when to buy,
  // when to sell, where you are wrong, and how much to risk.
  function summaryHtml(sig) {
    const sum = tradeSummary({
      signal: { ...sig, coinSymbol: coin.symbol },
      forecast: st.forecast?.ok ? forecastFacts(st.forecast, st.interval, directionTrustFor(st.interval, st.ledger || loadLedger()).trust) : null,
      timing: condenseTiming(st.timing),
      interval: st.interval,
      horizonText: st.forecast ? horizonText(st.interval, st.forecast.horizon) : null,
      mtf: mtfCache,
      fmt: (v) => money(v, { dp: st.dp }),
      dur: (bars) => horizonText(st.interval, bars),
    });
    if (!sum.steps.length && sum.verdict === 'NO READING') return '';
    const fc = st.forecast?.ok ? st.fcView || st.forecast : null;
    const held = fc && /([\d.]+)% of the time/.exec(coverage('band80'))?.[1];
    const waits = sig.plan ? [] : (sig.waitFor || []).slice(0, 2);
    const plan = sig.plan;
    const conf = confluence(mtfCache);
    const step = (x) => `<dt>${esc(x.label)}</dt><dd>${esc(x.text)}</dd>`;
    return `
      <div class="card-h"><h3>${icon('ai', 16)} The short version</h3><span class="chip ${sum.tone === 'warn' ? 'warn' : sum.tone}">${esc(sum.verdict.charAt(0) + sum.verdict.slice(1).toLowerCase())}</span></div>
      <p class="short-lead">${esc(sum.headline)}</p>
      <div class="short-facts">
        <div><span class="k">${fc ? `In ${esc(horizonText(st.interval, fc.horizon))} it is likely between` : 'Where it may go'}</span>
          <b>${fc ? `${money(fc.range.p10)} and ${money(fc.range.p90)}` : st.forecast ? 'No forecast on this chart' : 'Working it out…'}</b>
          <span class="fine">${held ? `Ranges like this held ${held}% of the time in tests.` : fc ? 'This chart was never tested.' : ''}</span></div>
        <div><span class="k">Up or down?</span>
          <b class="${conf ? conf.tone : 'flat'}">${conf ? esc(conf.text) : 'Not enough charts to say'}</b>
          <span class="fine">${conf ? 'What the 15m to 1d charts show together now. No model here has beaten chance at calling the next move.' : ''}</span></div>
        <div><span class="k">${plan ? (plan.side === 'long' ? 'Where the idea is wrong' : 'Level to watch') : 'What would change it'}</span>
          ${plan ? `<b>${money(plan.stopLoss, { dp: st.dp })}</b><span class="fine">${plan.side === 'long' ? `A close below it, ${plan.riskPct}% down, ends the setup.` : 'A close beyond it ends the setup.'}</span>`
    : waits.length ? `<ul>${waits.map((w) => `<li>${esc(w)}</li>`).join('')}</ul>` : '<b>No trigger yet</b>'}</div>
      </div>
      ${more('The full reading', `<dl class="steps">${sum.steps.map(step).join('')}</dl>`)}
      ${more('How far to trust it', `<p>${esc(sum.confidence.charAt(0).toUpperCase() + sum.confidence.slice(1))} confidence. ${esc(sum.confidenceWhy || '')}</p>${sum.caveats.map((c) => `<p>${esc(c)}</p>`).join('')}`)}`;
  }

  // ------------------------------------------------------------ AI forecast
  async function runAi() {
    const iv = st.interval, H = st.horizon;
    if (st.candles.length < 200) {
      $('#fcCard', el).innerHTML = `<h3>AI forecast</h3><p class="muted">Needs at least 200 candles of history on this timeframe.</p>`;
      if (st.tab === 'forecast' || st.tab === 'patterns') drawTab();
      return;
    }
    let fc;
    try {
      fc = await runForecast(st.candles, { horizon: H, intervalMs: INTERVAL_MS[iv] });
    } catch (err) {
      if (st.disposed || iv !== st.interval || H !== st.horizon) return;
      st.forecast = { ok: false, reason: err?.message || 'The forecast engine could not finish with this candle history.' };
      st.timing = null;
      $('#fcCard', el).innerHTML = `<h3>AI forecast unavailable</h3><p class="muted">${esc(st.forecast.reason)}</p><p class="fine">The indicator reading above is still valid; no forecast value is made up.</p>`;
      if (st.tab === 'forecast' || st.tab === 'patterns') drawTab();
      return;
    }
    if (st.disposed || iv !== st.interval || H !== st.horizon) return;
    st.forecast = fc;
    st.timing = fc.ok ? timingOutlook(fc, { intervalMs: INTERVAL_MS[iv], interval: iv }) : null;

    // Local self-improvement ledger: resolve forecasts whose horizon has passed
    // on this coin/interval, then record the new one before its outcome is known.
    // Only on real exchange candles: demo prices are invented, and grading a
    // forecast against them would teach the device's learning made-up outcomes.
    try {
      let ledger = loadLedger();
      const learn = st.tested && !stable;
      if (learn) ledger = resolveDueLedger(ledger, st.candles, { symbol: coin.symbol, interval: iv });
      st.ensemble3 = threeModelEnsemble(st.candles, { ledger, horizon: H });
      if (learn) {
        if (fc.ok && Number.isFinite(fc.probUp) && fc.path?.length) {
          // the three cross-check models' calls go in with the forecast, so each
          // is graded on its own record and earns its own weight
          const e3 = st.ensemble3;
          ledger = recordForecast(ledger, {
            symbol: coin.symbol, interval: iv, price: fc.lastPrice, probUp: fc.probUp,
            horizonBars: fc.horizon, horizonAt: fc.path[fc.path.length - 1]?.t,
            families: e3?.ok ? { ...Object.fromEntries(e3.models.map((m) => [m.key, m.probUp])), blend: e3.probUp } : null,
          });
        }
        saveLedger(ledger);
      }
      st.ledger = ledger;
      st.anomalies = anomalyFlags(st.candles);
    } catch { /* ledger is a convenience, never load-bearing */ }
    // AI learning center: the blend with the weights the cloud learned on this
    // chart; without the cloud, this chart's readings are logged here for grading.
    const cloudRec = st.tested && !stable ? (await cloudLearning().catch(() => null))?.[iv] || null : null;
    if (st.disposed || iv !== st.interval || H !== st.horizon) return;
    st.learned = st.tested && !stable ? learnFromChart({ symbol: coin.symbol, interval: iv, candles: st.candles, forecastProb: fc.ok ? fc.probUp : null, cloud: cloudRec }) : null;

    const trustNow = directionTrustFor(iv, st.ledger || loadLedger()).trust;
    if (fc.ok && st.tested && !stable) {
      // Logged before the outcome is known, so "your hit rate" is honest. Never
      // for demo prices: this goes to the account's record on the server. What
      // is logged is what the page shows: where the direction is not reliable
      // no chance of a rise is shown, so none is logged and none is graded.
      const shownDir = directionReliable(iv, trustNow);
      logForecastShown({
        symbol: coin.symbol, interval: iv, price: fc.lastPrice,
        probUp: shownDir ? shownProbUp(fc.probUp, iv, trustNow) : null,
        targetPrice: shownDir ? fc.targetPrice : fc.lastPrice, horizonBars: fc.horizon,
        horizonAt: fc.path[fc.path.length - 1]?.t, modelAccuracy: fc.ensemble?.accuracy ?? null,
      });
    }
    // what is shown: without the lean where the direction is not reliable
    st.fcView = fc.ok ? forecastForDisplay(fc, iv, trustNow) : fc;
    st.moveCall = fc.ok ? moveSizeCall(st.candles, fc.horizon, iv) : null;
    remember(coin.symbol, iv, { forecast: st.fcView, timing: st.timing });
    // the summary reads the forecast, so redraw the signal card now it exists
    if (st.signal?.ok && !st.disposed && iv === st.interval) updateSignal();
    if (!fc.ok) { $('#fcCard', el).innerHTML = `<h3>AI forecast</h3><p class="muted">${esc(fc.reason)}</p>`; return; }
    // the AI's predicted path, always drawn as a line, with how often its direction was right in tests
    const aiPath = (st.fcView.leanRemoved ? st.fcView.rawPath : st.fcView.path)?.map((p) => p.p50);
    const dirTest = TESTED_ACCURACY.recheck?.[iv];
    chart.setProjection(st.fcView.path, { leanRemoved: Boolean(st.fcView.leanRemoved), held80: held80(), aiPath, dirHit: dirTest?.hit ?? null, seed: `${coin.symbol}:${iv}:${st.candles[st.candles.length - 1]?.t}` });
    drawForecastCard(st.fcView);
    if (st.tab === 'forecast' || st.tab === 'patterns') drawTab();
  }

  // The tested share of outcomes inside the 80% range on this chart, written on the graph itself.
  function held80() {
    const x = (st.fcView || st.forecast)?.leanRemoved && FORECAST_TESTED.centred[st.interval];
    const v = typeof x?.band80 === 'number' ? x.band80 : TESTED_ACCURACY.band80?.[st.interval];
    return typeof v === 'number' ? v : null;
  }

  // Measured share of real outcomes that landed inside a forecast range: this
  // chart's own test where it was run, and the whole release test beside it.
  // "held 77.8% of the time on 1h across ..." as a few words, for a table row
  const coverageShort = (band) => { const held = /([\d.]+)% of the time/.exec(coverage(band))?.[1]; return held ? `held ${held}%` : ''; };
  function coverage(band) {
    const x = (st.fcView || st.forecast)?.leanRemoved && FORECAST_TESTED.centred[st.interval];
    if (typeof x?.[band] === 'number') return `held ${x[band]}% of the time on ${esc(st.interval)} across ${x.tests.toLocaleString('en-US')} tests on ${x.coins} coins (${x.tests === FORECAST_TESTED.perChart ? FORECAST_TESTED.measuredOn : FORECAST_TESTED.centredMeasuredOn})${x.widen && x.asDrawnBefore?.[band] != null ? `; drawn ${Math.round((x.widen - 1) * 100)}% wider here, ${x.asDrawnBefore[band]}% without the widening on the same candles, which the width was not fitted on` : ''}`;
    const own = TESTED_ACCURACY[band]?.[st.interval];
    const all = `${TESTED_ACCURACY.bandsAll[band]}% across all ${TESTED_ACCURACY.tests.toLocaleString()} tests`;
    return typeof own === 'number' ? `held ${own}% of the time on ${esc(st.interval)} · ${all}` : `held ${all} (${esc(st.interval)} itself was not tested)`;
  }

  // The lean in plain words where it is not trusted: tested and empty, or never tested.
  function rawLeanNote(fc) {
    const why = st.interval in TESTED_ACCURACY.directionTrust
      ? `in testing its leans on ${esc(st.interval)} carried no information`
      : `it was never tested on ${esc(st.interval)}`;
    return `Raw model lean: ${(fc.probUp * 100).toFixed(1)}% up. Not shown as a chance, because ${why}.`;
  }

  // Where the shrink on this chart comes from, so the self-adjustment is visible.
  function trustNote(t) {
    const base = `Chance shrunk toward 50% by its measured trust on ${esc(st.interval)}: ${t.prior.toFixed(2)} in the release test`;
    if (t.local === null) return `${base}. After ${MIN_GRADED_FOR_TRUST} of your forecasts are graded it starts adjusting (${t.graded} so far).`;
    return `${base}, ${t.trust.toFixed(2)} after ${t.graded} of your forecasts were graded (they alone fit ${t.local.toFixed(2)}).`;
  }

  function ring(prob) {
    const r = 50, c = 2 * Math.PI * r, up = prob >= 0.5;
    if (prob === null) {
      return `<div class="prob-ring"><svg width="116" height="116" viewBox="0 0 116 116"><circle cx="58" cy="58" r="${r}" fill="none" stroke="var(--surface-3)" stroke-width="10"/></svg>
      <div class="c"><div><b class="flat">—</b><small>no reliable direction</small></div></div></div>`;
    }
    return `<div class="prob-ring"><svg width="116" height="116" viewBox="0 0 116 116"><circle cx="58" cy="58" r="${r}" fill="none" stroke="var(--surface-3)" stroke-width="10"/>
      <circle cx="58" cy="58" r="${r}" fill="none" stroke="var(--${up ? 'up' : 'down'})" stroke-width="10" stroke-linecap="round" stroke-dasharray="${(up ? prob : 1 - prob) * c} ${c}"/></svg>
      <div class="c"><div><b class="${up ? 'up' : 'down'}">${Math.round((up ? prob : 1 - prob) * 100)}%</b><small>chance ${up ? 'UP' : 'DOWN'}</small></div></div></div>`;
  }

  // Is a bigger or smaller move than usual coming? Shown as a call only on
  // the charts where it told the two apart in testing (FORECAST_TESTED.move).
  function moveCallHtml(fc) {
    const m = st.moveCall;
    if (!m) return '';
    const h = horizonText(st.interval, fc.horizon);
    if (!m.useful) return `<div class="fine">${esc(coin.symbol)}'s usual move over ${esc(h)}: about ±${m.usualPct}%. Whether a bigger or smaller one is coming was not told apart on ${esc(st.interval)} in testing.</div>`;
    const t = m.tested;
    return `<div class="fine"><b class="${m.bigger ? 'warn' : ''}">${m.bigger ? 'Bigger' : 'Smaller'} move than usual likely</b>: volatility is ${m.ratio}× ${esc(coin.symbol)}'s normal, and its usual move over ${esc(h)} is about ±${m.usualPct}%. In the latest test the move after a "${m.bigger ? 'bigger' : 'smaller'}" call averaged ${m.bigger ? t.big : t.small}× the usual size, against ${m.bigger ? t.small : t.big}× after the opposite call (${FORECAST_TESTED.perChart} forecasts on ${esc(st.interval)}). Size, not direction.</div>`;
  }

  // The direction's measured record on this chart: the latest test where it exists.
  function directionTestedText() {
    const r = TESTED_ACCURACY.recheck?.[st.interval];
    if (r) return `Direction in the latest test (${TESTED_ACCURACY.recheck.measuredOn}): right ${r.hit}% of the time on ${esc(st.interval)}, against ${r.baseline}% for always naming the commoner direction.${ruleSearchText(st.interval)}`;
    if (typeof TESTED_ACCURACY[st.interval] === 'number') return `Direction in the release test: right ${TESTED_ACCURACY[st.interval]}% of the time on ${esc(st.interval)}, against ${TESTED_ACCURACY.baseline[st.interval]}% for always naming the commoner direction.`;
    return `The direction was never tested on ${esc(st.interval)}.`;
  }

  function drawForecastCard(fc) {
    // What is shown is the probability shrunk by its measured trust on this
    // chart; the raw one stays in the ledger, which grades the models.
    const trust = directionTrustFor(st.interval, st.ledger || loadLedger());
    const shown = shownProbUp(fc.probUp, st.interval, trust.trust);
    const reliable = directionReliable(st.interval, trust.trust);
    const dirTxt = !reliable ? '<b class="flat">No reliable direction on this chart</b>'
      : shown >= 0.54 ? '<b class="up">Likely higher</b>' : shown <= 0.46 ? '<b class="down">Likely lower</b>' : '<b class="flat">Sideways / uncertain</b>';
    const e = fc.ensemble;
    const ledger = st.ledger || loadLedger();
    const ls = learningStatus(ledger);
    const spark = accuracySparkline(ledger, 50);
    const ens3 = st.ensemble3;
    const band50 = typeof TESTED_ACCURACY.band50?.[st.interval] === 'number' ? TESTED_ACCURACY.band50[st.interval] : null;
    const band80 = typeof TESTED_ACCURACY.band80?.[st.interval] === 'number' ? TESTED_ACCURACY.band80[st.interval] : null;
    const brier = typeof TESTED_ACCURACY.brier?.[st.interval] === 'number' ? TESTED_ACCURACY.brier[st.interval] : (typeof e.brier === 'number' ? e.brier : null);
    const trendCls = ls.trend === 'improving' ? 'up' : ls.trend === 'declining' ? 'down' : '';
    // The release test found no edge on this timeframe, so this chart cannot be
    // labelled high-confidence however strongly the models lean right now.
    const tfNoEdge = (TESTED_ACCURACY.noEdge || []).includes(st.interval) || !(st.interval in (TESTED_ACCURACY.baseline || {}));
    const conf = !reliable ? 'Low' : fc.confidence === 'High' && tfNoEdge ? 'Moderate' : fc.confidence;
    const confWhy = (!reliable ? `No reliable direction on ${st.interval} in testing. ` : tfNoEdge ? `Capped: the release test found no edge on ${st.interval}. ` : '') + 'The coin\'s own recent check is not used: in testing it did not tell right forecasts from wrong ones.';
    const winHtml = (w) => {
      const r = ls.windows[w];
      if (r.pct === null) return '<span class="muted">—</span>';
      const cls = r.pct >= 55 ? 'up' : r.pct < 45 ? 'down' : '';
      return `<b class="${cls}">${r.pct}%</b> <span class="fine">(${r.hits}/${r.total})</span>`;
    };
    // What the forecast is worth, said as conditions: the range was measured
    // (how often it held), the direction was measured too or was not, and on
    // which chart and data. The range leads: it is the part that held up.
    const measuredRange = Boolean((fc.leanRemoved && FORECAST_TESTED.centred[st.interval]) || typeof TESTED_ACCURACY.band80?.[st.interval] === 'number');
    const lo90 = fc.range.p05 ?? fc.range.p10, hi90 = fc.range.p95 ?? fc.range.p90;
    const at = (v) => Math.max(0, Math.min(100, ((v - lo90) / (hi90 - lo90 || 1)) * 100));
    $('#fcCard', el).innerHTML = `
      <div class="card-h"><h3>${icon('ai', 16)} AI forecast</h3><span class="chip ${conf === 'High' ? 'up' : conf === 'Moderate' ? 'warn' : ''}" title="${esc(confWhy)}">Direction confidence: ${conf.toLowerCase()}</span></div>
      <div class="fc-range">
        <div class="k">Next ${esc(horizonText(st.interval, fc.horizon))}: likely between</div>
        <div class="v"><b>${usd(fc.range.p10)}</b> <span class="muted">and</span> <b>${usd(fc.range.p90)}</b></div>
        <div class="range-bar" role="img" aria-label="Today's price within the forecast range"><i style="left:${at(fc.range.p10).toFixed(1)}%;right:${(100 - at(fc.range.p90)).toFixed(1)}%"></i><i class="mid" style="left:${at(fc.range.p25).toFixed(1)}%;right:${(100 - at(fc.range.p75)).toFixed(1)}%"></i><b style="left:${at(fc.lastPrice).toFixed(1)}%" title="Today's price"></b></div>
        <div class="fine">The 80% range: it ${coverage('band80')}.</div>
      </div>
      <div class="conditions" aria-label="How far to trust this forecast">
        <span class="chip ${measuredRange ? 'up' : 'warn'}">Range: ${measuredRange ? 'tested' : 'not tested on this chart'}</span>
        <span class="chip ${reliable ? 'up' : 'warn'}">Up or down: ${reliable ? 'tested' : 'no better than chance'}</span>
        <span class="chip">${esc(st.interval)} chart · ${st.candles.length.toLocaleString('en-US')} candles${st.tested ? ' · live' : ' · demo data'}</span>
      </div>
      <div class="row fc-h"><span class="fine">Look ahead</span><div class="seg" id="hSeg">${[Math.max(3, Math.round(st.horizon / 2)), DEFAULT_HORIZON[st.interval] || 12, (DEFAULT_HORIZON[st.interval] || 12) * 2].filter((v, i, a) => a.indexOf(v) === i).map((h) => `<button data-v="${h}" class="${h === st.horizon ? 'on' : ''}">${horizonText(st.interval, h)}</button>`).join('')}</div></div>
      ${reliable ? `<div class="prob mt">${ring(shown)}<div>Next <b>${horizonText(st.interval, fc.horizon)}</b>: ${dirTxt}</div></div>` : ''}
      ${more('How big a move, and the other ranges', `${moveCallHtml(fc)}
        ${fc.leanRemoved ? `<p class="fine">Half the time it ends between <b>${usd(fc.range.p25)} – ${usd(fc.range.p75)}</b>: ${coverage('band50')}.</p>` : `<p class="fine">Target ≈ <b>${usd(fc.targetPrice)}</b> (${pct(fc.expectedReturnPct)})</p>`}
        ${fc.range.p05 ? `<p class="fine">Nine times in ten between <b>${usd(fc.range.p05)} – ${usd(fc.range.p95)}</b>: ${coverage('band90')}.</p>` : ''}`)}
      ${more('Why it does not say up or down'.replace('does not say', reliable ? 'says' : 'does not say'), `<p class="fine">${directionTestedText()}</p><p class="fine">${reliable ? trustNote(trust) : rawLeanNote(fc)}</p>`)}
      <details class="more fc-more"><summary>Your forecast record, cross-check models and calibration</summary>
      <div class="learning-box mt">
        <div class="row spread"><b>Your forecast record</b><span class="chip ${trendCls}">${esc(TREND_WORDS[ls.trend] || ls.trend)}</span></div>
        <div class="grid g2" style="margin-top:8px">
          <div class="stat"><span class="k">Last 20</span><span class="v" style="font-size:16px">${winHtml(20)}</span></div>
          <div class="stat"><span class="k">Last 50</span><span class="v" style="font-size:16px">${winHtml(50)}</span></div>
          <div class="stat"><span class="k">Last 100</span><span class="v" style="font-size:16px">${winHtml(100)}</span></div>
          <div class="stat"><span class="k">Recorded</span><span class="v" style="font-size:16px">${ls.resolved}<span class="fine"> resolved</span></span><span class="s fine">${ls.pending} waiting</span></div>
        </div>
        ${spark.length > 1 ? `<div style="margin-top:8px">${sparklineSvg(spark, { width: 220, height: 32, color: 'var(--accent)' })}</div>` : ''}
        <p class="fine" style="margin:6px 0 0">Hit rate over your own resolved forecasts (rolling windows; kept with your account when signed in). Keeping score does not make the forecast better: when the hit rate is under 55%, the confidence shown is pulled toward 50/50. Model v${ls.modelVersion}.</p>
      </div>
      ${ens3?.ok ? `
      <div class="ensemble3 mt">
        <div class="row spread"><b>Three-family ensemble (experimental)</b><span class="chip">cross-check</span></div>
        <dl class="kv" style="margin-top:8px">
          ${ens3.models.map((m) => `<dt>${esc(m.name)}</dt><dd><span class="${m.probUp >= 0.5 ? 'up' : 'down'}">${(m.probUp * 100).toFixed(1)}% up</span> <span class="fine">· weight ${m.weightPct}%</span></dd>`).join('')}
        </dl>
        <p class="fine" style="margin:6px 0 0">Blended → <b class="${ens3.probUp >= 0.5 ? 'up' : 'down'}">${(ens3.probUp * 100).toFixed(1)}% up</b>.${reliable && (ens3.probUp >= 0.5) !== (shown >= 0.5) ? ` <b>It disagrees with the main forecast above</b> (${(shown * 100).toFixed(1)}% up), which is what the page goes by.` : ''} ${ens3.weights.source === 'default' ? `Its three models (momentum, mean-reversion and past patterns) count equally until each has ${MIN_FAMILY_CALLS} graded calls in your record (most so far: ${ens3.weights.graded}).` : `Each model's weight comes from its own record in your forecasts: ${ens3.models.map((m) => { const r = ens3.weights.record[m.key]; return `${m.key === 'reversion' ? 'mean-reversion' : m.key === 'pattern' ? 'patterns' : 'momentum'} ${r.n ? `${Math.round(r.rate * 100)}% right over ${r.n} calls` : 'no graded calls yet'}`; }).join(', ')}.`} Experimental cross-check — not part of the published walk-forward accuracy${reliable ? '' : `, and on ${esc(st.interval)} the release test found no reliable direction, so read it for interest only`}. ${ens3.dampened ? `Its lean is shrunk toward 50% because the blend itself has been right only ${Math.round(ens3.blendAccuracy)}% of the time in your record.` : ''}</p>
      </div>` : ''}
      <dl class="kv mt">
        <dt>Brier score (lower is better)</dt><dd>${brier !== null ? brier.toFixed(3) : '—'}</dd>
        <dt>Calibration slope</dt><dd>${typeof e.calibrationSlope === 'number' ? e.calibrationSlope.toFixed(3) : '—'}</dd>
        <dt>Measured 50% band coverage</dt><dd>${band50 !== null ? band50 + '%' : '—'} <span class="muted">target ~50%</span></dd>
        <dt>Measured 80% band coverage</dt><dd>${band80 !== null ? band80 + '%' : '—'} <span class="muted">target ~80%</span></dd>
        <dt>Measured 90% band coverage</dt><dd>${typeof TESTED_ACCURACY.band90?.[st.interval] === 'number' ? TESTED_ACCURACY.band90[st.interval] + '%' : '—'} <span class="muted">target ~90%</span></dd>
      </dl>
      </details>
      ${more('When it may turn, and what past years say', `${timingCardBlock()}<div id="histLine" class="mt"></div>`)}`;
    bindSeg($('#hSeg', el), (v) => { st.horizon = +v; $('#fcCard', el).innerHTML = `<div class="row"><span class="spinner"></span><b>Re-training for ${horizonText(st.interval, +v)}…</b></div>`; runAi(); });
    paintHistLine();
  }

  // The shaped path: where the move tops out or bottoms, and when it turns.
  function timingSection() {
    const t = st.timing;
    if (!t?.ok) return `<p class="fine mt">${esc(t?.reason || '')}</p>`;
    if (!t.shaped) return `<p class="fine mt">Timing: the matched past charts drifted ${t.endPct >= 0 ? 'up' : 'down'} steadily rather than spiking, so there is no clear turning point to call inside this horizon.</p>`;
    const dur = (bars) => horizonText(st.interval, bars);
    const main = t.rising ? t.peak : t.trough;
    const trust = timingTrust(st.interval);
    return `
      ${trust.level === 'bad' ? `<div class="banner" style="margin:0 0 10px">${icon('info', 16)} ${esc(trust.text)}</div>` : ''}
      <div class="grid g2">
        <div><div id="tmChart"></div>
          <p class="fine">Built from what price actually did after the ${t.matchesUsed} closest past charts, step by step — then tilted so it ends on the ensemble's expected move. Shaded band = the middle half of those past outcomes.</p></div>
        <div class="stack">
          <div class="grid g3">
            <div class="stat"><span class="k">${t.rising ? 'Rises for' : 'Falls for'}</span><span class="v">${esc(dur(main.bar))}</span></div>
            <div class="stat"><span class="k">${t.rising ? 'Peak near' : 'Low near'}</span><span class="v ${t.rising ? 'up' : 'down'}">${money(main.price)}</span><span class="s fine">${pct(main.pct, 1)}</span></div>
            <div class="stat"><span class="k">${t.turn ? 'Turns after' : t.recover ? 'Bounces after' : 'At horizon'}</span><span class="v">${esc(dur(t.turn?.bar ?? t.recover?.bar ?? t.horizonBars))}</span></div>
          </div>
          <dl class="kv">
            <dt>Best window to be in</dt><dd>${t.hold ? `${esc(dur(t.hold.fromBar))} – ${esc(dur(t.hold.toBar))}` : '—'}</dd>
            <dt>Past charts still up at the peak</dt><dd>${main.agreement === null || main.agreement === undefined ? '—' : `${Math.round(main.agreement)}%`}</dd>
            <dt>Where it ends at the horizon</dt><dd class="${t.endPct >= 0 ? 'up' : 'down'}">${pct(t.endPct, 1)}</dd>
          </dl>
          <p class="fine ${trust.level === 'bad' ? 'down' : trust.level === 'good' ? '' : 'warn'}">${esc(trust.text)}</p>
          <p class="fine">Across all timeframes: ${TESTED_TIMING.tests.toLocaleString('en-US')} walk-forward tests on ${TESTED_TIMING.coins} coins, ${TESTED_TIMING.peakHitPct}% hit versus a ${TESTED_TIMING.baselinePct}% random baseline, and the move really did turn inside the horizon ${TESTED_TIMING.turnedInsideHorizonPct}% of the time.</p>
          <p class="fine warn">Timing's measured edge is small and moves between runs. Use it to plan an exit window, never as a reason to skip a stop-loss.</p>
        </div>
      </div>`;
  }

  function drawTimingChart(body) {
    const t = st.timing;
    if (!t?.ok || !t.shaped || !$('#tmChart', body)) return;
    const lc = new LineChart($('#tmChart', body), {
      height: 260, yFormat: (v) => money(v), xFormat: (x) => shortTime(x, st.interval), tooltipX: (x) => dateTime(x),
    });
    st.charts.push(lc);
    const main = t.rising ? t.peak : t.trough;
    lc.set([
      { name: 'Expected path', color: cssVar('--accent'), width: 2.6, data: t.path.map((p) => ({ x: p.t, y: p.price })) },
      { name: t.rising ? 'Expected peak' : 'Expected low', color: cssVar(t.rising ? '--up' : '--down'), width: 0, data: [{ x: main.t, y: main.price }] },
    ], {
      bands: [{ color: cssVar('--accent'), alpha: 0.14, data: t.path.map((p) => ({ x: p.t, lo: p.lo, hi: p.hi })) }],
      divider: main.t, dividerLabel: t.rising ? 'peak' : 'low',
    });
  }

  // "How long does it last, and when does it turn?" — shown right under the odds,
  // because a direction with no timing is only half an answer.
  function timingCardBlock() {
    const t = st.timing;
    if (!t?.ok || !t.shaped) return '';
    const dur = (bars) => horizonText(st.interval, bars);
    const main = t.rising ? t.peak : t.trough;
    const cls = t.rising ? 'up' : 'down';
    const trust = timingTrust(st.interval);
    return `
      <div class="timing-box mt">
        <div class="row spread"><b>${t.priceless ? `When the ${t.rising ? 'high' : 'low'} comes` : t.rising ? 'How long the rise lasts' : 'How long the drop lasts'}</b>
          <span class="chip ${t.priceless ? '' : cls}">${t.priceless ? `${t.rising ? 'high' : 'low'} in` : t.rising ? 'peaks in' : 'bottoms in'} ${esc(dur(main.bar))}</span></div>
        <div class="tl mt">
          <i class="tl-bar"></i>
          <span class="tl-mark ${cls}" style="left:${(main.bar / t.horizonBars) * 100}%" title="${t.rising ? 'peak' : 'low'}"></span>
          ${t.turn ? `<span class="tl-mark warn" style="left:${(t.turn.bar / t.horizonBars) * 100}%" title="turns"></span>` : ''}
          ${t.recover ? `<span class="tl-mark up" style="left:${(t.recover.bar / t.horizonBars) * 100}%" title="bounce"></span>` : ''}
        </div>
        <div class="row spread fine" style="margin-top:3px"><span>now</span><span>${esc(dur(t.horizonBars))}</span></div>
        <p class="fine" style="margin:8px 0 0">
          ${t.priceless
            ? `In similar past charts the ${t.rising ? 'high' : 'low'} of the next ${esc(dur(t.horizonBars))} came about <b>${esc(dur(main.bar))}</b> in. That is when, not which way or how far: the direction is not reliable on this chart.`
            : t.rising
            ? `Expect strength for about <b>${esc(dur(main.bar))}</b>, topping near <b>${money(main.price)}</b> (${pct(main.pct, 1)})${t.turn ? `, then fading back to ${pct(t.turn.pct, 1)} by <b>${esc(dur(t.turn.bar))}</b>` : ', holding rather than reversing inside this horizon'}.`
            : `Expect weakness for about <b>${esc(dur(main.bar))}</b>, bottoming near <b>${money(main.price)}</b> (${pct(main.pct, 1)})${t.recover ? `, with a bounce starting in about <b>${esc(dur(t.recover.bar))}</b>` : ', with no clear bounce inside this horizon'}.`}
          ${!t.priceless && main.agreement !== null && main.agreement !== undefined ? ` ${Math.round(main.agreement)}% of the ${t.matchesUsed} matched past charts were still up at that point.` : ''}
        </p>
        <p class="fine ${trust.level === 'bad' ? 'down' : trust.level === 'weak' ? 'warn' : 'muted'}" style="margin:6px 0 0">${trust.level === 'good' ? `Timing measured ${TESTED_TIMING.byInterval[st.interval].hitPct}% on ${esc(st.interval)} charts against a ${TESTED_TIMING.byInterval[st.interval].baselinePct}% random baseline.` : trust.level === 'bad' ? `⚠ Timing is unreliable on ${esc(st.interval)} charts${bestTimingChart() ? ` — it tested best on ${esc(bestTimingChart().interval)}, and even there the edge is small` : ''}.` : trust.level === 'unknown' ? 'Timing has not been measured on this timeframe.' : `Timing barely clears chance here${TESTED_TIMING.byInterval[st.interval] ? ` (${TESTED_TIMING.byInterval[st.interval].hitPct}% against ${TESTED_TIMING.byInterval[st.interval].baselinePct}%)` : ''}.`}</p>
      </div>`;
  }

  // 95% Wilson range of a hit rate over n tests, as "56–84%".
  const wilson95 = (p, n) => {
    const z = 1.96, d = 1 + (z * z) / n, mid = (p + (z * z) / (2 * n)) / d, half = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / d;
    return `${Math.round((mid - half) * 100)}–${Math.round((mid + half) * 100)}%`;
  };

  // One-line cross-check from the long-range history study, shown next to the forecast.
  async function paintHistLine() {
    const node = $('#histLine', el);
    if (!node) return;
    node.innerHTML = '<span class="fine muted">Checking previous years…</span>';
    let h;
    try { h = await computeHistory(st.histHorizon || 30); } catch (err) {
      node.innerHTML = `<p class="fine muted">History comparison unavailable: ${esc(err?.message || 'the history source did not return enough data')}.</p>`;
      return;
    }
    if (st.disposed) return;
    const target = $('#histLine', el);
    if (!target) return;
    if (!h.ok) { target.innerHTML = `<p class="fine muted">Not enough daily history on ${esc(coin.symbol)} for a multi-year comparison.</p>`; return; }
    const v = h.verdict, s = h.analogs.stats[h.horizon];
    const cls = v.direction === 'UP' ? 'up' : v.direction === 'DOWN' ? 'down' : 'flat';
    target.innerHTML = `
      <div style="padding:10px;border-radius:10px;background:var(--surface-2)">
        <div class="row spread"><b>Previous years say</b><span class="chip ${cls === 'flat' ? '' : cls}">${v.direction === 'UP' ? 'higher' : v.direction === 'DOWN' ? 'lower' : 'mixed'} in ${h.horizon}d</span></div>
        <p class="fine" style="margin:6px 0 0">${h.weak ? `No past chart closely resembles today (best match ${Math.round(h.analogs.matches[0].similarity * 100)}%), so this is background only. ` : ''}${s.upCount} of ${s.total} past look-alikes rose, median ${pct(s.median, 1)}. ${v.accuracy !== null ? `This method has been right ${(v.accuracy * 100).toFixed(0)}% of the time in ${h.validation.tests} past tests on ${esc(coin.symbol)} (95% range ${wilson95(h.validation.accuracy, h.validation.tests)}); across many coins this kind of matching did not beat always naming the commoner direction.` : 'Too few past tests to score this method here.'}</p>
        <button class="btn sm ghost" style="margin-top:8px" id="openHist">See the matching charts →</button>
      </div>`;
    $('#openHist', el)?.addEventListener('click', () => {
      $$('#tabs [data-tab]', el).forEach((b) => b.classList.toggle('on', b.dataset.tab === 'history'));
      st.tab = 'history';
      drawTab();
      $('#tabs', el).scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  }

  // ------------------------------------------------------------ backtest
  async function runBt() {
    const iv = st.interval;
    // Pass the timeframe so the replay uses the same measured stop and target
    // this page prints in the trade plan, instead of a fixed pair of numbers.
    st.backtest = await runBacktest(st.candles.slice(-1000), { interval: iv });
    if (st.disposed || iv !== st.interval) return;
    st.backtestIv = iv;
    remember(coin.symbol, iv, { backtest: st.backtest });
    // no trade markers where the AI does not trade
    if (aiSitsOut(iv)) chart.setMarkers([]);
    else if (st.backtest.ok) chart.setMarkers(st.backtest.trades.flatMap((t) => [{ t: t.entryTime, side: 'buy' }, { t: t.exitTime, side: 'sell' }]).concat(st.backtest.openTrade ? [{ t: st.backtest.openTrade.entryTime, side: 'buy' }] : []));
    if (st.tab === 'backtest') drawTab();
  }

  // ------------------------------------------------------------ tabs
  let tabCleanup = null;
  const destroyCharts = () => { st.charts.forEach((c) => c.destroy()); st.charts = []; };
  function drawTab() {
    if (tabCleanup) { tabCleanup(); tabCleanup = null; }
    destroyCharts();
    const body = $('#tabBody', el);
    const fc = st.fcView || st.forecast;
    const accent = cssVar('--accent'), muted = cssVar('--text-muted');

    if (st.tab === 'forecast') {
      if (!fc) { body.innerHTML = `<div class="row"><span class="spinner"></span> Training models…</div>`; return; }
      if (!fc.ok) { body.innerHTML = `<p class="muted">${esc(fc.reason)}</p>`; return; }
      const e = fc.ensemble;
      const ro = recheckOverall(), rc = TESTED_ACCURACY.recheck;
      const trust = directionTrustFor(st.interval, st.ledger || loadLedger());
      const shown = shownProbUp(fc.probUp, st.interval, trust.trust), reliable = directionReliable(st.interval, trust.trust);
      body.innerHTML = `
        <div class="grid fc-grid">
          <div>
            <h3 style="margin-bottom:6px">Price path forecast · next ${horizonText(st.interval, fc.horizon).replace(/^1 /, '')}</h3>
            <div id="fcChart"></div>
            <p class="fine">Solid line = actual price. Shaded = the ranges that held half and 80% of outcomes in testing.${fc.leanRemoved ? ' The bright line is the AI\'s predicted path; its direction was right only about half the time in tests here, so the range is centred on today\'s price.' : ' The bright line is the AI\'s predicted path.'}</p>
          </div>
          <div class="stack">
            <div class="grid g3">
              <div class="stat"><span class="k">Chance of rise</span>${reliable
                ? `<span class="v ${shown >= 0.5 ? 'up' : 'down'}">${(shown * 100).toFixed(1)}%</span>`
                : `<span class="v flat">—</span><span class="s fine">No reliable direction on this chart. ${rawLeanNote(fc)}</span>`}</div>
              ${fc.leanRemoved
                ? `<div class="stat"><span class="k">Usual move</span><span class="v">${st.moveCall ? `±${st.moveCall.usualPct}%` : '—'}</span><span class="s fine">${st.moveCall?.useful ? `${st.moveCall.bigger ? 'bigger' : 'smaller'} than usual likely` : 'size, either way'}</span></div>
              <div class="stat"><span class="k">Half the time between</span><span class="v" style="font-size:15px">${usd(fc.range.p25)} – ${usd(fc.range.p75)}</span><span class="s fine">centred on today's price</span></div>`
                : `<div class="stat"><span class="k">Expected move</span><span class="v ${fc.expectedReturnPct >= 0 ? 'up' : 'down'}">${pct(fc.expectedReturnPct)}</span></div>
              <div class="stat"><span class="k">Target</span><span class="v">${usd(fc.targetPrice)}</span></div>`}
            </div>
            <dl class="kv">
              <dt>80% range</dt><dd>${usd(fc.range.p10)} – ${usd(fc.range.p90)} <span class="muted">${coverageShort('band80')}</span></dd>
              ${fc.range.p05 ? `<dt>90% range</dt><dd>${usd(fc.range.p05)} – ${usd(fc.range.p95)} <span class="muted">${coverageShort('band90')}</span></dd>` : ''}
              ${st.learned ? `<dt>AI learning <a class="fine" href="#/learn">(how it learns)</a></dt><dd>learned blend ${(st.learned.blendProb * 100).toFixed(1)}% up · <span class="muted">${(() => {
                const earned = Object.values(st.learned.weights || {}).filter(Boolean).length;
                const speaking = Object.entries(st.learned.votes || {}).filter(([k, v]) => v && st.learned.weights?.[k]).length;
                const same = !speaking ? (earned ? `the same as the forecast: the ${earned} indicator${earned > 1 ? 's' : ''} with a vote on ${esc(st.interval)} ${earned > 1 ? 'are' : 'is'} not signalling right now · ` : `the same as the forecast: no indicator has earned a vote on ${esc(st.interval)} yet · `) : '';
                const where = st.learned.cloud ? `in the cloud's live record${st.learned.coins ? ` on ${st.learned.coins} coins` : ''}` : 'in this browser';
                return same + (st.learned.champion === 'blend' ? `the blend makes the call: it beat the forecast ${where}` : `the forecast still makes the call: the blend has not beaten it ${where}`);
              })()}</span></dd>` : ''}
            </dl>
            ${more('How it scored on this coin', `<dl class="kv">
              <dt>Direction accuracy on unseen data</dt><dd>${e.accuracy !== null ? (e.accuracy * 100).toFixed(1) + '%' : '—'} <span class="muted">(${e.samples} tests${e.accuracyRange ? ` · 95% range ${(e.accuracyRange[0] * 100).toFixed(0)}–${(e.accuracyRange[1] * 100).toFixed(0)}%` : ''})</span></dd>
              <dt>Accuracy when models strongly agree</dt><dd>${e.confidentAccuracy !== null ? (e.confidentAccuracy * 100).toFixed(1) + '%' : '—'} <span class="muted">(${Math.round(e.confidentCoverage * 100)}% of the time)</span></dd>
              <dt>Naive baseline (always predict usual direction)</dt><dd>${(e.baseline * 100).toFixed(1)}%</dd>
              <dt>Test period</dt><dd>${(() => { const sameDay = new Date(e.validationFrom).toDateString() === new Date(e.validationTo).toDateString(); return sameDay ? `${dateTime(e.validationFrom)} → ${new Date(e.validationTo).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}` : `${dateTime(e.validationFrom, false)} → ${dateTime(e.validationTo, false)}`; })()}</dd>
              <dt>Candles analysed</dt><dd>${fc.candlesUsed.toLocaleString()} · ${fc.computeMs} ms</dd>
            </dl>`)}
            ${fc.notes.filter((n) => !/recent unseen cases/.test(n)).length ? `<ul class="reasons">${fc.notes.filter((n) => !/recent unseen cases/.test(n)).map((n) => `<li class="s">${esc(n)}</li>`).join('')}</ul>` : ''}
          </div>
        </div>
        <div class="fc-more mt">${more('The models behind the forecast', `<div class="tbl-wrap"><table class="tbl fit models-tbl"><thead><tr><th class="l">Model</th><th>Says up</th><th>Accuracy on unseen data</th><th>Weight</th></tr></thead><tbody>
          ${fc.models.map((m) => `<tr style="cursor:default"><td class="l wrap"><b>${esc(m.name)}</b></td><td class="${m.probUp >= 0.5 ? 'up' : 'down'}">${m.probUp !== null ? (m.probUp * 100).toFixed(1) + '%' : '—'}</td>
            <td>${m.accuracy !== null ? (m.accuracy * 100).toFixed(1) + '%' : '—'}<span class="acc-bar hide-p"><i style="width:${Math.max(0, Math.min(100, ((m.accuracy ?? 0.5) - 0.3) / 0.4 * 100))}%"></i></span></td><td>${m.weightPct}%</td></tr>`).join('')}
        </tbody></table></div>`)}
        ${more('How the models work and how they were tested', `<p class="fine">How it works: each model is trained on this coin's own history, then tested on the most recent period it never saw. Models that predicted better get more weight. Crypto is noisy: a direction rate only counts as an edge when it beats the baseline over enough tests that luck cannot explain it, and nothing is certain.</p>
        <p class="fine">Independent tests of this engine, every forecast made only with data available at the time. The latest${ro ? ` (${ro.tests.toLocaleString('en-US')} forecasts on ${ro.coins} coins, ${esc(ro.measuredOn)})` : ''} called the direction right <b>${ro ? ro.hit : TESTED_ACCURACY.all}%</b> of the time, against <b>${ro ? ro.baseline : TESTED_ACCURACY.allBaseline}%</b> for ignoring it and always naming whichever direction turned out commoner for each coin over its forecasts (with ten forecasts a coin, that bar sits above 50% even by chance). By timeframe: ${['1m', '5m', '15m', '1h', '4h', '1d'].filter((iv) => rc?.[iv]).map((iv) => `${iv} ${rc[iv].hit.toFixed(1)}% vs ${rc[iv].baseline.toFixed(1)}%`).join(' · ')}. The release test before it (${TESTED_ACCURACY.tests.toLocaleString('en-US')} forecasts on ${TESTED_ACCURACY.coins} major coins, ${esc(TESTED_ACCURACY.measuredOn)}) had ${TESTED_ACCURACY.all}% against ${TESTED_ACCURACY.allBaseline}%.${UNMEASURED.includes(st.interval) ? ` <b class="warn">This engine has never been tested on the ${esc(INTERVAL_LABEL[st.interval] || st.interval)} chart, so it has no measured accuracy here. Second charts are for watching price move — use the 5m chart or slower for a forecast you can judge.</b>` : (TESTED_ACCURACY.noEdge || []).includes(st.interval) ? ` <b class="warn">On the ${esc(INTERVAL_LABEL[st.interval] || st.interval)} chart it scored ${rc?.[st.interval] ? `${rc[st.interval].hit}% against a ${rc[st.interval].baseline}% baseline in the latest test` : `${TESTED_ACCURACY[st.interval]}% against a ${TESTED_ACCURACY.baseline[st.interval]}% baseline`} — no edge. Read this forecast as background, not as a reason to trade.</b>` : st.interval === '1w' ? ` <b class="warn">The weekly chart has too few candles to test, so nothing here has a measured accuracy.</b>` : ''}</p>
        <p class="fine">Overall the engine did <b>not</b> beat that baseline in either test, and it is listed as having no edge on ${(TESTED_ACCURACY.noEdge || []).join(', ')}. ${esc(TESTED_ACCURACY.caveat)} Treat the probability below as a description of what the indicators imply, not as a reason to act.</p>`)}
        ${more('How long the move lasts, and when it turns', timingSection())}</div>`;
      const lc = new LineChart($('#fcChart', body), { height: 300, yFormat: (v) => money(v), xFormat: (x) => shortTime(x, st.interval), tooltipX: (x) => dateTime(x) });
      st.charts.push(lc);
      const hist = st.candles.slice(-Math.max(60, fc.horizon * 5));
      const last = hist[hist.length - 1];
      const bandPts = [{ x: last.t, lo: last.c, hi: last.c }, ...fc.path.map((p) => ({ x: p.t, lo: p.p10, hi: p.p90 }))];
      const band50 = [{ x: last.t, lo: last.c, hi: last.c }, ...fc.path.map((p) => ({ x: p.t, lo: p.p25, hi: p.p75 }))];
      lc.set([
        { name: 'Price', color: cssVar('--text'), data: hist.map((c) => ({ x: c.t, y: c.c })), width: 1.8 },
        ...(fc.leanRemoved ? [{ name: 'Middle of the range', color: accent, dash: true, data: [{ x: last.t, y: last.c }, ...fc.path.map((p) => ({ x: p.t, y: p.p50 }))], width: 1.4 }] : []),
        { name: `AI predicted path${typeof TESTED_ACCURACY.recheck?.[st.interval]?.hit === 'number' ? ` (direction right ${TESTED_ACCURACY.recheck[st.interval].hit}% in tests)` : ''}`, color: cssVar('--forecast') || accent, data: [{ x: last.t, y: last.c }, ...(fc.rawPath || fc.path).map((p) => ({ x: p.t, y: p.p50 }))], width: 2.6 },
      ], { bands: [{ color: accent, alpha: 0.1, data: bandPts }, { color: accent, alpha: 0.2, data: band50 }], divider: last.t, dividerLabel: 'now' });
      // the timing chart measures its own box, so it is drawn when that box first opens
      $('#tmChart', body)?.closest('details').addEventListener('toggle', () => drawTimingChart(body), { once: true });
      return;
    }

    if (st.tab === 'patterns') {
      if (!fc) { body.innerHTML = `<div class="row"><span class="spinner"></span> Searching history for similar charts…</div>`; return; }
      const pat = fc.ok ? fc.patterns : null;
      if (!pat?.matches?.length) { body.innerHTML = '<p class="muted">No sufficiently similar past patterns were found on this timeframe. Try another timeframe.</p>'; return; }
      const W = fc.window, top = pat.matches.slice(0, 5);
      const ups = pat.matches.filter((m) => m.futureReturnPct > 0).length;
      body.innerHTML = `
        <div class="row spread" style="margin-bottom:8px">
          <div><h3>Today's chart vs the most similar moments in ${esc(coin.symbol)}'s history</h3>
          <p class="fine">Last ${W} ${st.interval} candles compared with every past window of the same length. Lines are scaled so each window ends at 100.</p></div>
          <div class="chip ${ups / pat.matches.length >= 0.5 ? 'up' : 'down'}">${ups} of ${pat.matches.length} similar charts went up next</div>
        </div>
        <div id="patChart"></div>
        <div class="match-list mt">${pat.matches.map((m, i) => `<div style="border-left:3px solid ${i < 5 ? `var(${SERIES[i]})` : 'var(--border)'}">
          <div><b>${dateTime(m.startTime, st.interval !== '1d' && st.interval !== '1w')}</b></div>
          <div class="muted">${(m.similarity * 100).toFixed(0)}% similar</div>
          <div>Then: <b class="${m.futureReturnPct >= 0 ? 'up' : 'down'}">${pct(m.futureReturnPct)}</b></div>
          <div class="fine">max ${pct(m.maxUpPct, 1)} / ${pct(m.maxDownPct, 1)}</div></div>`).join('')}</div>
        <p class="fine mt">Future moves of past matches are adjusted for today's volatility. Median outcome: <b class="${pat.medianReturn >= 0 ? 'up' : 'down'}">${pct(pat.medianReturn * 100)}</b> over ${horizonText(st.interval, fc.horizon)}.</p>`;
      const lc = new LineChart($('#patChart', body), { height: 320, yFormat: (v) => v.toFixed(1), xFormat: (x) => { const k = Math.round(x) - (W - 1); return k === 0 ? 'now' : k < 0 ? `${k}` : `+${k}`; }, tooltipX: (x) => { const k = Math.round(x) - (W - 1); return k === 0 ? 'Now' : k < 0 ? `${-k} candles before` : `${k} candles after`; } });
      st.charts.push(lc);
      lc.set([
        ...top.map((m, i) => ({ name: `${dateTime(m.startTime, false)} (${(m.similarity * 100).toFixed(0)}%)`, color: cssVar(SERIES[i]), alpha: 0.75, width: 1.5, data: m.series.map((v, k) => ({ x: k, y: v })) })),
        { name: `Now · ${coin.symbol}`, color: cssVar('--text'), width: 3, data: pat.currentSeries.map((v, k) => ({ x: k, y: v })) },
        fc.ok && { name: 'AI forecast', color: accent, dash: true, width: 2.4, data: [{ x: W - 1, y: 100 }, ...fc.path.map((p, k) => ({ x: W + k, y: (p.p50 / fc.lastPrice) * 100 }))] },
      ].filter(Boolean), { divider: W - 1, dividerLabel: 'now' });
      return;
    }

    if (st.tab === 'news') {
      body.innerHTML = `<div id="newsBody">${skeleton(6, 22)}</div>`;
      (async () => {
        if (!backendEnabled()) { $('#newsBody', body).innerHTML = '<p class="muted">News is not configured on this deployment.</p>'; return; }
        const rows = await getNews({ coin: coin.symbol, limit: 30 }).catch(() => []);
        if (st.tab !== 'news' || st.disposed) return;
        st.news = rows;
        $('#newsBody', body).innerHTML = rows.length ? `
          <p class="fine" style="margin-bottom:10px">${rows.length} recent ${rows.length === 1 ? 'story' : 'stories'} tagged <b>${esc(coin.symbol)}</b>, newest first. Headlines are collected automatically and shown unedited — check the source before acting on one.</p>
          <div class="news-list">${rows.map((r) => `
            <article class="news-item">
              ${safeUrl(r.image) ? `<img src="${esc(safeUrl(r.image))}" alt="" width="92" height="64" loading="lazy" style="width:92px;height:64px;object-fit:cover;border-radius:10px;flex:none">` : ''}
              <div style="min-width:0">
                <a class="ttl" href="${esc(safeUrl(r.link, '#/news'))}" target="_blank" rel="noopener noreferrer">${esc(r.title)}</a>
                ${r.summary ? `<p class="fine" style="margin:4px 0 0">${esc(r.summary.slice(0, 180))}${r.summary.length > 180 ? '…' : ''}</p>` : ''}
                <div class="meta"><b>${esc(r.source)}</b><span>${ago(new Date(r.published_at).getTime())}</span>${(r.coins || []).filter((c) => c !== coin.symbol).slice(0, 4).map((c) => `<a href="#/coin/${esc(c)}" class="chip">${esc(c)}</a>`).join('')}</div>
              </div>
            </article>`).join('')}</div>
          <p class="fine mt"><b>Note on the forecast:</b> these headlines are shown for context and are given to the AI assistant when it answers about ${esc(coin.symbol)}. They are <b>not</b> an input to the price model — its published accuracy comes from price data alone, and adding unmeasured news sentiment would make that number a lie.</p>`
          : `<div class="empty">${icon('info', 20)}<p>No recent headlines tagged ${esc(coin.symbol)}. The collector refreshes every 20 minutes.</p><a class="btn sm" href="#/news">All crypto news</a></div>`;
        // A broken thumbnail is hidden here rather than with an inline handler,
        // which the page's Content-Security-Policy blocks outright.
        $$('#newsBody img', body).forEach((img) => img.addEventListener('error', () => img.remove()));
      })();
      return;
    }

    if (st.tab === 'history') {
      drawHistoryTab(body);
      return;
    }

    if (st.tab === 'periods') {
      body.innerHTML = `<div class="row spread" style="margin-bottom:8px"><div><h3>Compare now with previous periods</h3><p class="fine">Performance of the latest period against the period before it and the same dates one and two years ago.</p></div>
        <div class="seg" id="perSeg"><button data-v="7">7 days</button><button data-v="30" class="on">30 days</button><button data-v="90">90 days</button><button data-v="365">1 year</button></div></div>
        <div id="perChart">${skeleton(6)}</div><div id="perStats" class="grid g4 mt"></div>`;
      const drawPeriods = async (days) => {
        let daily;
        try { daily = (await getCandles(coin, '1d', 1100)).candles; } catch { body.querySelector('#perChart').innerHTML = errorBox('Daily history unavailable'); return; }
        if (st.disposed || st.tab !== 'periods') return;
        const n = daily.length;
        const seg = (endIdx) => (endIdx - days < 0 ? null : daily.slice(endIdx - days, endIdx + 1));
        const periods = [
          ['Latest', seg(n - 1), '--text'], ['Previous period', seg(n - 1 - days), '--series-1'],
          ['1 year ago', seg(n - 1 - 365), '--series-2'], ['2 years ago', seg(n - 1 - 730), '--series-7'],
        ].filter(([, s]) => s && s.length === days + 1);
        destroyCharts();
        $('#perChart', body).innerHTML = '';
        const lc = new LineChart($('#perChart', body), { height: 320, yFormat: (v) => `${v >= 0 ? '+' : ''}${v.toFixed(1)}%`, xFormat: (x) => `day ${Math.round(x)}`, tooltipX: (x) => `Day ${Math.round(x)} of ${days}`, zeroLine: 0 });
        st.charts.push(lc);
        lc.set(periods.map(([name, s, c]) => ({ name: `${name} (${dateTime(s[0].t, false)})`, color: cssVar(c), width: name === 'Latest' ? 3 : 1.8, data: s.map((d, k) => ({ x: k, y: (d.c / s[0].c - 1) * 100 })) })));
        $('#perStats', body).innerHTML = periods.map(([name, s]) => {
          const ret = (s[s.length - 1].c / s[0].c - 1) * 100;
          let peak = s[0].c, dd = 0; for (const d of s) { peak = Math.max(peak, d.c); dd = Math.max(dd, (peak - d.c) / peak); }
          return `<div class="stat"><span class="k">${name}</span><span class="v ${ret >= 0 ? 'up' : 'down'}">${pct(ret)}</span><span class="s muted">max drawdown ${pct(-dd * 100, 1)}</span></div>`;
        }).join('');
      };
      bindSeg($('#perSeg', body), (v) => drawPeriods(+v));
      drawPeriods(30);
      return;
    }

    if (st.tab === 'backtest') {
      const bt = st.backtest;
      if (!bt) { body.innerHTML = `<div class="row"><span class="spinner"></span> Backtesting…</div>`; return; }
      if (!bt.ok) { body.innerHTML = `<p class="muted">${esc(bt.reason)}</p>`; return; }
      // A backtest that lost badly to buy-and-hold is the most useful thing on
      // this page, and burying it would be dishonest. Say it in plain words.
      const lag = bt.totalReturnPct - bt.buyHoldPct;
      const verdict = bt.totalReturnPct < 0 && lag < -20
        ? `<div class="banner down" style="margin:0 0 12px"><b>These signals did not work on the ${esc(INTERVAL_LABEL[st.interval] || st.interval)} chart for ${esc(coin.symbol)}.</b> Following them would have lost ${pct(Math.abs(bt.totalReturnPct), 1, false)} while simply holding gained ${pct(bt.buyHoldPct, 1)}. Use a faster chart, or hold — do not trade this timeframe on these signals.</div>`
        : lag < -10
          ? `<div class="banner" style="margin:0 0 12px">On this timeframe the signals <b>underperformed simply holding</b> by ${pct(Math.abs(lag), 1, false)}. Holding was the better plan here.</div>`
          : bt.tradeCount < 10
            ? '<div class="banner" style="margin:0 0 12px">Fewer than 10 trades — too small a sample to conclude anything from. Treat this as an illustration, not evidence.</div>'
            : '';
      body.innerHTML = `
        ${verdict}
        <p class="fine" style="margin-bottom:10px">What would have happened if you had taken every entry this engine flagged on the last ${bt.bars} ${esc(st.interval)} candles — long only, 0.1% fee per side, using the same stop and target shown in the plan above (${geometryFor(st.interval).stopAtr}× ATR stop, ${geometryFor(st.interval).rr}R target) and no break-even move, because moving the stop to break-even was measured to cost money.</p>
        <div class="grid g4">
          <div class="stat"><span class="k">Strategy return</span><span class="v ${bt.totalReturnPct >= 0 ? 'up' : 'down'}">${pct(bt.totalReturnPct)}</span></div>
          <div class="stat"><span class="k">Buy &amp; hold</span><span class="v ${bt.buyHoldPct >= 0 ? 'up' : 'down'}">${pct(bt.buyHoldPct)}</span></div>
          <div class="stat"><span class="k">Win rate</span><span class="v">${bt.winRate ?? '—'}%</span><span class="s muted">${bt.tradeCount} trades</span></div>
          <div class="stat"><span class="k">Max drawdown</span><span class="v ${bt.maxDrawdownPct > 0 ? 'down' : 'flat'}">${pct(-bt.maxDrawdownPct)}</span><span class="s muted">profit factor ${bt.profitFactor ?? '—'}</span></div>
        </div>
        <div id="btChart" class="mt"></div>
        <div class="tbl-wrap mt"><table class="tbl"><thead><tr><th class="l">Entry</th><th>Entry price</th><th>Exit price</th><th>Result</th><th>Exit reason</th></tr></thead><tbody>
          ${bt.trades.slice(-15).reverse().map((t) => `<tr style="cursor:default"><td class="l">${dateTime(t.entryTime)}</td><td>${money(t.entry)}</td><td>${money(t.exit)}</td><td class="${t.returnPct >= 0 ? 'up' : 'down'}">${pct(t.returnPct)}</td><td>${t.reason}</td></tr>`).join('') || '<tr><td colspan="5" class="l muted">No completed trades in this window.</td></tr>'}
        </tbody></table></div>`;
      const lc = new LineChart($('#btChart', body), { height: 260, yFormat: (v) => `${v >= 0 ? '+' : ''}${v.toFixed(0)}%`, xFormat: (x) => shortTime(x, st.interval), tooltipX: (x) => dateTime(x), zeroLine: 0 });
      st.charts.push(lc);
      const base = st.candles.slice(-1000);
      const startIdx = base.findIndex((c) => c.t === bt.from);
      lc.set([
        { name: 'Signal strategy', color: accent, width: 2.2, data: bt.curve.map((p) => ({ x: p.t, y: (p.v - 1) * 100 })) },
        { name: 'Buy & hold', color: muted, width: 1.6, data: base.slice(startIdx).map((c) => ({ x: c.t, y: (c.c / base[startIdx].c - 1) * 100 })) },
      ]);
      return;
    }

    if (st.tab === 'book') {
      body.innerHTML = `<div class="grid g2"><div><h3 style="margin-bottom:8px">Order book</h3><div id="book">${skeleton(10, 14)}</div></div><div><h3 style="margin-bottom:8px">Recent trades</h3><div id="trades">${skeleton(10, 14)}</div></div></div>`;
      const drawBook = async () => {
        const [d, tr] = await Promise.all([getDepth(pair, 15), getTrades(pair, 20)]);
        if (st.tab !== 'book' || st.disposed) return;
        if (d) {
          const maxQ = Math.max(...d.bids.map((b) => b[1] * b[0]), ...d.asks.map((a) => a[1] * a[0]));
          const row = (p, q, side) => `<div class="book-row"><i style="width:${((p * q) / maxQ) * 100}%;background:var(--${side})"></i><span class="${side}">${money(p)}</span><span>${amount(q)}</span></div>`;
          $('#book', body).innerHTML = `<div class="book"><div><div class="row spread fine"><span>Bid (buy)</span><span>Amount</span></div>${d.bids.map(([p, q]) => row(p, q, 'up')).join('')}</div>
            <div><div class="row spread fine"><span>Ask (sell)</span><span>Amount</span></div>${d.asks.map(([p, q]) => row(p, q, 'down')).join('')}</div></div>
            <p class="fine mt">Spread: ${pct(((d.asks[0][0] - d.bids[0][0]) / d.bids[0][0]) * 100, 4, false)}</p>`;
        }
        if (tr) $('#trades', body).innerHTML = `<div class="book-row fine"><span>Price</span><span>Amount</span><span>Time</span></div>${tr.map((t) => `<div class="book-row"><span class="${t.buyerMaker ? 'down' : 'up'}">${money(t.price)}</span><span>${amount(t.qty)}</span><span class="muted">${new Date(t.time).toLocaleTimeString('en-US', { hour12: false })}</span></div>`).join('')}`;
      };
      drawBook();
      const iv = setInterval(drawBook, 3000);
      tabCleanup = () => clearInterval(iv);
      return;
    }

    if (st.tab === 'exchanges') {
      body.innerHTML = `<div id="exBody">${skeleton(8, 22)}</div>`;
      const drawEx = async () => {
        const r = await compareExchanges(coin.symbol);
        if (st.tab !== 'exchanges' || st.disposed) return;
        const rows = r.rows.filter((x) => x.ok).sort((a, b) => (b.vol || 0) - (a.vol || 0));
        $('#exBody', body).innerHTML = rows.length ? `
          ${r.gapPct !== null ? `<p style="margin-bottom:10px">Cheapest to buy: <b>${esc(r.bestBuy.exchange)}</b> at ${usd(r.bestBuy.ask)} · Best to sell: <b>${esc(r.bestSell.exchange)}</b> at ${usd(r.bestSell.bid)} · Gap <b class="${r.gapPct > 0 ? 'up' : 'flat'}">${pct(r.gapPct, 3)}</b> <span class="fine">(before fees & transfer time)</span></p>` : ''}
          <div class="tbl-wrap"><table class="tbl"><thead><tr><th class="l">Exchange</th><th class="l">Pair</th><th>Price</th><th>vs median</th><th>Spread</th><th>24h</th><th>Volume 24h</th></tr></thead><tbody>
          ${rows.map((q) => `<tr style="cursor:default"><td class="l"><b>${esc(q.exchange)}</b></td><td class="l muted">${esc(q.pair)}</td><td>${usd(q.price)}</td><td class="${q.deviationPct >= 0 ? 'up' : 'down'}">${pct(q.deviationPct, 3)}</td><td>${pct(q.spreadPct, 3, false)}</td><td>${changeHtml(q.change24h)}</td><td>${compact(q.vol)}</td></tr>`).join('')}
          </tbody></table></div>
          <p class="fine mt">${r.rows.filter((x) => !x.ok).map((x) => x.exchange).join(', ') || 'All exchanges responded'}${r.rows.some((x) => !x.ok) ? ': not listed or unavailable.' : '.'} <a class="acc" href="#/exchanges/${esc(coin.symbol)}">Open full comparison →</a></p>` : errorBox('No exchange returned a price for this coin.');
      };
      drawEx();
      const iv = setInterval(drawEx, 10000);
      tabCleanup = () => clearInterval(iv);
      return;
    }

    if (st.tab === 'about') {
      // said in words as well as shown, so a slow reference lookup is not an empty tab
      body.innerHTML = `<p class="fine muted" role="status">Loading reference data for ${esc(coin.name)}…</p>${skeleton(4)}`;
      getCoinProfile(coin).then((p) => {
        if (st.tab !== 'about' || st.disposed) return;
        // A lookup that failed and a coin that genuinely has no supply cap used
        // to render identically, so a throttled request told the reader that
        // Bitcoin — capped at 21 million — has an infinite supply.
        const loaded = !!p && !p.unavailable;
        const unknown = loaded ? '—' : '<span class="muted">not loaded</span>';
        const note = p?.unavailable
          ? '<p class="fine warn">Reference data did not load — the provider limits free requests. The figures below are unknown, not absent. Try again in a minute.</p>'
          : p === null
            ? '<p class="fine muted">No reference profile is published for this coin, so the figures below are unknown rather than absent.</p>'
            : '';
        body.innerHTML = `<div class="grid g2">
          <div><h3 style="margin-bottom:8px">About ${esc(coin.name)}</h3>${note}<p class="muted" style="line-height:1.6">${esc(p?.description || (loaded ? 'No description available.' : ''))}</p>
            <div class="row mt">${(p?.categories || []).map((c) => `<span class="chip">${esc(c)}</span>`).join('')}</div>
            <div class="row mt">${safeUrl(p?.homepage) ? `<a class="btn sm" target="_blank" rel="noopener noreferrer" href="${esc(safeUrl(p.homepage))}">Website ↗</a>` : ''}${safeUrl(p?.explorer) ? `<a class="btn sm" target="_blank" rel="noopener noreferrer" href="${esc(safeUrl(p.explorer))}">Explorer ↗</a>` : ''}</div></div>
          <dl class="kv">
            <dt>Circulating supply</dt><dd>${compact(coin.circulatingSupply, '')} ${esc(coin.symbol)}</dd>
            <dt>Total supply</dt><dd>${p?.totalSupply ? compact(p.totalSupply, '') : unknown}</dd>
            <dt>Max supply</dt><dd>${p?.maxSupply ? compact(p.maxSupply, '') : loaded ? 'No cap' : unknown}</dd>
            <dt>Fully diluted value</dt><dd>${p?.fdv ? compact(p.fdv) : unknown}</dd>
            <dt>All-time high</dt><dd>${usd(coin.ath)}${p?.athDate ? ` <span class="muted">${dateTime(p.athDate, false)}</span>` : ''}</dd>
            <dt>30-day change</dt><dd>${Number.isFinite(+p?.change30d) ? changeHtml(p.change30d) : unknown}</dd>
            <dt>1-year change</dt><dd>${Number.isFinite(+p?.change1y) ? changeHtml(p.change1y) : unknown}</dd>
            <dt>Launched</dt><dd>${p?.genesisDate || unknown}</dd>
          </dl></div>`;
      });
    }
  }

  // ------------------------------------------------------------ history & cycles
  // "When this coin's chart looked like it does today, what happened next?"
  // Runs on daily candles so it can reach back through previous bull and bear cycles.
  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

  async function getDaily() {
    if (st.daily) return st.daily;
    const r = await getCandles(coin, '1d', 2000);
    st.daily = r.candles;
    return st.daily;
  }

  async function computeHistory(horizon) {
    const key = `h${horizon}`;
    if (st.histCache?.[key]) return st.histCache[key];
    const daily = await getDaily();
    const h = await runHistory(daily, { window: 45, horizons: [7, 30, 90], horizon });
    st.histCache = { ...(st.histCache || {}), [key]: h };
    remember(coin.symbol, st.interval, { history: h });
    return h;
  }

  async function drawHistoryTab(body, horizon = st.histHorizon || 30) {
    st.histHorizon = horizon;
    destroyCharts();
    body.innerHTML = `<div class="row"><span class="spinner"></span> Searching ${esc(coin.symbol)}'s full daily history for moments that looked like today…</div>`;
    let h;
    try { h = await computeHistory(horizon); } catch (e) { body.innerHTML = errorBox(e.message); return; }
    if (st.disposed || st.tab !== 'history') return;

    const hzSeg = `<div class="seg" id="hzSeg">${[7, 30, 90].map((d) => `<button data-v="${d}" class="${d === horizon ? 'on' : ''}">${d} days ahead</button>`).join('')}</div>`;

    if (!h.ok) {
      body.innerHTML = `<div class="row spread" style="margin-bottom:10px"><h3>History &amp; cycles</h3>${hzSeg}</div>
        <p class="muted">${esc(h.reason || 'Not enough daily history for this coin yet.')}</p>
        ${h.season ? seasonBlock(h.season) : ''}`;
      bindSeg($('#hzSeg', body), (v) => drawHistoryTab(body, +v));
      return;
    }

    const v = h.verdict, s = h.analogs.stats[horizon], a = h.analogs;
    const dirClass = v.direction === 'UP' ? 'up' : v.direction === 'DOWN' ? 'down' : 'flat';
    const dirWord = v.direction === 'UP' ? 'Historically → UP' : v.direction === 'DOWN' ? 'Historically → DOWN' : 'Historically → MIXED';
    const reliable = v.accuracy !== null;
    const yrs = (h.years || []).filter((y) => y.points.length > 20);

    body.innerHTML = `
      <div class="row spread" style="margin-bottom:10px">
        <div><h3>What happened the last times ${esc(coin.symbol)} looked like this</h3>
        <p class="fine">Today's last <b>${h.window} days</b> compared against every 45-day window in ${esc(coin.symbol)}'s daily history (${dateTime(h.firstDate, false)} → today, ${h.days.toLocaleString()} days). Shape is compared, not price level, so a $300 chart and a $30,000 chart can match.</p></div>
        ${hzSeg}
      </div>

      ${h.weak ? `<div class="banner" style="margin:0 0 10px">${icon('info', 16)} Nothing in ${esc(coin.symbol)}'s history closely resembles today's chart — the best match below is only ${Math.round(h.analogs.matches[0].similarity * 100)}% similar. Read this section as background, not as a signal.</div>` : ''}
      <div class="hist-verdict">
        <div><div class="dir ${dirClass}">${dirWord}</div><div class="fine">${Math.round(v.probUp * 100)}% of similar cases rose over the next ${horizon} days</div></div>
        <div style="flex:1;min-width:200px">
          <div class="meter"><i style="width:${Math.round(v.probUp * 100)}%;background:var(--${v.probUp >= 0.5 ? 'up' : 'down'})"></i></div>
          <div class="row spread fine" style="margin-top:4px"><span>${s.upCount} up</span><span>${s.total - s.upCount} down</span></div>
        </div>
        <div class="grid g3" style="flex:2;min-width:260px">
          <div class="stat"><span class="k">Median move after</span><span class="v ${s.median >= 0 ? 'up' : 'down'}">${pct(s.median)}</span></div>
          <div class="stat"><span class="k">Best / worst case</span><span class="v" style="font-size:16px"><span class="${s.best >= 0 ? 'up' : 'down'}">${pct(s.best, 1)}</span> / <span class="${s.worst >= 0 ? 'up' : 'down'}">${pct(s.worst, 1)}</span></span></div>
          <div class="stat"><span class="k">Method accuracy here</span><span class="v ${reliable && v.accuracy >= 0.55 ? 'up' : reliable && v.accuracy < 0.5 ? 'down' : ''}">${reliable ? `${(v.accuracy * 100).toFixed(0)}%` : '—'}</span><span class="s fine">${h.validation?.tests || 0} past tests</span></div>
        </div>
      </div>

      <p class="mt">${esc(v.text)}</p>

      <h3 class="mt" style="margin-bottom:6px">Then vs now — and what came next</h3>
      <div id="analogChart"></div>
      <p class="fine">Every line is rebased to 100 at the moment the chart matched today's. Left of the divider is the matched shape; right of it is what actually happened afterwards. The thick line is today.</p>

      <div class="analog-list mt">
        ${a.matches.map((m, i) => `
          <div class="analog-row" style="border-left:3px solid ${i < 5 ? `var(${SERIES[i]})` : 'var(--border)'}">
            <div><div class="date">${dateTime(m.endTime, false)}</div><div class="fine">${dateTime(m.startTime, false)} → then</div></div>
            <div>
              <div class="simbar"><i style="width:${Math.round(m.similarity * 100)}%"></i></div>
              <div class="fine" style="margin-top:3px">${(m.similarity * 100).toFixed(0)}% similar shape · peaked ${pct(m.maxUpPct, 1)} / dipped ${pct(m.maxDownPct, 1)} within 90 days</div>
            </div>
            <div style="text-align:right">
              ${h.horizons.map((hz) => `<div class="fine">${hz}d: <b class="${m.outcomes[hz] >= 0 ? 'up' : 'down'}">${pct(m.outcomes[hz], 1)}</b></div>`).join('')}
            </div>
          </div>`).join('')}
      </div>

      ${yrs.length ? `
        <h3 class="mt" style="margin-bottom:6px">Year by year — is this year following an old script?</h3>
        <div id="yearChart"></div>
        <div class="row mt">${yrs.map((y) => `<span class="chip ${y.totalPct >= 0 ? 'up' : 'down'}">${y.year}: ${pct(y.totalPct, 0)}${y.year === new Date().getUTCFullYear() ? ' so far' : y.complete ? '' : ' (part year only)'}</span>`).join('')}</div>
        <p class="fine">Each line starts at 0% on 1 January. A year that crashed and then recovered shows exactly that shape — which is the point: it tells you what recovery from a drawdown has actually looked like for this coin.</p>` : ''}

      ${seasonBlock(h.season)}

      <div class="card mt" style="background:var(--surface-2)">
        <h3>How much to trust this</h3>
        <p class="fine">The same routine was replayed through ${esc(coin.symbol)}'s past: at ${h.validation?.tests || 0} earlier dates it found analogs using only the data available then, predicted the ${horizon}-day direction, and was scored against what really happened. It was right <b>${reliable ? `${(v.accuracy * 100).toFixed(0)}%` : '—'}</b> of the time${reliable && v.accuracy < 0.55 ? ' — barely better than a coin flip, so treat this as context, not a signal' : ''}. History rhymes; it does not repeat. Combine this with the live signal and the AI forecast rather than trading it alone.</p>
      </div>`;

    bindSeg($('#hzSeg', body), (val) => drawHistoryTab(body, +val));

    // analog overlay
    const W = h.window, maxH = Math.max(...h.horizons);
    const lc = new LineChart($('#analogChart', body), {
      height: 340, yFormat: (val) => val.toFixed(0),
      xFormat: (x) => { const k = Math.round(x) - (W - 1); return k === 0 ? 'match' : `${k > 0 ? '+' : ''}${k}d`; },
      tooltipX: (x) => { const k = Math.round(x) - (W - 1); return k === 0 ? 'The day the charts matched' : k < 0 ? `${-k} days before` : `${k} days after`; },
    });
    st.charts.push(lc);
    lc.set([
      ...a.matches.slice(0, 5).map((m, i) => ({
        name: `${dateTime(m.endTime, false)} (${(m.similarity * 100).toFixed(0)}%)`,
        color: cssVar(SERIES[i]), alpha: 0.8, width: 1.6,
        data: m.series.map((val, k) => ({ x: k, y: val })),
      })),
      { name: `Today · ${coin.symbol}`, color: cssVar('--text'), width: 3.2, data: a.current.map((val, k) => ({ x: k, y: val })) },
      { name: 'Average of matches', color: cssVar('--accent'), dash: true, width: 2.4, data: averagePath(a.matches, W + maxH) },
    ], { divider: W - 1, dividerLabel: 'today' });

    if (yrs.length) {
      const yc = new LineChart($('#yearChart', body), {
        height: 300, yFormat: (val) => `${val >= 0 ? '+' : ''}${val.toFixed(0)}%`,
        xFormat: (x) => MONTHS[Math.min(11, Math.max(0, Math.floor(x / 30.4)))],
        tooltipX: (x) => `Day ${Math.round(x)} · ${MONTHS[Math.min(11, Math.floor(x / 30.4))]}`,
        zeroLine: 0,
      });
      st.charts.push(yc);
      const thisYear = new Date().getUTCFullYear();
      yc.set(yrs.map((y, i) => ({
        name: `${y.year}${y.year === thisYear ? ' (now)' : ''}`,
        color: y.year === thisYear ? cssVar('--text') : cssVar(SERIES[i % SERIES.length]),
        width: y.year === thisYear ? 3 : 1.6,
        alpha: y.year === thisYear ? 1 : 0.8,
        data: y.points,
      })));
    }
  }

  function seasonBlock(season) {
    if (!season?.summary?.some((m) => m.count)) {
      return `<div class="card empty mt"><h3>Seasonality unavailable</h3><p>There are not enough complete calendar months in the available history to calculate a seasonal reading for ${esc(coin.symbol)}.</p></div>`;
    }
    const cur = season.currentMonth;
    return `
      <h3 class="mt" style="margin-bottom:6px">Seasonality — how ${esc(coin.symbol)} usually does each month</h3>
      <div class="season-grid">
        ${season.summary.map((m) => m.count ? `
          <div class="${m.month === cur ? 'now' : ''}" title="${m.count} years · ${m.winRate.toFixed(0)}% positive">
            <div class="m">${MONTHS[m.month]}</div>
            <div class="r ${m.avg >= 0 ? 'up' : 'down'}">${m.avg >= 0 ? '+' : ''}${m.avg.toFixed(0)}%</div>
            <div class="fine">${m.winRate.toFixed(0)}%↑</div>
          </div>` : `<div><div class="m">${MONTHS[m.month]}</div><div class="r muted">—</div></div>`).join('')}
      </div>
      <p class="fine mt">Average return per calendar month across every full month in this coin's history, with the share of years that finished positive. Highlighted box is the current month. Small samples — a handful of years is not a law of nature.</p>`;
  }

  function averagePath(matches, len) {
    const out = [];
    for (let k = 0; k < len; k++) {
      let sum = 0, n = 0;
      for (const m of matches) if (Number.isFinite(m.series[k])) { sum += m.series[k]; n++; }
      if (n) out.push({ x: k, y: sum / n });
    }
    return out;
  }

  bindTabs($('#tabs', el), (t) => { st.tab = t; drawTab(); });
  bindSeg($('#ivSeg', el), (iv) => {
    st.interval = iv; st.horizon = DEFAULT_HORIZON[iv] || 12;
    settings.set({ interval: iv });
    loadInterval().then(drawTab);
  });

  await loadInterval();
  drawTab();

  return () => {
    st.disposed = true;
    if (liveUnsub) liveUnsub();
    if (tabCleanup) tabCleanup();
    clearInterval(signalTimer);
    destroyCharts();
    chart.destroy();
    window.removeEventListener('cv:theme', onTheme);
  };
}

function shortTime(t, interval) {
  const d = new Date(t);
  if (['1d', '1w', '4h'].includes(interval)) return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  return d.toLocaleString('en-US', { hour: '2-digit', minute: '2-digit', hour12: false });
}

// A coin the list does not hold: say why, and offer the nearest names instead of a dead end.
async function notFound(sym, retry) {
  if (dataStatus.demo) return errorBox(`Live market data cannot be reached right now, so "${sym}" cannot be looked up. The app switches back to live data on its own.`, retry);
  const list = await markets().catch(() => []);
  const q = sym.toLowerCase();
  const near = list.filter((c) => c.symbol.toLowerCase().startsWith(q.slice(0, 2)) || (c.name || '').toLowerCase().includes(q)).slice(0, 6);
  return `<div class="card empty"><h1 style="font-size:1.3rem">No coin called "${esc(sym)}"</h1>
    <p>It is not among the ${list.length || 250} largest coins the app follows, or the ticker is mistyped. Search by name or ticker at the top of the page.</p>
    ${near.length ? `<p class="fine">Closest matches:</p><p class="row" style="gap:8px;flex-wrap:wrap;justify-content:center">${near.map((c) => `<a class="btn sm" href="#/coin/${encodeURIComponent(c.symbol)}">${esc(c.symbol)} · ${esc(c.name)}</a>`).join('')}</p>` : ''}
    <a class="btn primary" href="#/">Browse all coins</a></div>`;
}
