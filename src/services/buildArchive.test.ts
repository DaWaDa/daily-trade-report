import assert from 'node:assert/strict';
import { test } from 'node:test';
import { countDirectionalLevels } from '../analysis/levels';
import { predictionSessionDate } from '../utils/dates';
import { buildSpyArchive } from './buildArchive';
import { buildSimulatedBundle } from './fallbackData';

test('a simulated report follows the Pacific clock and draws four levels each side', () => {
  const morning = new Date(Date.UTC(2026, 0, 5, 13, 30));
  const morningArchive = buildSpyArchive(buildSimulatedBundle(morning), morning);
  assert.equal(morningArchive.dailyAssessments[0].forecastDate, '2026-01-05');
  assert.equal(morningArchive.dailyAssessments[0].forecastDate, predictionSessionDate(morning));
  const morningCounts = countDirectionalLevels(morningArchive.chartLevels, morningArchive.referencePrice);
  assert.equal(morningCounts.above, 4);
  assert.equal(morningCounts.below, 4);
  assert.equal(morningArchive.intraday5m.length > 0, true);

  const afterClose = new Date(Date.UTC(2026, 0, 6, 0, 30));
  const rolled = buildSpyArchive(buildSimulatedBundle(afterClose), afterClose);
  assert.equal(rolled.dailyAssessments[0].forecastDate, '2026-01-06');
  const rolledCounts = countDirectionalLevels(rolled.chartLevels, rolled.referencePrice);
  assert.equal(rolledCounts.above, 4);
  assert.equal(rolledCounts.below, 4);
});
