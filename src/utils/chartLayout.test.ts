import assert from 'node:assert/strict';
import { test } from 'node:test';
import { separateLabelYs } from './chartLayout';

test('overlapping label baselines are separated by the minimum gap', () => {
  const placed = separateLabelYs([100, 103, 104, 160], 14, 10, 200);
  assert.deepEqual(placed, [100, 114, 128, 160]);
  for (let i = 1; i < placed.length; i += 1) {
    assert.ok(placed[i] - placed[i - 1] >= 14);
  }
});

test('a cluster near the bottom stays inside the plot', () => {
  const placed = separateLabelYs([190, 192, 194], 14, 10, 200);
  assert.ok(Math.max(...placed) <= 200);
  assert.ok(Math.min(...placed) >= 10);
  const sorted = [...placed].sort((a, b) => a - b);
  assert.ok(sorted[1] - sorted[0] >= 14);
  assert.ok(sorted[2] - sorted[1] >= 14);
});
