// The Markets page's quick views, sorting and breadth (js/lib/marketview.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { viewRows, filterRows, sortRows, marketBreadth, VIEWS } from '../js/lib/marketview.js';

const row = (symbol, change24h, volume24h, rank, name = symbol) => ({ symbol, name, rank, change24h, volume24h });
const ROWS = [row('BTC', -1, 3e10, 1, 'Bitcoin'), row('ETH', 2, 1e10, 2, 'Ethereum'), row('USDT', 0.1, 9e10, 3, 'Tether'), row('THIN', 60, 1000, 4), row('SOL', 5, 2e9, 5, 'Solana'), row('NEW', undefined, 0, 6)];
const stable = (s) => s === 'USDT';
const syms = (r) => r.map((x) => x.symbol);

test('rising and falling leave out stablecoins and coins that hardly trade', () => {
  assert.deepEqual(syms(viewRows(ROWS, 'up', { stable })), ['SOL', 'ETH']);
  assert.deepEqual(syms(viewRows(ROWS, 'down', { stable })), ['BTC']);
  assert.deepEqual(syms(viewRows(ROWS, 'active', { stable })), ['BTC', 'ETH', 'SOL', 'THIN']);
  assert.deepEqual(syms(viewRows(ROWS, 'watch', { watch: ['SOL', 'BTC'] })), ['BTC', 'SOL']);
  assert.equal(viewRows(ROWS, 'all').length, ROWS.length);
  assert.deepEqual(VIEWS.map((v) => v.id), ['all', 'watch', 'up', 'down', 'active']);
});

test('a view never reorders the market list it was given', () => {
  const before = syms(ROWS);
  viewRows(ROWS, 'up', { stable }); viewRows(ROWS, 'active', { stable }); sortRows(ROWS, 'change24h', 1);
  assert.deepEqual(syms(ROWS), before);
});

test('a coin with no reading sorts last whichever way the column runs', () => {
  assert.deepEqual(syms(sortRows(ROWS, 'change24h', 1)).slice(0, 2), ['THIN', 'SOL'], 'largest first');
  assert.equal(syms(sortRows(ROWS, 'change24h', 1)).at(-1), 'NEW');
  assert.equal(syms(sortRows(ROWS, 'change24h', -1))[0], 'BTC');
  assert.equal(syms(sortRows(ROWS, 'change24h', -1)).at(-1), 'NEW');
  assert.equal(syms(sortRows(ROWS, 'name', 1))[0], 'BTC');
  assert.equal(syms(sortRows(ROWS, 'rank', -1))[0], 'NEW');
});

test('the filter reads the name and the ticker', () => {
  assert.deepEqual(syms(filterRows(ROWS, ' eth ')), ['ETH', 'USDT']); // Ethereum, Tether
  assert.equal(filterRows(ROWS, '').length, ROWS.length);
});

test('breadth counts the largest coins that rose, stablecoins and unread ones left out', () => {
  assert.deepEqual(marketBreadth(ROWS, { stable }), { total: 4, rose: 3, fell: 1, pct: 75 });
  assert.equal(marketBreadth(ROWS, { stable, size: 2 }).total, 2);
  assert.equal(marketBreadth([]).pct, null);
});
