import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { buildSpyArchive } from '../src/services/buildArchive';
import { fetchSpyBundle } from '../src/services/marketData';
import { countDirectionalLevels } from '../src/analysis/levels';
import {
  isNyseTradingDay,
  pacificDateIso,
  predictionSessionDate,
  scheduledSlot,
} from '../src/utils/dates';

const REPORT_PATH = 'public/reports/latest.json';

async function main(): Promise<void> {
  const force = process.argv.includes('--force');
  const now = new Date();
  const target = predictionSessionDate(now);

  if (!force) {
    const slot = scheduledSlot(now);
    if (!slot) {
      console.log(`Skip: ${now.toISOString()} is outside the 5:30 AM and 4:30 PM Pacific windows.`);
      return;
    }
    const day = pacificDateIso(now);
    if (!isNyseTradingDay(day)) {
      console.log(`Skip: ${day} is not an NYSE trading day.`);
      return;
    }
    if (existsSync(REPORT_PATH)) {
      try {
        const existing = JSON.parse(readFileSync(REPORT_PATH, 'utf8')) as {
          generatedAt?: string;
          dailyAssessments?: Array<{ forecastDate?: string }>;
        };
        const age = now.getTime() - Date.parse(existing.generatedAt ?? '');
        if (
          existing.dailyAssessments?.[0]?.forecastDate === target &&
          age >= 0 &&
          age < 3 * 60 * 60 * 1000
        ) {
          console.log(`Skip: ${target} was published ${Math.round(age / 60000)} minutes ago.`);
          return;
        }
      } catch {
        // A corrupt snapshot is rewritten below.
      }
    }
    console.log(`Publishing the ${slot} report for ${target}.`);
  } else {
    console.log(`Forced publish for ${target}.`);
  }

  const bundle = await fetchSpyBundle();
  const archive = buildSpyArchive(bundle, now);
  const counts = countDirectionalLevels(archive.chartLevels, archive.referencePrice);
  if (counts.above !== 4 || counts.below !== 4) {
    throw new Error(`Expected 4 levels above and 4 below, got ${counts.above} and ${counts.below}.`);
  }

  mkdirSync(dirname(REPORT_PATH), { recursive: true });
  writeFileSync(REPORT_PATH, JSON.stringify(archive));
  const call = archive.dailyAssessments[0];
  console.log(
    `Wrote ${call.forecastDate} ${call.direction} (${call.confidence}%) ` +
      `from ${archive.candles.length} daily bars, ${archive.intraday5m.length} 5-minute bars, ` +
      `last ${archive.referencePrice.toFixed(2)}.`
  );
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
