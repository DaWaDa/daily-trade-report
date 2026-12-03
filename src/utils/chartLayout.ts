/** Push label baselines apart so price tags do not sit on top of each other. */
export function separateLabelYs(
  ys: number[],
  minGap: number,
  minY: number,
  maxY: number
): number[] {
  if (ys.length === 0) return [];
  const indexed = ys.map((y, index) => ({ y, index })).sort((a, b) => a.y - b.y);
  const placed: number[] = [];
  for (const item of indexed) {
    const previous = placed.length > 0 ? placed[placed.length - 1] : null;
    placed.push(previous !== null && item.y - previous < minGap ? previous + minGap : item.y);
  }

  const overflow = placed[placed.length - 1] - maxY;
  if (overflow > 0) {
    for (let i = 0; i < placed.length; i += 1) placed[i] -= overflow;
  }
  if (placed[0] < minY) {
    const shift = minY - placed[0];
    for (let i = 0; i < placed.length; i += 1) placed[i] += shift;
  }

  const result = new Array<number>(ys.length);
  indexed.forEach((item, order) => {
    result[item.index] = placed[order];
  });
  return result;
}
