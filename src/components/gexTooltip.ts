/** Hit-testing and placement for the horizontal GEX ladder. Pure so it can be unit tested. */

export interface GexLadder {
  width: number;
  height: number;
  rowHeight: number;
  padTop: number;
  padBottom: number;
  labelWidth: number;
  gutter: number;
  plotLeft: number;
  plotRight: number;
  zeroX: number;
}

export function gexLadder(
  count: number,
  width: number,
  rowHeight: number,
  options?: { padTop?: number; padBottom?: number; labelWidth?: number; gutter?: number }
): GexLadder {
  const padTop = options?.padTop ?? 8;
  const padBottom = options?.padBottom ?? 8;
  const labelWidth = options?.labelWidth ?? 48;
  const gutter = options?.gutter ?? 74;
  const plotLeft = labelWidth;
  const plotRight = Math.max(plotLeft + 2, width - gutter);
  return {
    width,
    height: padTop + Math.max(0, count) * rowHeight + padBottom,
    rowHeight,
    padTop,
    padBottom,
    labelWidth,
    gutter,
    plotLeft,
    plotRight,
    zeroX: plotLeft + (plotRight - plotLeft) / 2,
  };
}

/** indexFromBottom 0 is the lowest strike and is drawn at the bottom. */
export function rowTop(ladder: GexLadder, indexFromBottom: number, count: number): number {
  const fromTop = count - 1 - indexFromBottom;
  return ladder.padTop + fromTop * ladder.rowHeight;
}

export function barIndexAt(position: number, pad: number, step: number, count: number): number | null {
  if (!(step > 0) || count <= 0 || !Number.isFinite(position)) return null;
  const index = Math.floor((position - pad) / step);
  if (index < 0 || index >= count) return null;
  return index;
}

/** Data index, with 0 at the bottom of the ladder. */
export function ladderIndexAt(y: number, ladder: GexLadder, count: number): number | null {
  const fromTop = barIndexAt(y, ladder.padTop, ladder.rowHeight, count);
  if (fromTop === null) return null;
  return count - 1 - fromTop;
}

export function yForStrike(ladder: GexLadder, strikesAsc: number[], price: number): number | null {
  const count = strikesAsc.length;
  if (count === 0 || !Number.isFinite(price)) return null;
  const low = strikesAsc[0];
  const high = strikesAsc[count - 1];
  if (price < low || price > high) return null;
  const center = (index: number) => rowTop(ladder, index, count) + ladder.rowHeight / 2;
  if (count === 1) return center(0);
  for (let i = 0; i < count - 1; i += 1) {
    const lower = strikesAsc[i];
    const upper = strikesAsc[i + 1];
    if (price < lower || price > upper) continue;
    const span = upper - lower;
    const t = span === 0 ? 0 : (price - lower) / span;
    return center(i) + t * (center(i + 1) - center(i));
  }
  return null;
}

export function barBox(
  ladder: GexLadder,
  indexFromBottom: number,
  count: number,
  netGex: number,
  peak: number
): { x: number; y: number; width: number; height: number } {
  const reach = Math.max(0, (ladder.plotRight - ladder.plotLeft) / 2 - 1);
  const span = peak > 0 ? Math.min(1, Math.abs(netGex) / peak) : 0;
  const width = span === 0 ? 0 : Math.max(1.5, span * reach);
  const height = Math.max(6, ladder.rowHeight * 0.62);
  const y = rowTop(ladder, indexFromBottom, count) + (ladder.rowHeight - height) / 2;
  if (netGex >= 0) return { x: ladder.zeroX, y, width, height };
  return { x: ladder.zeroX - width, y, width, height };
}

export function splitPriceMarkers<T extends { price: number }>(
  markers: T[],
  low: number,
  high: number
): { above: T[]; inside: T[]; below: T[] } {
  return {
    above: markers.filter((marker) => marker.price > high).sort((a, b) => b.price - a.price),
    inside: markers.filter((marker) => marker.price >= low && marker.price <= high),
    below: markers.filter((marker) => marker.price < low).sort((a, b) => b.price - a.price),
  };
}

export function tooltipOrigin(input: {
  rowCenter: number;
  zeroX: number;
  positive: boolean;
  tipWidth: number;
  tipHeight: number;
  chartWidth: number;
  chartHeight: number;
}): { left: number; top: number } {
  const margin = 8;
  const gap = 8;
  const maxLeft = Math.max(margin, input.chartWidth - input.tipWidth - margin);
  const preferred = input.positive ? input.zeroX - input.tipWidth - gap : input.zeroX + gap;
  const left = clamp(preferred, margin, maxLeft);
  const maxTop = Math.max(margin, input.chartHeight - input.tipHeight - margin);
  const top = clamp(input.rowCenter - input.tipHeight / 2, margin, maxTop);
  return { left, top };
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(value, max));
}
