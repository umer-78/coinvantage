// The menu's groups and the search box's page finder (js/lib/nav.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { GROUPS, MOBILE, allPages, pageAt, findPages, rememberCoin } from '../js/lib/nav.js';

test('every page in the menu is a page of the app, once, with an icon and a few words on what it does', () => {
  const app = readFileSync(new URL('../js/app.js', import.meta.url), 'utf8');
  const views = [...app.match(/const VIEWS = \{([\s\S]*?)\n\};/)[1].matchAll(/^\s+'?([\w]*)'?: '/gm)].map((m) => m[1]);
  const icons = readFileSync(new URL('../js/ui.js', import.meta.url), 'utf8');
  const paths = allPages().map((p) => p.path);
  assert.equal(new Set(paths).size, paths.length);
  for (const p of allPages()) {
    assert.ok(views.includes(p.path), `${p.label} opens a page`);
    assert.ok(p.about.length > 10 && p.about.length < 60, p.label);
    assert.match(icons, new RegExp(`\\n  ${p.icon}: '<`), `icon ${p.icon}`);
  }
  // pages reached another way, which the menu leaves out on purpose
  assert.deepEqual(views.filter((v) => !paths.includes(v)).sort(), ['account', 'admin', 'coin', 'legal']);
  assert.ok(MOBILE.every((p) => pageAt(p)));
  assert.ok(GROUPS.every((g) => g.pages.length >= 4));
});

test('a page is found by its name, part of it, or what people call it', () => {
  const first = (q) => findPages(q)[0]?.label;
  assert.equal(first('wallet'), 'Wallet');
  assert.equal(first('trad'), 'Trading');
  assert.equal(first('portfolio'), 'Wallet');
  assert.equal(first('dca'), 'Tools');
  assert.equal(first('scan'), 'Scanner');
  assert.deepEqual(findPages(''), []);
  assert.deepEqual(findPages('zzz'), []);
  // one letter matches names only, not every word a page is known by
  assert.ok(findPages('p').every((p) => p.label.toLowerCase().split(' ').some((w) => w.startsWith('p'))));
});

test('the coins opened last: newest first, each once, and nothing that is not a ticker', () => {
  assert.deepEqual(rememberCoin(['ETH', 'BTC'], 'btc'), ['BTC', 'ETH']);
  assert.deepEqual(rememberCoin(['A', 'B', 'C', 'D', 'E', 'F'], 'G'), ['G', 'A', 'B', 'C', 'D', 'E']);
  assert.deepEqual(rememberCoin(['BTC'], '<img>'), ['BTC']);
  assert.deepEqual(rememberCoin(undefined, 'SOL'), ['SOL']);
});
