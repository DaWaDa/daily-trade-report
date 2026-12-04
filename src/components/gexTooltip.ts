/** Hit-testing and placement for the GEX bar tooltip. Pure so it can be unit tested. */

export function barIndexAt(x: number, padLeft: number, step: number, count: number): number | null {
  if (!(step > 0) || count <= 0 || !Number.isFinite(x)) return null;
  const index = Math.floor((x - padLeft) / step);
  if (index < 0 || index >= count) return null;
  return index;
}

export function tooltipOrigin(input: {
  barCenter: number;
  barTop: number;
  barBottom: number;
  positive: boolean;
  tipWidth: number;
  tipHeight: number;
  chartWidth: number;
  chartHeight: number;
}): { left: number; top: number } {
  const margin = 4;
  const gap = 6;
  const maxLeft = Math.max(margin, input.chartWidth - input.tipWidth - margin);
  const left = clamp(input.barCenter - input.tipWidth / 2, margin, maxLeft);
  const above = input.barTop - input.tipHeight - gap;
  const below = input.barBottom + gap;
  let top = input.positive ? above : below;
  if (top < margin) top = below;
  if (top + input.tipHeight > input.chartHeight - margin) top = above;
  const maxTop = Math.max(margin, input.chartHeight - input.tipHeight - margin);
  top = clamp(top, margin, maxTop);
  return { left, top };
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(value, max));
}
