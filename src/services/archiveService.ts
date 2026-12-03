import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  buildDailyAssessment,
  computePatternFrequencies,
  detectKeyLevels,
  detectPatterns,
  scoreAssessments,
  updateKeyLevelsIncrementally,
} from '../analysis/technicalAnalysis';
import {
  fetchIncrementalSpyCandles,
  fetchInitialSixMonthSpy,
  generateNextSimulatedCandle,
} from './yahooFinance';
import { Candle, DetectedPattern, SpyArchive } from '../types/trading';
import { nextTradingDay } from '../utils/dates';

const ARCHIVE_STORAGE_KEY = '@daily_trade_report/spy_archive_v1';
const ARCHIVE_VERSION = 1;

export async function loadSpyArchive(): Promise<SpyArchive | null> {
  try {
    const raw = await AsyncStorage.getItem(ARCHIVE_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as SpyArchive;
    if (parsed.version !== ARCHIVE_VERSION || !Array.isArray(parsed.candles)) {
      return null;
    }
    return refreshLatestForecast(parsed);
  } catch {
    return null;
  }
}

export async function saveSpyArchive(archive: SpyArchive): Promise<void> {
  await AsyncStorage.setItem(ARCHIVE_STORAGE_KEY, JSON.stringify(archive));
}

export async function clearSpyArchive(): Promise<void> {
  await AsyncStorage.removeItem(ARCHIVE_STORAGE_KEY);
}

/**
 * Rewrites only the latest saved assessment so the direction call is a forecast
 * for the next session. Archived candles, levels, and patterns are left as-is.
 */
function refreshLatestForecast(archive: SpyArchive): SpyArchive {
  if (archive.candles.length === 0) return archive;

  const prior = archive.dailyAssessments[0];
  const refreshed = buildDailyAssessment(
    archive.candles,
    archive.keyLevels,
    archive.patterns,
    prior?.isIncremental ?? false
  );
  const history = archive.dailyAssessments
    .filter((item) => item.date !== refreshed.date)
    .map((item) => ({
      ...item,
      forecastDate: item.forecastDate ?? nextTradingDay(item.date),
    }));

  return {
    ...archive,
    dailyAssessments: scoreAssessments([refreshed, ...history], archive.candles),
  };
}

/**
 * Runs the full 6-month baseline scan ONCE and stores it in the local archive.
 */
export async function runInitialSixMonthScan(): Promise<SpyArchive> {
  const { candles, dataSource } = await fetchInitialSixMonthSpy();
  const keyLevels = detectKeyLevels(candles);
  const patterns = detectPatterns(candles);
  const patternFrequencies = computePatternFrequencies(patterns);
  const initialAssessment = buildDailyAssessment(candles, keyLevels, patterns, false);

  const archive: SpyArchive = {
    version: ARCHIVE_VERSION,
    symbol: 'SPY',
    dataSource,
    initializedAt: new Date().toISOString(),
    baselineStartDate: candles[0].date,
    baselineEndDate: candles[candles.length - 1].date,
    lastUpdatedDate: candles[candles.length - 1].date,
    totalIncrementalUpdates: 0,
    candles,
    keyLevels,
    patterns,
    patternFrequencies,
    dailyAssessments: scoreAssessments([initialAssessment], candles),
  };

  await saveSpyArchive(archive);
  return archive;
}

/**
 * Appends one or more new trading days to the existing archive WITHOUT re-running
 * the full 6-month scan. Only the recent tail window is checked for newly formed patterns,
 * existing key levels are updated incrementally, and each new day is archived.
 */
export async function appendCandlesToArchive(
  archive: SpyArchive,
  newCandles: Candle[]
): Promise<{ archive: SpyArchive; addedCount: number }> {
  const strictlyNew = newCandles
    .filter((c) => c.date > archive.lastUpdatedDate)
    .sort((a, b) => a.date.localeCompare(b.date));

  if (strictlyNew.length === 0) {
    return { archive, addedCount: 0 };
  }

  let candles = [...archive.candles];
  let keyLevels = [...archive.keyLevels];
  let patterns = [...archive.patterns];
  let dailyAssessments = [...archive.dailyAssessments];

  for (const candle of strictlyNew) {
    candles.push(candle);
    keyLevels = updateKeyLevelsIncrementally(keyLevels, candle);

    // Only scan the recent ~45-day tail for newly completed patterns, preserving archived history
    const tailWindow = candles.slice(Math.max(0, candles.length - 45));
    const tailPatterns = detectPatterns(tailWindow);
    patterns = mergePatterns(patterns, tailPatterns);

    const assessment = buildDailyAssessment(candles, keyLevels, patterns, true);
    dailyAssessments = [assessment, ...dailyAssessments];
  }

  const updated: SpyArchive = {
    ...archive,
    lastUpdatedDate: candles[candles.length - 1].date,
    totalIncrementalUpdates: archive.totalIncrementalUpdates + strictlyNew.length,
    candles,
    keyLevels,
    patterns,
    patternFrequencies: computePatternFrequencies(patterns),
    dailyAssessments: scoreAssessments(dailyAssessments, candles),
  };

  await saveSpyArchive(updated);
  return { archive: updated, addedCount: strictlyNew.length };
}

export async function runIncrementalDailyUpdate(
  archive: SpyArchive
): Promise<{ archive: SpyArchive; addedCount: number }> {
  const { candles: fetchedNew } = await fetchIncrementalSpyCandles(archive.lastUpdatedDate);
  if (fetchedNew.length === 0) {
    return { archive, addedCount: 0 };
  }
  return appendCandlesToArchive(archive, fetchedNew);
}

/**
 * Lets the user test incremental daily archiving even on weekends/after-hours
 * when no new live SPY daily bar has printed yet.
 */
export async function simulateNextTradingDayUpdate(
  archive: SpyArchive
): Promise<{ archive: SpyArchive; addedCount: number }> {
  const lastCandle = archive.candles[archive.candles.length - 1];
  const nextCandle = generateNextSimulatedCandle(lastCandle);
  return appendCandlesToArchive(archive, [nextCandle]);
}

function mergePatterns(
  archived: DetectedPattern[],
  newlyDetected: DetectedPattern[]
): DetectedPattern[] {
  const merged = [...archived];
  for (const candidate of newlyDetected) {
    const exists = merged.some(
      (p) => p.type === candidate.type && p.endDate === candidate.endDate
    );
    if (!exists) {
      merged.push(candidate);
    }
  }
  return merged.sort((a, b) => b.endDate.localeCompare(a.endDate));
}
