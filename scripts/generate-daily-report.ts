import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { buildSpyArchive } from '../src/services/buildArchive';
import { fetchSpyBundle } from '../src/services/marketData';
import { countDirectionalLevels } from '../src/analysis/levels';
import {
  predictionSessionDate,
  publishDecision,
} from '../src/utils/dates';

const REPORT_PATH = 'public/reports/latest.json';

async function main(): Promise<void> {
  const force = process.argv.includes('--force');
  const now = new Date();
  const target = predictionSessionDate(now);

  if (!force) {
    let existing: { forecastDate?: string; generatedAt?: string } | null = null;
    if (existsSync(REPORT_PATH)) {
      try {
        const parsed = JSON.parse(readFileSync(REPORT_PATH, 'utf8')) as {
          generatedAt?: string;
          dailyAssessments?: Array<{ forecastDate?: string }>;
        };
        existing = {
          forecastDate: parsed.dailyAssessments?.[0]?.forecastDate,
          generatedAt: parsed.generatedAt,
        };
      } catch {
        existing = null;
      }
    }
    const reason = publishDecision(now, existing);
    if (!reason) {
      console.log(`Skip: ${now.toISOString()} does not need a new ${target} snapshot.`);
      return;
    }
    console.log(`Publishing the ${reason} report for ${target}.`);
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
