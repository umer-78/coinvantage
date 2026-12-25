// The search box at the top: finds coins and the app's own pages, and before
// anything is typed offers the coins opened last. "/" or Ctrl K (Cmd K on a
// Mac) reaches it from anywhere.
import { $, icon, coinLogo } from './ui.js';
import { esc, money, changeHtml } from './format.js';
import { load } from './store.js';
import { markets, searchCoins } from './api/market.js';
import { allPages, findPages } from './lib/nav.js';

const MAX_COINS = 7;
const START_PAGES = ['compare', 'advice', 'trader', 'tools'];

export function initSearch() {
  const input = $('#searchInput'), box = $('#searchResults'), key = $('#searchKey');
  const mac = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
  if (key) key.textContent = mac ? '⌘K' : 'Ctrl K';
  // The full hint was cut to "Search coi" on a phone.
  const narrow = matchMedia('(max-width: 600px)');
  const hint = () => { input.placeholder = narrow.matches ? 'Search' : 'Search coins and pages'; };
  hint();
  narrow.addEventListener('change', hint);

  let groups = [], active = -1, seq = 0, timer = null, open = false;
  input.maxLength = 40;
  input.setAttribute('role', 'combobox');
  input.setAttribute('aria-autocomplete', 'list');
  input.setAttribute('aria-controls', 'searchResults');
  input.setAttribute('aria-expanded', 'false');
  box.setAttribute('role', 'listbox');
  box.setAttribute('aria-label', 'Coins and pages');

  const flat = () => groups.flatMap((g) => g.items);
  const row = (it, i) => {
    const attrs = `id="sr-${i}" role="option" aria-selected="${i === active}" class="${i === active ? 'on' : ''}"`;
    if (it.page) return `<a href="#/${esc(it.page.path)}" ${attrs}><span class="sr-ico">${icon(it.page.icon, 16)}</span><b>${esc(it.page.label)}</b><span class="muted sr-about">${esc(it.page.about)}</span></a>`;
    const c = it.coin;
    return `<a href="#/coin/${encodeURIComponent(c.symbol)}" ${attrs}>${coinLogo(c, 22)}<b>${esc(c.name)}</b><span class="muted">${esc(c.symbol)}</span><span class="sr-price">${money(c.price)}</span><span class="sr-chg">${changeHtml(c.change24h)}</span></a>`;
  };
  const draw = () => {
    const shown = open && flat().length > 0;
    box.hidden = !shown;
    input.setAttribute('aria-expanded', String(shown));
    let i = 0;
    box.innerHTML = shown ? groups.filter((g) => g.items.length).map((g) => `<div role="group" aria-label="${esc(g.label)}"><p class="sr-h" aria-hidden="true">${esc(g.label)}</p>${g.items.map((it) => row(it, i++)).join('')}</div>`).join('') : '';
    if (shown && active >= 0) {
      input.setAttribute('aria-activedescendant', `sr-${active}`);
      box.querySelector(`#sr-${active}`)?.scrollIntoView({ block: 'nearest' });
    } else input.removeAttribute('aria-activedescendant');
  };
  const show = (next) => { groups = next; active = -1; draw(); };
  const close = () => { open = false; seq++; clearTimeout(timer); active = -1; draw(); };

  // Nothing typed yet: the coins opened last, and pages people often miss.
  const start = async () => {
    const mine = ++seq;
    const pages = START_PAGES.map((p) => allPages().find((x) => x.path === p)).filter(Boolean).map((page) => ({ page }));
    const recent = load('recentCoins', []);
    if (!recent.length) { show([{ label: 'Go to', items: pages }]); return; }
    const all = await markets().catch(() => []);
    if (mine !== seq || !open) return;
    const coins = recent.map((s) => all.find((c) => c.symbol === s)).filter(Boolean).map((coin) => ({ coin }));
    show([{ label: 'Opened last', items: coins }, { label: 'Go to', items: pages }]);
  };
  // Debounced, and only the newest query may draw: a slow answer for "BT"
  // used to land after the one for "BTC" and replace it.
  const query = () => {
    clearTimeout(timer);
    const q = input.value.trim();
    if (!q) { start(); return; }
    timer = setTimeout(async () => {
      const mine = ++seq;
      const found = await searchCoins(q).catch(() => []);
      if (mine !== seq || !open) return;
      const pages = findPages(q).slice(0, 3).map((page) => ({ page }));
      const coins = (Array.isArray(found) ? found : []).slice(0, MAX_COINS).map((coin) => ({ coin }));
      // a typed page name ("wallet") leads; anything else is a coin first
      const pageFirst = pages.length && pages[0].page.label.toLowerCase().startsWith(q.toLowerCase()) && !coins.some((c) => c.coin.symbol.toLowerCase() === q.toLowerCase());
      const parts = [{ label: 'Coins', items: coins }, { label: 'Pages', items: pages }];
      show(pageFirst ? parts.reverse() : parts);
    }, 140);
  };

  const go = (it) => {
    location.hash = it.page ? `#/${it.page.path}` : `#/coin/${encodeURIComponent(it.coin.symbol)}`;
    input.value = '';
    close();
    input.blur();
  };

  input.addEventListener('focus', () => { open = true; query(); });
  input.addEventListener('input', () => { open = true; query(); });
  input.addEventListener('keydown', (e) => {
    const n = flat().length;
    if (e.key === 'ArrowDown') { active = n ? (active + 1) % n : -1; draw(); e.preventDefault(); }
    if (e.key === 'ArrowUp') { active = n ? (active <= 0 ? n - 1 : active - 1) : -1; draw(); e.preventDefault(); }
    // Enter with nothing typed and nothing chosen does nothing, rather than opening the last coin
    if (e.key === 'Enter' && n && (active >= 0 || input.value.trim())) go(flat()[Math.max(0, active)]);
    if (e.key === 'Escape') { if (input.value) { input.value = ''; query(); } else { close(); input.blur(); } }
    if (e.key === 'Tab') close();
  });
  box.addEventListener('click', () => { input.value = ''; close(); });
  document.addEventListener('click', (e) => { if (!$('#search').contains(e.target)) close(); });
  document.addEventListener('keydown', (e) => {
    const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName || '') || document.activeElement?.isContentEditable;
    if ((e.key === '/' && !typing) || ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k')) { e.preventDefault(); input.focus(); input.select(); }
  });
}
