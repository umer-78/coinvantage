// What the Markets page shows of the coin list: its quick views, sorting and
// the one-line reading of the day. Pure, so it is tested under Node
// (tests/marketview.test.mjs).

/** A coin has to trade at least this much a day to count as a mover: a thin coin can jump 40% on one order. */
export const MOVER_VOLUME = 5e6;

export const VIEWS = [
  { id: 'all', label: 'All coins' },
  { id: 'watch', label: 'Watchlist' },
  { id: 'up', label: 'Rising' },
  { id: 'down', label: 'Falling' },
  { id: 'active', label: 'Most traded' },
];

const num = (v) => (Number.isFinite(v) ? v : null);

/** The coins a quick view holds, in its own order (the full list keeps the market's). */
export function viewRows(rows, view, { watch = [], stable = () => false } = {}) {
  const list = rows || [];
  if (view === 'watch') return list.filter((r) => watch.includes(r.symbol));
  if (view === 'up' || view === 'down') {
    const sign = view === 'up' ? 1 : -1;
    return list
      .filter((r) => num(r.change24h) !== null && r.change24h * sign > 0 && r.volume24h > MOVER_VOLUME && !stable(r.symbol))
      .sort((a, b) => (b.change24h - a.change24h) * sign);
  }
  if (view === 'active') return list.filter((r) => r.volume24h > 0 && !stable(r.symbol)).sort((a, b) => b.volume24h - a.volume24h);
  return list;
}

/** Words typed in the filter box, matched on the name and the ticker. */
export function filterRows(rows, text) {
  const f = String(text || '').trim().toLowerCase();
  return f ? rows.filter((r) => r.symbol.toLowerCase().includes(f) || r.name.toLowerCase().includes(f)) : rows;
}

/** Sorted by a column; a coin with no reading in it goes last either way. */
export function sortRows(rows, key, dir = 1) {
  const text = key === 'name';
  const up = key === 'rank' || text ? dir : -dir;
  return [...rows].sort((a, b) => {
    const x = text ? a.name : num(a[key]), y = text ? b.name : num(b[key]);
    if (x === null || y === null) return (x === null) - (y === null);
    return (text ? x.localeCompare(y) : x - y) * up;
  });
}

/** How many of the largest coins rose in the last 24 hours. */
export function marketBreadth(rows, { size = 100, stable = () => false } = {}) {
  const top = (rows || []).filter((r) => !stable(r.symbol) && num(r.change24h) !== null).slice(0, size);
  const rose = top.filter((r) => r.change24h > 0).length;
  return { total: top.length, rose, fell: top.filter((r) => r.change24h < 0).length, pct: top.length ? (rose / top.length) * 100 : null };
}
