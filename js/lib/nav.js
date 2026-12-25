// The app's pages: how the menu groups them, what each one is for in a few
// words, and how the search box finds one. Pure data and functions, so it is
// tested under Node (tests/nav.test.mjs).

/** The menu, in three groups: the market, what the app reads in it, and what is yours. */
export const GROUPS = [
  { label: 'Market', pages: [
    { path: '', label: 'Markets', icon: 'markets', about: 'Live prices, movers and a heatmap', words: 'home prices coins heatmap gainers losers fear greed' },
    { path: 'news', label: 'News', icon: 'news', about: 'Headlines from five crypto outlets', words: 'headlines articles' },
    { path: 'compare', label: 'Compare', icon: 'compare', about: 'Up to six coins on one chart', words: 'versus vs correlation volatility performance' },
    { path: 'exchanges', label: 'Exchanges', icon: 'exchanges', about: 'One coin priced on ten exchanges', words: 'spread arbitrage venue binance coinbase kraken' },
    { path: 'futures', label: 'Futures', icon: 'futures', about: 'Funding, open interest and liquidations', words: 'derivatives perpetual funding long short leverage' },
  ] },
  { label: 'AI readings', pages: [
    { path: 'advice', label: 'Market scan', icon: 'bolt', short: 'Scan', about: 'What every chart is doing right now', words: 'advice signals levels' },
    { path: 'scanner', label: 'Scanner', icon: 'scanner', about: 'Coins ranked by how far indicators lean', words: 'rank oversold overbought rsi filter' },
    { path: 'ai', label: 'Assistant', icon: 'ai', short: 'Ask', about: 'Ask about a coin or a trading term', words: 'chat question ask help explain' },
    { path: 'learn', label: 'AI learning', icon: 'learn', short: 'Learning', about: 'How the AI grades its own readings', words: 'tested accuracy method how' },
    { path: 'track', label: 'Track record', icon: 'record', short: 'Record', about: 'Every logged signal, scored in public', words: 'results proof accuracy hit rate' },
  ] },
  { label: 'Yours', pages: [
    { path: 'trader', label: 'Trading', icon: 'forecast', about: 'Demo trades, your real trades and the AI trader', words: 'paper demo simulator trades robot bot' },
    { path: 'wallet', label: 'Wallet', icon: 'wallet', about: 'Holdings, profit and watched addresses', words: 'portfolio holdings balance profit loss' },
    { path: 'alerts', label: 'Alerts', icon: 'alerts', about: 'Get told when a price is reached', words: 'notification price telegram email' },
    { path: 'tools', label: 'Tools', icon: 'calc', about: 'Converter, regular buying and position size', words: 'calculator convert dca stop loss risk size' },
    { path: 'premium', label: 'Premium', icon: 'star', about: 'Alerts while the site is closed, and more', words: 'upgrade plan pay' },
  ] },
];

export const ADMIN_PAGE = { path: 'admin', label: 'Admin', icon: 'chip', about: 'Site settings and users', words: '' };

/** The four a phone keeps in reach, beside "More". */
export const MOBILE = ['', 'advice', 'trader', 'wallet'];

export const allPages = () => GROUPS.flatMap((g) => g.pages);
export const pageAt = (path) => allPages().find((p) => p.path === path) || null;

const norm = (s) => String(s || '').toLowerCase().replace(/[^\p{L}\p{N} ]+/gu, ' ').trim();

/**
 * Pages that answer a typed query, best first: a name that starts with it, a
 * word of the name, then the words people use for what the page does.
 */
export function findPages(query, pages = allPages()) {
  const q = norm(query);
  if (!q) return [];
  const score = (p) => {
    const name = norm(p.label);
    if (name === q) return 4;
    if (name.startsWith(q)) return 3;
    if (name.split(' ').some((w) => w.startsWith(q))) return 2;
    return q.length > 1 && norm(p.words).split(' ').some((w) => w.startsWith(q)) ? 1 : 0;
  };
  return pages.map((p) => [score(p), p]).filter(([s]) => s > 0).sort((a, b) => b[0] - a[0]).map(([, p]) => p);
}

/** The coins opened last, newest first, each once. */
export function rememberCoin(list, symbol, keep = 6) {
  const sym = String(symbol || '').toUpperCase();
  if (!/^[\p{L}\p{N}_]{1,20}$/u.test(sym)) return (list || []).slice(0, keep);
  return [sym, ...(list || []).filter((s) => s !== sym)].slice(0, keep);
}
