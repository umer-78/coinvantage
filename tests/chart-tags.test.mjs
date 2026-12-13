import { test } from 'node:test';
import assert from 'node:assert/strict';
import { layoutTags } from '../js/charts/candles.js';

test('axis tags never overlap and the live price keeps its own line', () => {
  const out = layoutTags([{ y: 100, solid: true }, { y: 92, rank: 2 }, { y: 85, rank: 1 }, { y: 110, rank: 1 }, { y: 300, rank: 2 }], 400);
  const ys = out.map((t) => t.y).sort((a, b) => a - b);
  for (let i = 1; i < ys.length; i++) assert.ok(ys[i] - ys[i - 1] >= 19, `tags ${ys[i - 1]} and ${ys[i]} overlap`);
  assert.equal(out.find((t) => t.solid).y, 100);
  for (const t of out) assert.equal(typeof t.at, 'number');
});

test('a level pushed far from its line is dropped, a forecast tag is kept', () => {
  const crowd = [{ y: 200, solid: true }, ...Array.from({ length: 6 }, (_, i) => ({ y: 201 + i, rank: 1 })), { y: 199, rank: 2 }];
  const out = layoutTags(crowd, 400);
  for (const t of out) if ((t.rank || 0) < 2 && !t.solid) assert.ok(Math.abs(t.y - t.at) <= 40);
  assert.ok(out.some((t) => t.rank === 2));
});
