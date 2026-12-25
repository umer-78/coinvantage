// The Wallet page's sums (js/lib/portfolio.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { valueHistory, sameMoneyIn, readHistory, holdingRows, totals, holdingsCsv, SAMPLE } from '../js/lib/portfolio.js';

const DAY = 864e5, T0 = Date.UTC(2026, 0, 1);
const days = (closes, from = 0) => closes.map((c, i) => ({ t: T0 + (from + i) * DAY, c }));

test("the history is today's amounts at each past close, from the day every coin has a price", () => {
  const candles = { BTC: days([100, 110, 120, 130]), NEW: days([10, 20], 2) };
  const h = valueHistory([{ symbol: 'BTC', amount: 2 }, { symbol: 'NEW', amount: 1 }], candles, 90);
  assert.deepEqual(h, [{ t: T0 + 2 * DAY, value: 250 }, { t: T0 + 3 * DAY, value: 280 }]);
  assert.equal(valueHistory([{ symbol: 'BTC', amount: 1 }], candles, 2).length, 2, 'only the days asked for');
  assert.deepEqual(valueHistory([{ symbol: 'GONE', amount: 1 }], candles), []);
  // a coin with no prices is left out rather than emptying the chart
  assert.equal(valueHistory([{ symbol: 'BTC', amount: 1 }, { symbol: 'GONE', amount: 1 }], candles).length, 4);
});

test('the same money in Bitcoin starts level and follows its price', () => {
  const h = [{ t: T0, value: 500 }, { t: T0 + DAY, value: 600 }];
  assert.deepEqual(sameMoneyIn(h, days([100, 90])), [{ t: T0, value: 500 }, { t: T0 + DAY, value: 450 }]);
  assert.deepEqual(sameMoneyIn(h, days([90], 1)), [], 'no price on the first day, no comparison');
  assert.deepEqual(sameMoneyIn([], days([1])), []);
});

test('the reading gives the change and the deepest fall from a high', () => {
  const r = readHistory([100, 150, 75, 120].map((value, i) => ({ t: i, value })));
  assert.equal(r.changePct.toFixed(4), '20.0000');
  assert.equal(r.drop, 50);
  assert.equal(readHistory([{ t: 0, value: 1 }]), null);
});

test('profit counts only coins with a price paid, and shares add up to the whole', () => {
  const price = { BTC: { price: 100, change24h: 25 }, ETH: { price: 10, change24h: null } };
  const rows = holdingRows([{ symbol: 'ETH', amount: 10, avgBuy: null }, { symbol: 'BTC', amount: 3, avgBuy: 80 }, { symbol: 'GONE', amount: 5, avgBuy: 2 }], (s) => price[s]);
  assert.deepEqual(rows.map((r) => r.symbol), ['BTC', 'ETH', 'GONE']);
  assert.equal(rows[0].pnl, 60);
  assert.equal(rows[0].day, 60, '300 now, 240 yesterday');
  assert.equal(rows[0].share + rows[1].share, 100);
  assert.equal(rows[2].pnl, null, 'no live price, no invented loss');
  const t = totals(rows);
  assert.deepEqual([t.value, t.pnl, t.pnlPct, t.missing, t.day], [400, 60, 25, 2, 60]);
  assert.equal(totals(holdingRows(SAMPLE, () => ({ price: 1 }))).pnl, null, 'the sample claims no profit');
});

test('the spreadsheet never carries a formula from a coin name', () => {
  const csv = holdingsCsv([{ symbol: '=HYPERLINK("x")', amount: 1, avgBuy: null, price: 2, value: 2, pnl: null, pnlPct: null, share: 100 }]);
  assert.match(csv.split('\r\n')[1], /^"'=HYPERLINK\(""x""\)",1,,2,2,,,100$/);
});
