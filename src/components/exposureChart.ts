/** Geometry for the split call/put exposure ladders. Pure so it can be unit tested. */

export const RANGE_CHOICES = [0.02, 0.05, 0.08, 0.1, 0.15] as const;

export interface ExposurePlot {
  width: number;
  height: number;
  padTop: number;
  padBottom: number;
  plotLeft: number;
  plotRight: number;
  rowHeight: number;
  min: number;
  max: number;
}

export function formatRange(range: number): string {
  return `±${Math.round(range * 100)}%`;
}

export function strikesInRange<T extends { strike: number }>(rows: T[], spot: number, range: number): T[] {
  if (!(spot > 0)) return [];
  return rows.filter((row) => Math.abs(row.strike - spot) / spot <= range + 1e-9);
}

export function nearestStrikeIndex(strikes: number[], spot: number): number {
  let best = 0;
  let bestDistance = Number.POSITIVE_INFINITY;
  strikes.forEach((strike, index) => {
    const distance = Math.abs(strike - spot);
    if (distance < bestDistance) {
      best = index;
      bestDistance = distance;
    }
  });
  return best;
}

export function labeledStrikes(strikes: number[]): number[] {
  return strikes.filter((strike) => Number.isInteger(strike) && strike % 5 === 0);
}

/** Put exposure is drawn to the left. A positive stored put value is shown negative so it sits on that side. */
export function chartSides(call: number, put: number): { call: number; put: number; net: number } {
  const putSide = put > 0 ? -put : put;
  return { call, put: putSide, net: call + putSide };
}

export function niceStep(span: number): number {
  if (!(span > 0) || !Number.isFinite(span)) return 1;
  const exponent = Math.floor(Math.log10(span));
  const base = 10 ** exponent;
  const fraction = span / base;
  const nice = fraction <= 1 ? 1 : fraction <= 2 ? 2 : fraction <= 2.5 ? 2.5 : fraction <= 5 ? 5 : 10;
  return nice * base;
}

export function niceTicks(min: number, max: number): number[] {
  const span = Math.max(max - min, 1);
  let step = niceStep(span / 4);
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const start = Math.floor(min / step) * step;
    const end = Math.ceil(max / step) * step;
    const count = Math.round((end - start) / step) + 1;
    if (count <= 6) break;
    step = niceStep(step * 2.01);
  }
  const start = Math.floor(min / step) * step;
  const end = Math.ceil(max / step) * step;
  const ticks: number[] = [];
  for (let index = 0; index <= 8; index += 1) {
    const value = Math.round((start + index * step) / step) * step;
    const snapped = Object.is(value, -0) ? 0 : value;
    if (ticks.length > 0 && snapped <= ticks[ticks.length - 1] + step * 1e-6) continue;
    ticks.push(Math.abs(snapped) < step * 1e-6 ? 0 : snapped);
    if (snapped >= end - step * 0.01) break;
  }
  return ticks.length >= 2 ? ticks : [min, max];
}

export function exposureDomain(rows: Array<{ call: number; put: number; net: number }>): { min: number; max: number; ticks: number[] } {
  let low = 0;
  let high = 0;
  for (const row of rows) {
    low = Math.min(low, row.put, row.net, row.call);
    high = Math.max(high, row.call, row.net, row.put);
  }
  if (low === 0 && high === 0) {
    low = -1;
    high = 1;
  }
  const pad = (high - low) * 0.08;
  const ticks = niceTicks(low - pad, high + pad);
  return { min: ticks[0], max: ticks[ticks.length - 1], ticks };
}

export function exposurePlot(count: number, width: number, rowHeight: number, domain: { min: number; max: number }): ExposurePlot {
  const plotLeft = 36;
  return {
    width,
    height: 20 + Math.max(count, 1) * rowHeight + 8,
    padTop: 20,
    padBottom: 8,
    plotLeft,
    plotRight: Math.max(plotLeft + 48, width - 8),
    rowHeight,
    min: domain.min,
    max: domain.max,
  };
}

export function xFor(plot: ExposurePlot, value: number): number {
  const span = plot.max - plot.min || 1;
  return plot.plotLeft + ((value - plot.min) / span) * (plot.plotRight - plot.plotLeft);
}

/** index 0 is the lowest strike and is drawn at the bottom. */
export function rowCenterY(plot: ExposurePlot, indexFromBottom: number, count: number): number {
  const fromTop = Math.max(count, 1) - 1 - indexFromBottom;
  return plot.padTop + fromTop * plot.rowHeight + plot.rowHeight / 2;
}

export function indexAtY(y: number, plot: ExposurePlot, count: number): number | null {
  if (count <= 0 || !Number.isFinite(y)) return null;
  const fromTop = Math.floor((y - plot.padTop) / plot.rowHeight);
  if (fromTop < 0 || fromTop >= count) return null;
  return count - 1 - fromTop;
}

export function yForPrice(plot: ExposurePlot, strikes: number[], price: number): number | null {
  const count = strikes.length;
  if (count === 0 || !Number.isFinite(price)) return null;
  if (price < strikes[0] || price > strikes[count - 1]) return null;
  if (count === 1) return rowCenterY(plot, 0, 1);
  for (let index = 0; index < count - 1; index += 1) {
    const lower = strikes[index];
    const upper = strikes[index + 1];
    if (price < lower || price > upper) continue;
    const span = upper - lower;
    const t = span === 0 ? 0 : (price - lower) / span;
    const y0 = rowCenterY(plot, index, count);
    const y1 = rowCenterY(plot, index + 1, count);
    return y0 + t * (y1 - y0);
  }
  return null;
}

export function splitBar(
  plot: ExposurePlot,
  y: number,
  call: number,
  put: number,
  net: number
): {
  call: { x: number; y: number; width: number; height: number };
  put: { x: number; y: number; width: number; height: number };
  dot: { cx: number; cy: number };
} {
  const zero = xFor(plot, 0);
  const height = Math.max(1.2, plot.rowHeight * 0.72);
  const top = y - height / 2;
  const callEdge = xFor(plot, call);
  const putEdge = xFor(plot, put);
  return {
    call: { x: Math.min(zero, callEdge), y: top, width: Math.abs(callEdge - zero), height },
    put: { x: Math.min(zero, putEdge), y: top, width: Math.abs(putEdge - zero), height },
    dot: { cx: xFor(plot, net), cy: y },
  };
}

export function axisMoney(value: number): string {
  if (!Number.isFinite(value) || Math.abs(value) < 1) return '$0';
  const sign = value < 0 ? '−' : '';
  const abs = Math.abs(value);
  const scaled = abs >= 1e9 ? abs / 1e9 : abs >= 1e6 ? abs / 1e6 : abs >= 1e3 ? abs / 1e3 : abs;
  const suffix = abs >= 1e9 ? 'B' : abs >= 1e6 ? 'M' : abs >= 1e3 ? 'K' : '';
  const digits = suffix === '' ? 0 : scaled >= 10 ? 0 : 1;
  const text = scaled.toFixed(digits).replace(/\.0$/, '');
  return `${sign}$${text}${suffix}`;
}

export function formatCount(value: number): string {
  const abs = Math.abs(value);
  if (abs >= 1000) {
    const scaled = abs / 1000;
    const digits = scaled >= 10 ? 1 : 1;
    return `${scaled.toFixed(digits).replace(/\.0$/, '')}k`;
  }
  return String(Math.round(abs));
}
