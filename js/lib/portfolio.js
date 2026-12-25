// The Wallet page's sums: what today's holdings were worth on each past day,
// how that compares with keeping the same money in Bitcoin, and a holding's
// share and profit. Pure, so it is tested under Node (tests/portfolio.test.mjs).

const DAY = 864e5;
const dayOf = (t) => Math.floor(t / DAY) * DAY;

/** Made-up amounts for someone who wants to see the page before typing their own. Never saved. */
export const SAMPLE = [
  { symbol: 'BTC', amount: 0.05, avgBuy: null },
  { symbol: 'ETH', amount: 1.2, avgBuy: null },
  { symbol: 'SOL', amount: 12, avgBuy: null },
  { symbol: 'LINK', amount: 60, avgBuy: null },
];

/**
 * What today's amounts were worth on each of the last `days` days, from daily
 * candles by coin. It is the current holdings looked at backwards, not a
 * history of deposits: the app never knew when a coin was bought. A day counts
 * only if every coin has a price for it, so a coin listed last month shortens
 * the line instead of making it jump on the day it appears.
 */
export function valueHistory(holdings, candles, days = 90) {
  const held = (holdings || []).filter((h) => h.amount > 0 && candles[h.symbol]?.length);
  if (!held.length) return [];
  const closes = held.map((h) => new Map(candles[h.symbol].filter((c) => c.c > 0).map((c) => [dayOf(c.t), c.c])));
  const all = [...closes[0].keys()].sort((a, b) => a - b).filter((t) => closes.every((m) => m.has(t)));
  return all.slice(-days).map((t) => ({ t, value: held.reduce((s, h, i) => s + h.amount * closes[i].get(t), 0) }));
}

/** The same starting money kept in one coin instead, over the same days. */
export function sameMoneyIn(history, candles) {
  if (!history.length || !candles?.length) return [];
  const close = new Map(candles.map((c) => [dayOf(c.t), c.c]));
  const first = close.get(history[0].t);
  if (!(first > 0)) return [];
  return history.filter((p) => close.has(p.t)).map((p) => ({ t: p.t, value: (history[0].value * close.get(p.t)) / first }));
}

/** Change from the first point to the last, and the deepest fall from a high on the way. */
export function readHistory(history) {
  if (!history || history.length < 2) return null;
  const a = history[0].value, b = history[history.length - 1].value;
  let high = -Infinity, drop = 0;
  for (const p of history) { high = Math.max(high, p.value); drop = Math.max(drop, (1 - p.value / high) * 100); }
  return { changePct: a > 0 ? (b / a - 1) * 100 : null, change: b - a, drop, high: Math.max(...history.map((p) => p.value)), low: Math.min(...history.map((p) => p.value)) };
}

/** Holdings as rows with a live value, share, profit and yesterday's move. */
export function holdingRows(holdings, priceOf) {
  const rows = (holdings || []).map((h) => {
    const p = priceOf(h.symbol) || {};
    const price = p.price > 0 ? p.price : null;
    const value = price ? price * h.amount : 0;
    const paid = h.avgBuy > 0 ? h.avgBuy * h.amount : null;
    const ch = Number.isFinite(p.change24h) ? p.change24h : null;
    return { ...h, price, value, change24h: ch, day: ch !== null && ch > -100 ? value - value / (1 + ch / 100) : 0, pnl: paid !== null && price ? value - paid : null, pnlPct: paid !== null && price ? (value / paid - 1) * 100 : null };
  });
  const total = rows.reduce((s, r) => s + r.value, 0);
  return rows.map((r) => ({ ...r, share: total > 0 ? (r.value / total) * 100 : 0 })).sort((a, b) => b.value - a.value);
}

/** Totals over the rows; the profit counts only coins with a price paid. */
export function totals(rows) {
  const known = rows.filter((r) => r.pnl !== null);
  const paid = known.reduce((s, r) => s + r.avgBuy * r.amount, 0);
  const pnl = known.reduce((s, r) => s + r.pnl, 0);
  const value = rows.reduce((s, r) => s + r.value, 0), day = rows.reduce((s, r) => s + r.day, 0);
  return { value, day, dayPct: value - day > 0 ? (day / (value - day)) * 100 : null, pnl: known.length ? pnl : null, pnlPct: paid > 0 ? (pnl / paid) * 100 : null, missing: rows.length - known.length };
}

/** Holdings as a spreadsheet file, in dollars. */
export function holdingsCsv(rows) {
  const cell = (v) => (v === null || v === undefined ? '' : /[",\n]|^[=+\-@]/.test(String(v)) && typeof v !== 'number' ? `"${String(v).replace(/^[=+\-@]/, "'$&").replace(/"/g, '""')}"` : String(v));
  const head = ['Coin', 'Amount', 'Price paid (USD)', 'Price now (USD)', 'Value (USD)', 'Profit (USD)', 'Profit %', 'Share %'];
  const n = (v, d) => (v === null ? null : +v.toFixed(d));
  return [head, ...rows.map((r) => [r.symbol, r.amount, r.avgBuy ?? null, r.price, n(r.value, 2), n(r.pnl, 2), n(r.pnlPct, 2), n(r.share, 2)])].map((r) => r.map(cell).join(',')).join('\r\n');
}
