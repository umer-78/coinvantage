import test from 'node:test';
import assert from 'node:assert/strict';
import { mostActive, listedVolume } from '../js/api/market.js';

const rows = [
  { id: 'a', symbol: 'AAA', name: 'A', volume24h: 5e8, marketCap: 1e9, change24h: 3 },
  { id: 't', symbol: 'USDT', name: 'Tether', volume24h: 5e10, marketCap: 1e11, change24h: 0 },
  { id: 'c', symbol: 'CCC', name: 'C', volume24h: 1e8, marketCap: 1e10, change24h: -2 },
  { id: 'd', symbol: 'DDD', name: 'D', volume24h: 0, marketCap: 1e9, change24h: 1 },
  { id: 'x', symbol: 'XXX', name: 'Demo', volume24h: 9e9, marketCap: 1e9, change24h: 9, source: 'demo' },
];

test('most active ranks live coins by turnover and skips stablecoins, demo rows and dead listings', () => {
  const list = mostActive(rows);
  assert.deepEqual(list.map((r) => r.symbol), ['AAA', 'CCC']);
  assert.ok(list.every((r) => r.derived));
});

test('listed volume sums real volume and never reports zero', () => {
  assert.equal(listedVolume(rows), 5e8 + 5e10 + 1e8);
  assert.equal(listedVolume([]), null);
  assert.equal(listedVolume([{ volume24h: 0 }]), null);
  assert.equal(listedVolume(null), null);
});
