import { markets, cachedMarkets, getGlobal, getFearGreed, getTrending, isStable } from '../api/market.js';
import { $, $$, icon, coinLogo, skeleton, errorBox, bindSeg, wireSortHeaders } from '../ui.js';
import { esc, compact, pct, changeHtml, money, dateTime } from '../format.js';
import { sparkline, gauge, treemap, changeColor } from '../charts/small.js';
import { watchlist } from '../store.js';
import { VIEWS, MOVER_VOLUME, viewRows, filterRows, sortRows, marketBreadth } from '../lib/marketview.js';

export const title = 'Markets';
const MAX_COMPARE = 6;
const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

export async function render(el) {
  const phone = matchMedia('(max-width: 520px)').matches;
  el.innerHTML = `
    <header class="hero">
      <h1>Crypto prices today</h1>
      <p class="when">Live from 10 exchanges, ${esc(new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }))}</p>
      <p class="lede" id="mkSummary">Live prices, market caps and 7-day trends for the top 250 coins.</p>
      <div class="row hero-go"><a class="btn primary" href="#/coin/BTC">Open the Bitcoin chart</a><a class="btn" href="#/trader">Practise with demo money</a></div>
      <details class="key-hint"><summary>What the wheel shows</summary><p>Each pocket is one of the largest coins, green if it rose in the last 24 hours and red if it fell, brighter for a bigger move. The ball settles in the day's biggest riser. Behind it are Bitcoin's last 72 hours as candles. Point at a pocket to name its coin, click to open it, drag to turn the view.</p></details>
    </header>
    <section class="figures" id="globalStrip" aria-label="The whole market">${Array.from({ length: 5 }, () => `<div class="stat">${skeleton(2, 14)}</div>`).join('')}</section>
    <section class="movers" aria-label="What is moving">
      <div class="card"><div class="card-h"><h2 id="trendTitle">Trending</h2></div><div class="hl-list" id="trending">${skeleton(5)}</div></div>
      <div class="card"><div class="card-h"><h2>Rose most <span class="fine">24h</span></h2></div><div class="hl-list" id="gainers">${skeleton(5)}</div></div>
      <div class="card"><div class="card-h"><h2>Fell most <span class="fine">24h</span></h2></div><div class="hl-list" id="losers">${skeleton(5)}</div></div>
      <div class="card"><div class="card-h"><h2>Fear &amp; Greed</h2><span class="fine" id="fngDate"></span></div><div id="fng">${skeleton(3)}</div></div>
    </section>
    <section class="card" aria-label="Coins">
      <div class="card-h market-tools">
        <div class="seg" id="scope" role="group" aria-label="Which coins">${VIEWS.map((v, i) => `<button data-v="${v.id}" aria-pressed="${!i}" class="${i ? '' : 'on'}">${v.id === 'watch' ? icon('star', 13) + ' ' : ''}${v.label}</button>`).join('')}</div>
        <div class="row">
          <label class="sr-only" for="filter">Filter coins by name</label>
          <input class="inp" id="filter" type="search" placeholder="Filter by name" autocomplete="off">
          <button class="btn sm" id="pick" type="button" aria-pressed="false">${icon('compare', 14)} Compare</button>
          <div class="seg" id="mode" role="group" aria-label="Show as"><button data-v="table" aria-pressed="true" class="on">Table</button><button data-v="heatmap" aria-pressed="false">Heatmap</button></div>
        </div>
      </div>
      <div id="tableArea">${skeleton(10, 26)}</div>
    </section>
    <div class="pick-bar" id="pickBar" hidden></div>`;

  window.dispatchEvent(new Event('cv:hero')); // the 3D wheel stands beside this headline

  const first = phone ? 25 : 50;
  const state = { scope: 'all', mode: 'table', sort: 'rank', dir: 1, sorted: false, filter: '', limit: first, rows: cachedMarkets() || [], picking: false, picked: [] };
  let disposed = false;

  const shownRows = () => {
    const rows = filterRows(viewRows(state.rows, state.scope, { watch: watchlist.all(), stable: isStable }), state.filter);
    // Rising, Falling and Most traded come in their own order until a column is chosen
    return state.sorted || state.scope === 'all' || state.scope === 'watch' ? sortRows(rows, state.sort, state.dir) : rows;
  };
  const EMPTY = {
    watch: 'No coins on your watchlist yet. Press the star beside a coin to keep it here.',
    up: 'No coin with real trading volume rose in the last 24 hours.',
    down: 'No coin with real trading volume fell in the last 24 hours.',
  };

  // Rows that change place slide to it, so the eye can follow a coin through a re-sort.
  const slide = (before) => {
    if (calm() || !before.size) return;
    for (const tr of $$('#mkt tr[data-sym]', el)) {
      const from = before.get(tr.dataset.sym);
      if (from === undefined) continue;
      const by = from - tr.offsetTop;
      if (by && Math.abs(by) < 900) tr.animate([{ transform: `translateY(${by}px)` }, { transform: 'none' }], { duration: 420, easing: 'cubic-bezier(.16,1,.3,1)' });
    }
  };

  const drawTable = () => {
    const area = $('#tableArea', el);
    const rows = shownRows();
    if (!rows.length) { area.innerHTML = `<div class="empty"><p>${state.filter ? `No coin here matches “${esc(state.filter)}”.` : EMPTY[state.scope] || 'No coins to show.'}</p></div>`; return; }
    if (state.mode === 'heatmap') {
      area.innerHTML = '<div class="treemap" id="tm"></div><p class="fine mt">Tile size is market cap, colour is the 24-hour change. Press a tile to open the coin.</p>';
      const top = rows.filter((r) => !isStable(r.symbol)).slice(0, 60);
      treemap($('#tm', area), top.map((r) => ({ value: Math.sqrt(r.marketCap || 1), label: r.symbol, sub: pct(r.change24h), color: changeColor(r.change24h), symbol: r.symbol })), { onClick: (r) => { location.hash = `#/coin/${r.symbol}`; } });
      return;
    }
    const before = new Map($$('#mkt tr[data-sym]', el).map((tr) => [tr.dataset.sym, tr.offsetTop]));
    const active = state.sorted || state.scope === 'all' || state.scope === 'watch';
    // rank and name read top-down when dir is 1; every other column reads largest first
    const order = (k) => (!active || state.sort !== k ? 'none' : (state.dir === 1) === (k === 'rank' || k === 'name') ? 'ascending' : 'descending');
    const th = (k, label, cls = '') => `<th data-sort="${k}" class="${cls}" aria-sort="${order(k)}">${label}${active && state.sort === k ? (state.dir === 1 ? '\u00a0↓' : '\u00a0↑') : ''}</th>`;
    const lead = (r) => (state.picking
      ? `<label class="pick-box"><input type="checkbox" data-pick="${esc(r.symbol)}" ${state.picked.includes(r.symbol) ? 'checked' : ''} aria-label="Compare ${esc(r.name)}"><span aria-hidden="true"></span></label>`
      : `<button class="star ${watchlist.has(r.symbol) ? 'on' : ''}" data-star="${esc(r.symbol)}" aria-pressed="${watchlist.has(r.symbol)}" aria-label="Watch ${esc(r.name)}">${icon('star', 15)}</button>`);
    area.innerHTML = `<div class="tbl-wrap"><table class="tbl" id="mkt">
      <thead><tr><th class="l" style="width:28px"><span class="sr-only">${state.picking ? 'Compare' : 'Watchlist'}</span></th>${th('rank', '#', 'l hide-p')}${th('name', 'Coin', 'l')}<th class="show-s"><span class="sr-only">Last 7 days</span></th>${th('price', 'Price')}${th('change1h', '1h', 'hide-m hide-l')}${th('change24h', '24h')}${th('change7d', '7d', 'hide-m')}${th('marketCap', 'Market cap', 'hide-p')}${th('volume24h', 'Volume 24h', 'hide-m hide-t')}<th class="hide-m hide-t">Last 7 days</th></tr></thead>
      <tbody>${rows.slice(0, state.limit).map((r) => `
        <tr data-sym="${esc(r.symbol)}" data-pair="${r.binance || ''}">
          <td class="l">${lead(r)}</td>
          <td class="l muted hide-p">${r.rank ?? ''}</td>
          <td class="l"><div class="coin-cell">${coinLogo(r, 28)}<a href="#/coin/${encodeURIComponent(r.symbol)}"><b>${esc(r.name)}</b></a><small>${esc(r.symbol)}</small></div></td>
          <td class="show-s">${sparkline(r.sparkline, { w: 62, h: 26 })}</td>
          <td class="p">${money(r.price)}</td>
          <td class="hide-m hide-l">${changeHtml(r.change1h)}</td>
          <td class="c24">${changeHtml(r.change24h)}</td>
          <td class="hide-m">${changeHtml(r.change7d)}</td>
          <td class="hide-p">${compact(r.marketCap)}</td>
          <td class="hide-m hide-t">${r.volume24h > 0 ? compact(r.volume24h) : '<span class="muted" title="No reported trading volume">—</span>'}</td>
          <td class="hide-m hide-t">${sparkline(r.sparkline, { w: 128, h: 38 })}</td>
        </tr>`).join('')}</tbody></table></div>
      ${rows.length > state.limit ? `<div class="row" style="justify-content:center;margin-top:12px"><button class="btn" id="more">Show ${Math.min(100, rows.length - state.limit)} more of ${rows.length}</button></div>` : ''}`;
    wireSortHeaders(area, (k) => { state.dir = active && state.sort === k ? -state.dir : 1; state.sort = k; state.sorted = true; drawTable(); });
    slide(before);
    $('#mkt tbody', area).addEventListener('click', (e) => {
      const star = e.target.closest('[data-star]');
      if (star) { const on = watchlist.toggle(star.dataset.star); star.classList.toggle('on', on); star.setAttribute('aria-pressed', String(on)); if (state.scope === 'watch') drawTable(); return; }
      const tr = e.target.closest('tr[data-sym]');
      if (!tr) return;
      if (state.picking) {
        const box = $('[data-pick]', tr);
        if (e.target !== box) { e.preventDefault(); box.checked = !box.checked; }
        pick(box);
        return;
      }
      if (!e.target.closest('a')) location.hash = `#/coin/${tr.dataset.sym}`;
    });
    $('#more', area)?.addEventListener('click', () => { state.limit += 100; drawTable(); });
  };

  // ---- choosing coins to compare: tick up to six, then open them on one chart
  const drawPicked = () => {
    const bar = $('#pickBar', el);
    bar.hidden = !state.picking;
    if (!state.picking) return;
    const n = state.picked.length;
    bar.innerHTML = `<span aria-live="polite">${n ? `<b>${state.picked.map(esc).join(', ')}</b>` : 'Tick two to six coins to put them on one chart.'}</span>
      <span class="row"><button class="btn sm ghost" type="button" id="pickNo">Cancel</button><a class="btn sm primary${n < 2 ? ' off' : ''}" ${n < 2 ? 'aria-disabled="true"' : `href="#/compare/${state.picked.map(encodeURIComponent).join(',')}"`} id="pickGo">Compare ${n > 1 ? n : ''} coins</a></span>`;
    $('#pickNo', bar).addEventListener('click', () => setPicking(false));
  };
  const pick = (box) => {
    const sym = box.dataset.pick;
    if (box.checked && state.picked.length >= MAX_COMPARE) { box.checked = false; return; }
    state.picked = box.checked ? [...state.picked, sym] : state.picked.filter((s) => s !== sym);
    drawPicked();
  };
  const setPicking = (on) => {
    state.picking = on; state.picked = [];
    if (on && state.mode === 'heatmap') $('#mode [data-v="table"]', el).click();
    const b = $('#pick', el); b.setAttribute('aria-pressed', String(on)); b.classList.toggle('on', on);
    drawPicked(); drawTable();
  };
  $('#pick', el).addEventListener('click', () => setPicking(!state.picking));

  const press = (root) => $$('button[data-v]', root).forEach((b) => b.setAttribute('aria-pressed', String(b.classList.contains('on'))));
  bindSeg($('#scope', el), (v) => { state.scope = v; state.sorted = false; state.sort = 'rank'; state.dir = 1; state.limit = first; press($('#scope', el)); drawTable(); });
  bindSeg($('#mode', el), (v) => { state.mode = v; press($('#mode', el)); if (v === 'heatmap' && state.picking) setPicking(false); drawTable(); });
  $('#filter', el).addEventListener('input', (e) => { state.filter = e.target.value; drawTable(); });
  if (state.rows.length) drawTable();

  // The ticker first: when a long name has to be shortened, the symbol stays readable.
  const listRow = (c, right) => `<a href="#/coin/${esc(c.symbol)}" title="${esc(c.name)} (${esc(c.symbol)})">${coinLogo(c, 22)}<span class="nm">${esc(c.symbol)} <span class="muted">${esc(c.name)}</span></span>${right}</a>`;

  // The day in one sentence: the whole market's value, then how many coins agree with it.
  const day = { cap: null, change: null };
  const drawSummary = () => {
    const b = marketBreadth(state.rows, { stable: isStable });
    const cap = day.cap ? `All crypto together is worth <b>${compact(day.cap)}</b>, ${day.change >= 0 ? 'up' : 'down'} <b class="${day.change >= 0 ? 'up' : 'down'}">${pct(Math.abs(day.change), 2, false)}</b> in the last 24 hours.` : '';
    const wide = b.total >= 20 ? ` ${b.rose} of the ${b.total} largest coins rose.` : '';
    if (cap || wide) $('#mkSummary', el).innerHTML = `${cap}${wide}`;
    const bar = $('#breadth', el);
    if (bar && b.pct !== null) {
      bar.hidden = false;
      bar.innerHTML = `<span class="k">Coins that rose</span><span class="v">${b.rose} <small>of ${b.total}</small></span><span class="breadth-bar" role="img" aria-label="${b.rose} rose, ${b.fell} fell"><i style="width:${b.pct.toFixed(1)}%"></i></span>`;
    }
  };

  const loadMarkets = async () => {
    try {
      state.rows = await markets();
      if (disposed) return;
      drawTable();
      drawSummary();
      const movers = state.rows.filter((r) => !isStable(r.symbol) && r.volume24h > MOVER_VOLUME && Number.isFinite(r.change24h));
      const top = (sign) => [...movers].sort((a, b) => (b.change24h - a.change24h) * sign).slice(0, 5);
      const paint = (id, list) => { $(id, el).innerHTML = list.length ? list.map((c) => listRow(c, changeHtml(c.change24h))).join('') : '<p class="muted">No current mover data.</p>'; };
      paint('#gainers', top(1));
      paint('#losers', top(-1));
    } catch (e) {
      $('#tableArea', el).innerHTML = errorBox('Could not load market data.', loadMarkets);
    }
  };

  // Each widget fails on its own: one source being down must not leave the
  // others (or itself) stuck on a loading skeleton forever.
  const loadGlobal = async () => {
    let g;
    try { g = await getGlobal(); } catch (e) {
      if (disposed) return;
      $('#globalStrip', el).innerHTML = `<div class="stat"><span class="k">Whole-market figures</span><span class="fine">${esc(e?.message || 'The global market source did not respond.')}</span></div><div class="stat" id="breadth" hidden></div>`;
      drawSummary();
      return;
    }
    if (disposed) return;
    day.cap = g.totalMarketCap; day.change = g.marketCapChange24h;
    const cell = (k, v, s = '') => `<div class="stat"><span class="k">${k}</span><span class="v">${v}</span><span class="s">${s}</span></div>`;
    $('#globalStrip', el).innerHTML = [
      cell('Total market cap', compact(g.totalMarketCap), `${changeHtml(g.marketCapChange24h)} <span class="muted">24h</span>`),
      cell('24h volume', g.totalVolume > 0 ? compact(g.totalVolume) : '—', `<span class="muted">${g.volumeScope === 'listed' ? 'top 250 coins' : g.totalVolume > 0 ? 'all exchanges' : 'not reported right now'}</span>`),
      cell('Bitcoin’s share', pct(g.btcDominance, 1, false), '<span class="muted">of all market cap</span>'),
      cell('Ethereum’s share', pct(g.ethDominance, 1, false), '<span class="muted">of all market cap</span>'),
      '<div class="stat" id="breadth" hidden></div>',
    ].join('');
    drawSummary();
  };

  const loadFng = async () => {
    let f;
    try { f = await getFearGreed(); } catch (e) {
      if (!disposed) $('#fng', el).innerHTML = `<div class="empty"><p>Fear &amp; Greed unavailable.</p><p class="fine">${esc(e?.message || 'The sentiment source did not respond.')}</p></div>`;
      return;
    }
    if (disposed) return;
    if (!f?.length) { $('#fng', el).innerHTML = '<div class="empty"><p>No recent Fear &amp; Greed reading was returned.</p></div>'; return; }
    const now = f[0], week = f[7], month = f[29];
    // The header had an empty slot reserved for this and nothing ever filled it,
    // so the card gave no clue how fresh the reading was.
    const stamp = $('#fngDate', el);
    if (stamp && now.timestamp) stamp.textContent = `as of ${dateTime(now.timestamp * 1000, false)}`;
    $('#fng', el).innerHTML = `${gauge(now.value, now.classification)}
      <div class="row spread fine" style="margin-top:6px"><span>Yesterday <b>${f[1]?.value ?? '—'}</b></span><span>Last week <b>${week?.value ?? '—'}</b></span><span>Last month <b>${month?.value ?? '—'}</b></span></div>`;
  };

  const loadTrending = async () => {
    let t;
    try { t = await getTrending(); } catch (e) {
      if (!disposed) $('#trending', el).innerHTML = `<p class="muted">Trending data unavailable: ${esc(e?.message || 'source unavailable')}.</p>`;
      return;
    }
    if (disposed) return;
    const derived = t.some((c) => c.derived);
    $('#trendTitle', el).innerHTML = derived ? 'Most traded <span class="fine">24h</span>' : t.some((c) => c.demo) ? 'Trending <span class="fine">sample</span>' : 'Trending';
    $('#trending', el).innerHTML = t.slice(0, 5).map((c) => listRow(c, changeHtml(c.change24h))).join('') || '<p class="muted">No data</p>';
    // The trending feed was rate-limited: ask again once it has cooled down.
    if (derived && !trendRetry) trendRetry = setTimeout(loadTrending, 30e3);
  };
  let trendRetry = null;

  loadMarkets(); loadGlobal(); loadFng(); loadTrending();

  // live price updates for visible rows
  const onTick = (e) => {
    if (state.mode !== 'table') return;
    for (const t of e.detail) {
      const tr = el.querySelector(`tr[data-pair="${t.s}"]`);
      if (!tr) continue;
      const cell = tr.querySelector('.p');
      const p = +t.c;
      const prev = +cell.dataset.v || 0;
      cell.dataset.v = p;
      const txt = `${money(p)}`;
      if (cell.textContent !== txt) {
        cell.textContent = txt;
        if (prev) { cell.classList.remove('flash-up', 'flash-down'); void cell.offsetWidth; cell.classList.add(p >= prev ? 'flash-up' : 'flash-down'); }
      }
    }
  };
  window.addEventListener('cv:tickers', onTick);
  const refresh = setInterval(loadMarkets, 90e3);
  return () => { disposed = true; window.removeEventListener('cv:tickers', onTick); clearInterval(refresh); clearTimeout(trendRetry); };
}
