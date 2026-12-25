import { markets, findCoin, getCandles, walletBalance, CHAINS, isStable, isTestedSource } from '../api/market.js';
import { generateSignal, adviseHolding } from '../lib/signals.js';
import { donut } from '../charts/small.js';
import { LineChart } from '../charts/line.js';
import { SAMPLE, valueHistory, sameMoneyIn, readHistory, holdingRows, totals, holdingsCsv } from '../lib/portfolio.js';
import { downloadText } from '../lib/export.js';
import { $, $$, coinLogo, icon, toast, modal, bindSeg } from '../ui.js';
import { esc, safeUrl, usd, price, pct, amount, changeHtml, compact, money, tone, dateTime } from '../format.js';
import { fx } from '../api/fx.js';
import { load, save } from '../store.js';
import { connectWallet, injectedWallet, walletLabel, onWalletChange } from '../api/connect.js';
import { venuesFor, tradable, TRADE_DISCLAIMER } from '../lib/trade.js';

// Zero is neither a gain nor a loss: an empty portfolio used to read "+$0.00" in green.
const signedUsd = (v) => {
  const c = Math.round(v * 100) / 100;
  return `<span class="v ${tone(c)}">${c > 0 ? '+' : c < 0 ? '−' : ''}${usd(Math.abs(c))}</span>`;
};

export const title = 'Wallet';
const cssVar = (n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
const COLORS = ['--series-1', '--series-2', '--series-3', '--series-4', '--series-5', '--series-7', '--series-8', '--series-6'];
const SPANS = [['30', '30 days'], ['90', '90 days'], ['365', '1 year']];

export async function render(el) {
  let disposed = false, sample = false, span = 90, chart = null, histSeq = 0;
  const all = await markets().catch(() => []);
  const coinOf = (sym) => all.find((m) => m.symbol === sym);
  el.innerHTML = `
    <div class="page-head"><div><h1>Wallet</h1><p>What you hold, what it is worth now and what it was worth before. Kept in this browser, or with your account when you sign in.</p></div>
      <div class="row"><button class="btn sm ghost" id="csvBtn" hidden>Download as a spreadsheet</button><button class="btn primary" id="addBtn">${icon('plus', 16)} Add a coin</button></div></div>
    <form id="addForm" class="card hold-form" hidden>
      <h3 id="addTitle">Add a coin you hold</h3>
      <label class="fld">Coin<input class="inp" name="sym" list="wCoins" required placeholder="BTC" autocomplete="off"></label>
      <label class="fld">Amount<input class="inp" name="amt" type="number" step="any" min="0" required placeholder="0.5" inputmode="decimal"></label>
      <label class="fld"><span>Average price paid (<span id="buyCur">${esc(fx.code)}</span>)</span><input class="inp" name="buy" type="number" step="any" min="0" placeholder="optional" inputmode="decimal"></label>
      <div class="row"><button class="btn primary">Save</button><button class="btn ghost" type="button" id="addNo">Cancel</button></div>
    </form>
    <div id="hold"></div>
    <div class="card mt">
      <div class="card-h"><h3>Wallet addresses you watch</h3>
        <button class="btn sm" id="connectBtn">${icon('wallet', 14)} Connect wallet</button></div>
      <p class="fine">Public addresses only. The balance is read, nothing can be moved.</p>
      <p class="fine" id="connectMsg" style="margin-bottom:8px"></p>
      <form id="wForm" class="row" style="margin-bottom:12px;align-items:flex-end">
        <label class="fld">Network<select class="inp" name="chain">${Object.entries(CHAINS).map(([k, c]) => `<option value="${k}">${c.name}</option>`).join('')}</select></label>
        <label class="fld" style="flex:1;min-width:220px">Public address<input class="inp" name="addr" required placeholder="bc1… / 0x… / Solana address"></label>
        <label class="fld">Label<input class="inp" name="label" placeholder="Cold wallet" style="width:130px"></label>
        <button class="btn">Watch it</button>
      </form>
      <div id="wallets"></div>
      <p class="fine mt">Never enter a private key or seed phrase anywhere on this site. It never asks for them.</p>
    </div>
    <datalist id="wCoins">${all.filter((c) => !isStable(c.symbol)).slice(0, 250).map((c) => `<option value="${esc(c.symbol)}">${esc(c.name)}</option>`).join('')}</datalist>`;

  const advice = new Map();
  const held = () => (sample ? SAMPLE : load('holdings', []));
  const rowsNow = () => holdingRows(held(), coinOf);

  // ---- nothing here yet: say what the page does, and offer to show it
  const emptyCard = () => `<div class="card hold-empty">
      <h2>Keep score of what you hold</h2>
      <p>Add the coins you own and the price you paid. This page then shows their value now, your profit, how the total moved over the last year, and whether keeping the same money in Bitcoin would have done better.</p>
      <div class="row"><button class="btn primary" id="addFirst">${icon('plus', 16)} Add your first coin</button><button class="btn" id="sampleOn">Look around with sample coins</button></div>
      <p class="fine">Only you see it. No exchange is connected and nothing can be moved from here.</p>
    </div>`;

  // The page's frame for a wallet with coins in it; the parts below fill it.
  const frame = () => `
      ${sample ? `<div class="banner sample-note"><span><b>These are sample coins</b>, made up so you can look around. Nothing is saved.</span><button class="btn sm" id="sampleOff">Remove them</button></div>` : ''}
      <div class="figures four" id="sum"></div>
      <div class="grid wallet-grid">
        <div class="card"><div class="card-h"><h3>What these coins were worth</h3><div class="seg" id="span" role="group" aria-label="How far back">${SPANS.map(([v, l]) => `<button data-v="${v}" class="${+v === span ? 'on' : ''}" aria-pressed="${+v === span}">${l}</button>`).join('')}</div></div>
          <p class="short-lead" id="histLead">Reading a year of daily prices…</p>
          <div id="histChart"></div>
          <p class="fine" id="histNote"></p></div>
        <div class="card"><div class="card-h"><h3>How it is split</h3></div><div id="alloc"></div><div id="allocLegend" class="alloc-list"></div></div>
      </div>
      <div class="card mt"><div class="card-h"><h3>Your coins</h3></div><div id="holdings"></div></div>`;

  let framed = '';
  const drawHoldings = () => {
    const rows = rowsNow();
    const host = $('#hold', el);
    $('#csvBtn', el).hidden = !rows.length || sample;
    if (!rows.length) {
      framed = ''; chart?.destroy(); chart = null;
      host.innerHTML = emptyCard();
      // inline onclick is blocked by the page CSP, so the buttons are wired here
      $('#addFirst', host).addEventListener('click', () => openForm());
      $('#sampleOn', host).addEventListener('click', () => { sample = true; drawHoldings(); drawHistory(); computeAdvice(); });
      return;
    }
    if (framed !== String(sample)) {
      framed = String(sample); chart?.destroy(); chart = null;
      host.innerHTML = frame();
      $('#sampleOff', host)?.addEventListener('click', () => { sample = false; drawHoldings(); drawHistory(); });
      bindSeg($('#span', host), (v) => { span = +v; $$('#span button', host).forEach((b) => b.setAttribute('aria-pressed', String(b.classList.contains('on')))); drawHistory(); });
    }
    const sum = totals(rows);
    const wallets = load('wallets', []);
    const walletValue = wallets.reduce((s, w) => { const c = coinOf(w.symbol); return s + (w.balance && c ? w.balance * c.price : 0); }, 0);
    $('#sum', el).innerHTML = `
      <div class="stat"><span class="k">Worth now</span><span class="v">${usd(sum.value)}</span></div>
      <div class="stat"><span class="k">Last 24 hours</span>${signedUsd(sum.day)}<span class="s">${sum.dayPct === null ? '' : pct(sum.dayPct)}</span></div>
      <div class="stat"><span class="k">Profit or loss</span>${sum.pnl === null ? '<span class="v flat">—</span><span class="s muted">add the price you paid to see it</span>' : `${signedUsd(sum.pnl)}<span class="s">${pct(sum.pnlPct)}${sum.missing ? ` <span class="muted">without ${sum.missing} coin${sum.missing > 1 ? 's' : ''} with no price paid</span>` : ''}</span>`}</div>
      <div class="stat"><span class="k">Watched addresses</span><span class="v">${usd(walletValue)}</span><span class="s muted">${wallets.length} address${wallets.length === 1 ? '' : 'es'}</span></div>`;
    $('#holdings', el).innerHTML = `<div class="tbl-wrap"><table class="tbl hold-tbl"><thead><tr><th class="l">Coin</th><th class="hide-p">Amount</th><th class="hide-p">Price</th><th>Value</th><th>Profit</th><th class="hide-m">24h</th><th class="l hide-m">AI hint (4h)</th><th><span class="sr-only">Change</span></th></tr></thead><tbody>
      ${rows.map((r) => { const a = advice.get(r.symbol); const c = coinOf(r.symbol); return `<tr data-sym="${esc(r.symbol)}">
        <td class="l"><div class="coin-cell">${coinLogo(c || { symbol: r.symbol }, 26)}<a href="#/coin/${encodeURIComponent(r.symbol)}"><b>${esc(c?.name || r.symbol)}</b></a><small>${esc(r.symbol)}<span class="show-p"> · ${amount(r.amount)}</span></small></div></td>
        <td class="hide-p">${amount(r.amount)}</td><td class="hide-p">${r.price ? money(r.price) : '<span class="muted">—</span>'}</td><td><b>${usd(r.value)}</b></td>
        <td class="${r.pnl === null ? 'muted' : r.pnl >= 0 ? 'up' : 'down'}">${r.pnl !== null ? `${r.pnl >= 0 ? '+' : '−'}${usd(Math.abs(r.pnl))}<br><small>${pct(r.pnlPct)}</small>` : '—'}</td>
        <td class="hide-m">${changeHtml(r.change24h)}</td>
        <td class="l hide-m" style="white-space:normal;min-width:170px;max-width:240px">${a ? `<span class="${a.tone === 'warn' ? 'warn' : a.tone}">${esc(a.text)}</span>` : '<span class="spinner" style="width:12px;height:12px"></span>'}</td>
        <td><div class="row row-acts">${sample ? '' : `
          ${tradable(r.symbol) ? `<button class="btn sm ghost hide-m" data-trade="${esc(r.symbol)}" title="Trade ${esc(r.symbol)} on an exchange">Trade</button>` : ''}
          <button class="icon-btn" data-edit="${esc(r.symbol)}" aria-label="Change ${esc(r.symbol)}">${icon('edit', 14)}</button>
          <button class="icon-btn" data-del="${esc(r.symbol)}" aria-label="Remove ${esc(r.symbol)}">${icon('trash', 14)}</button>`}</div></td></tr>`; }).join('')}
      </tbody></table></div>`;
    $$('[data-edit]', el).forEach((b) => b.addEventListener('click', (e) => { e.stopPropagation(); openForm(b.dataset.edit); }));
    $$('[data-del]', el).forEach((b) => b.addEventListener('click', (e) => {
      e.stopPropagation();
      const before = load('holdings', []), sym = b.dataset.del;
      save('holdings', before.filter((h) => h.symbol !== sym));
      drawHoldings(); drawHistory();
      toast(`${sym} removed from your wallet.`, 'info', 7000, { label: 'Undo', run: () => { save('holdings', before); drawHoldings(); drawHistory(); } });
    }));
    $$('#holdings tr[data-sym]', el).forEach((tr) => tr.addEventListener('click', (e) => { if (!e.target.closest('a, button')) location.hash = `#/coin/${tr.dataset.sym}`; }));
    const items = rows.filter((r) => r.value > 0).map((r, i) => ({ label: r.symbol, value: r.value, share: r.share, color: cssVar(COLORS[i % COLORS.length]) }));
    $('#alloc', el).innerHTML = items.length ? donut(items, { size: 164, thickness: 22 }) : '<p class="muted">No live price for these coins yet.</p>';
    $('#allocLegend', el).innerHTML = items.map((it) => `<div><i style="background:${it.color}"></i><span>${esc(it.label)}</span><b>${it.share.toFixed(1)}%</b></div>`).join('');
  };

  // ---- today's coins, priced on every past day, beside the same money in Bitcoin
  const daily = {};
  const drawHistory = async () => {
    const mine = ++histSeq, list = held();
    if (!list.length) return;
    const need = [...new Set([...list.map((h) => h.symbol), 'BTC'])].filter((s) => !daily[s]);
    await Promise.all(need.map(async (sym) => {
      try { const r = await getCandles(await findCoin(sym), '1d', 366); daily[sym] = { candles: r.candles, real: isTestedSource(r) || r.source !== 'demo' }; } catch { daily[sym] = { candles: [], real: true }; }
    }));
    if (disposed || mine !== histSeq) return;
    const lead = $('#histLead', el), note = $('#histNote', el), box = $('#histChart', el);
    if (!box) return;
    const candles = Object.fromEntries(Object.entries(daily).map(([k, v]) => [k, v.candles]));
    const hist = valueHistory(list, candles, span);
    const read = readHistory(hist);
    chart?.destroy(); chart = null; box.replaceChildren();
    if (!read) { lead.textContent = 'There are no daily prices for these coins yet.'; note.textContent = ''; return; }
    const btc = list.every((h) => h.symbol === 'BTC') ? [] : sameMoneyIn(hist, candles.BTC);
    const other = readHistory(btc);
    const days = hist.length;
    const cls = (v) => (v >= 0 ? 'up' : 'down');
    lead.innerHTML = `Over ${days} days they ${read.changePct >= 0 ? 'rose' : 'fell'} <b class="${cls(read.changePct)}">${pct(Math.abs(read.changePct), 1, false)}</b>${other ? `, against <b class="${cls(other.changePct)}">${pct(other.changePct, 1)}</b> for the same money in Bitcoin` : ''}. The deepest fall on the way was ${pct(read.drop, 1, false)}.`;
    const short = list.filter((h) => !candles[h.symbol]?.length).map((h) => h.symbol);
    note.innerHTML = `Today's amounts at each past day's closing price. It does not know when you bought.${days < span ? ` The line starts when every coin has a price.` : ''}${short.length ? ` Left out, with no daily prices: ${short.map(esc).join(', ')}.` : ''}${Object.values(daily).some((d) => !d.real) ? ' <span class="chip warn">Demo data</span>' : ''}`;
    chart = new LineChart(box, { height: 250, yFormat: (v) => (Math.abs(v) >= 1000 ? compact(v) : usd(v)), tooltipX: (x) => dateTime(x, false) });
    chart.set([
      ...(btc.length ? [{ name: 'Same money in Bitcoin', color: cssVar('--series-2'), width: 1.6, dash: true, data: btc.map((p) => ({ x: p.t, y: p.value })) }] : []),
      { name: sample ? 'Sample coins' : 'Your coins', color: cssVar('--series-1'), width: 2.4, data: hist.map((p) => ({ x: p.t, y: p.value })) },
    ]);
  };

  const computeAdvice = async () => {
    for (const h of held()) {
      if (disposed) return;
      if (advice.has(h.symbol) && sample) continue;
      try {
        const coin = await findCoin(h.symbol);
        const res = await getCandles(coin, '4h', 300);
        // A hint is read from exchange candles only: demo prices are invented,
        // and CoinGecko's samples are not the candles the signal was tested on.
        if (!isTestedSource(res)) { advice.set(h.symbol, { text: res.source === 'demo' ? 'Live prices not loading — no hint' : 'No exchange chart, so no hint', tone: 'flat' }); if (!disposed) drawHoldings(); continue; }
        const { candles } = res;
        const sig = generateSignal(candles, { interval: '4h' });
        advice.set(h.symbol, adviseHolding({ signal: sig, avgBuyPrice: h.avgBuy, price: candles[candles.length - 1].c }));
      } catch { advice.set(h.symbol, { text: 'No chart data', tone: 'flat' }); }
      if (!disposed) drawHoldings();
    }
  };

  // One form adds a coin and changes one: changing opens it filled in, and
  // saves the numbers as typed instead of averaging them in.
  let editing = null;
  function openForm(sym = null) {
    const f = $('#addForm', el), h = sym && load('holdings', []).find((x) => x.symbol === sym);
    editing = h ? sym : null;
    f.reset(); onCur();
    $('#addTitle', el).textContent = h ? `Change ${sym}` : 'Add a coin you hold';
    f.sym.readOnly = !!h;
    if (h) { f.sym.value = sym; f.amt.value = h.amount; f.buy.value = h.avgBuy ? +(h.avgBuy * (fx.rate || 1)).toPrecision(10) : ''; }
    f.hidden = false;
    f.scrollIntoView({ block: 'nearest' });
    (h ? f.amt : f.sym).focus();
  }
  const closeForm = () => { $('#addForm', el).hidden = true; editing = null; };
  $('#addBtn', el).addEventListener('click', () => ($('#addForm', el).hidden ? openForm() : closeForm()));
  $('#addNo', el).addEventListener('click', closeForm);
  $('#csvBtn', el).addEventListener('click', () => downloadText(`coinvantage-wallet-${new Date().toISOString().slice(0, 10)}.csv`, `\ufeff${holdingsCsv(rowsNow())}`));
  // Every figure in this table is shown in the chosen display currency, so a
  // field demanding US dollars next to them invites a cost basis typed in the
  // wrong unit — which then reports a P&L that is wrong by the exchange rate.
  // The field takes the display currency and is converted to USD on save.
  const toUsd = (v) => (fx.rate ? v / fx.rate : v);
  $('#addForm', el).sym.addEventListener('change', (e) => { const c = all.find((m) => m.symbol === e.target.value.toUpperCase()); if (c && !e.target.form.buy.value) e.target.form.buy.placeholder = price(c.price * fx.rate); });
  function onCur() {
    const code = $('#buyCur', el);
    if (code) code.textContent = fx.code;
    const form = $('#addForm', el);
    if (form) { form.buy.value = ''; form.buy.placeholder = 'optional'; }
  }
  window.addEventListener('cv:currency', onCur);
  $('#addForm', el).addEventListener('submit', (e) => {
    e.preventDefault();
    const f = e.target;
    const sym = f.sym.value.trim().toUpperCase();
    const coin = all.find((m) => m.symbol === sym);
    if (!coin) { toast(`${sym} not found in the top 250 coins`, 'down'); return; }
    const typedBuy = parseFloat(f.buy.value);
    const amt = parseFloat(f.amt.value);
    // Zero passed the form's own check, and adding zero twice made the average
    // price 0 / 0.
    if (!(amt > 0)) { toast('Enter an amount greater than zero.', 'down'); return; }
    // Without a typed price the current one is the cost basis, which must not
    // be an invented demo price.
    if (!Number.isFinite(typedBuy) && coin.source === 'demo') { toast('Live prices are not loading, so enter the price you paid.', 'down'); return; }
    const buy = Number.isFinite(typedBuy) ? toUsd(typedBuy) : coin.price;
    const holdings = load('holdings', []);
    const ex = holdings.find((h) => h.symbol === sym);
    if (ex && editing === sym) { ex.amount = amt; ex.avgBuy = buy; }
    else if (ex) { const tot = ex.amount + amt; ex.avgBuy = (ex.avgBuy * ex.amount + buy * amt) / tot; ex.amount = tot; }
    else holdings.push({ symbol: sym, amount: amt, avgBuy: buy });
    save('holdings', holdings);
    f.reset(); closeForm();
    sample = false;
    drawHoldings(); drawHistory(); computeAdvice();
  });

  const drawWallets = () => {
    const wallets = load('wallets', []);
    $('#wallets', el).innerHTML = wallets.length ? `<div class="tbl-wrap"><table class="tbl"><thead><tr><th class="l">Wallet</th><th class="l">Network</th><th>Balance</th><th>Value</th><th></th></tr></thead><tbody>
      ${wallets.map((w, i) => { const c = all.find((m) => m.symbol === w.symbol); return `<tr style="cursor:default"><td class="l"><b>${esc(w.label || 'Wallet')}</b><br><small class="muted mono">${esc(w.addr.slice(0, 10))}…${esc(w.addr.slice(-6))}</small></td>
        <td class="l">${esc(CHAINS[w.chain].name)}</td><td>${w.error ? `<span class="down">${esc(w.error)}</span>` : w.balance === undefined ? '<span class="spinner" style="width:12px;height:12px"></span>' : `${amount(w.balance)} ${esc(w.symbol)}`}</td>
        <td>${w.balance !== undefined && c ? usd(w.balance * c.price) : '—'}</td>
        <td><button class="icon-btn" style="width:30px;height:30px" data-wdel="${i}" aria-label="Remove">${icon('trash', 14)}</button></td></tr>`; }).join('')}
      </tbody></table></div>` : '<p class="muted">No wallets added. Paste a public BTC, ETH, BNB Chain, Polygon or Solana address to track its balance.</p>';
    $$('[data-wdel]', el).forEach((b) => b.addEventListener('click', () => { const ws = load('wallets', []); ws.splice(+b.dataset.wdel, 1); save('wallets', ws); drawWallets(); drawHoldings(); }));
  };
  const refreshWallets = async () => {
    const ws = load('wallets', []);
    await Promise.all(ws.map(async (w) => {
      try { const r = await walletBalance(w.chain, w.addr); w.balance = r.balance; w.symbol = r.symbol; delete w.error; }
      catch (err) { w.error = err.message.slice(0, 60); }
    }));
    if (disposed) return;
    save('wallets', ws); drawWallets(); drawHoldings();
  };
  $('#wForm', el).addEventListener('submit', (e) => {
    e.preventDefault();
    const f = e.target;
    const chain = f.chain.value, addr = f.addr.value.trim();
    if (!CHAINS[chain].pattern.test(addr)) { toast(`That is not a valid ${CHAINS[chain].name} address`, 'down'); return; }
    const ws = load('wallets', []);
    ws.push({ chain, addr, label: f.label.value.trim(), symbol: CHAINS[chain].symbol });
    save('wallets', ws);
    f.reset(); drawWallets(); refreshWallets();
  });

  // Connecting a wallet asks it for the account address and nothing else — no
  // signature, no transaction, no key. It is the same read-only tracking as
  // pasting the address by hand, just without the copy-paste.
  const addAddresses = (addresses, chain) => {
    const ws = load('wallets', []);
    let added = 0;
    for (const addr of addresses) {
      if (ws.some((w) => w.addr.toLowerCase() === addr.toLowerCase() && w.chain === chain)) continue;
      ws.push({ chain, addr, label: `${walletLabel() || 'Wallet'}`, symbol: CHAINS[chain].symbol });
      added++;
    }
    if (added) { save('wallets', ws); drawWallets(); refreshWallets(); }
    return added;
  };

  $('#connectBtn', el).addEventListener('click', async () => {
    const msg = $('#connectMsg', el);
    if (!injectedWallet()) {
      msg.innerHTML = 'No browser wallet detected. Install MetaMask or any EVM wallet, or just paste your public address below — both are read-only here.';
      return;
    }
    msg.textContent = `Waiting for ${walletLabel()}…`;
    try {
      const r = await connectWallet();
      const added = addAddresses(r.addresses, r.chain);
      msg.innerHTML = added
        ? `<span class="up">Connected ${esc(r.label)} — added ${added} address${added === 1 ? '' : 'es'} as watch-only. No signature was requested and no key was shared.</span>`
        : `<span class="up">Connected ${esc(r.label)} — those addresses were already being tracked.</span>`;
    } catch (e) {
      msg.innerHTML = `<span class="down">${esc(e.message)}</span>`;
    }
  });

  const stopWatch = onWalletChange((ev) => {
    if (disposed || ev.type !== 'accounts') return;
    const added = addAddresses(ev.addresses || [], 'eth');
    if (added) toast(`Added ${added} more address from your wallet`, 'info');
  });

  // Buy/sell hand-off for a holding.
  const openTrade = (symbol) => {
    const venues = venuesFor(symbol);
    modal(`<h3>Trade ${esc(symbol)}</h3>
      <p class="fine">Opens the ${esc(symbol)} market on an exchange you already use.</p>
      <div class="sheet-grid mt">${venues.map((v) => `<a class="sheet-item" href="${esc(safeUrl(v.href, '#/exchanges'))}" target="_blank" rel="noopener noreferrer">${icon('exchanges', 18)}<span>${esc(v.name)}<br><small class="fine">${esc(v.pair)}</small></span></a>`).join('')}</div>
      <p class="fine mt">${esc(TRADE_DISCLAIMER)}</p>`);
  };
  el.addEventListener('click', (e) => {
    const b = e.target.closest('[data-trade]');
    if (b) { e.stopPropagation(); openTrade(b.dataset.trade); }
  });

  drawHoldings(); drawWallets(); drawHistory(); computeAdvice(); refreshWallets();
  return () => { disposed = true; chart?.destroy(); stopWatch(); window.removeEventListener('cv:currency', onCur); };
}
