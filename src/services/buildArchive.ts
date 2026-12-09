import {
  buildDailyAssessment,
  computePatternFrequencies,
  detectPatterns,
  scoreAssessments,
} from '../analysis/technicalAnalysis';
import { buildChartLevels, type NamedPrice, sanitizeBars } from '../analysis/levels';
import { DailyAssessment, IntradayBar, SpyArchive } from '../types/trading';
import { buildOptionsPositioning, optionsBiasAdjustment } from '../analysis/greeks';
import { isRegularSessionClosed, pacificDateIso, predictionSessionDate } from '../utils/dates';
import { premarketRange } from '../utils/intraday';
import type { MarketBundle } from './marketData';

const ARCHIVE_VERSION = 2;

function uniqueDates(bars: IntradayBar[]): string[] {
  const dates: string[] = [];
  for (const bar of bars) {
    if (dates[dates.length - 1] !== bar.date) dates.push(bar.date);
  }
  return dates;
}

function keepDates(bars: IntradayBar[], dates: Set<string>): IntradayBar[] {
  return bars.filter((bar) => dates.has(bar.date));
}

function referencesFor(bundle: MarketBundle, target: string, intraday: IntradayBar[]): NamedPrice[] {
  const prior = [...bundle.daily].reverse().find((candle) => candle.date < target);
  const refs: NamedPrice[] = [];
  if (prior) {
    refs.push({ price: prior.high, label: 'PDH' });
    refs.push({ price: prior.low, label: 'PDL' });
    refs.push({ price: prior.close, label: 'PDC' });
  }
  const premarketDate = intraday.some((bar) => bar.date === target)
    ? target
    : intraday[intraday.length - 1]?.date;
  if (premarketDate) {
    const range = premarketRange(intraday, premarketDate);
    if (range) {
      refs.push({ price: range.high, label: 'PMH' });
      refs.push({ price: range.low, label: 'PML' });
    }
  }
  return refs;
}

function historicalForecasts(
  daily: MarketBundle['daily'],
  patterns: ReturnType<typeof detectPatterns>,
  levels: SpyArchive['chartLevels'],
  target: string
): DailyAssessment[] {
  const sessions = daily.filter((candle) => candle.date < target).slice(-8);
  const history: DailyAssessment[] = [];
  for (const session of sessions) {
    const basis = daily.filter((candle) => candle.date < session.date);
    if (basis.length < 20) continue;
    history.push(
      buildDailyAssessment(
        basis,
        levels,
        patterns.filter((pattern) => pattern.endDate < session.date),
        true,
        session.date
      )
    );
  }
  return history;
}

export function buildSpyArchive(
  bundle: MarketBundle,
  now: Date,
  options?: { initializedAt?: string; generatedAt?: string }
): SpyArchive {
  const daily = [...bundle.daily].sort((a, b) => a.date.localeCompare(b.date));
  const seen = (bars: IntradayBar[]) => {
    const upToNow = bars.filter((bar) => bar.time <= now.getTime());
    return upToNow.length > 0 ? upToNow : bars.slice(-30);
  };
  const hourlyAll = sanitizeBars(seen([...bundle.hourly].sort((a, b) => a.time - b.time)));
  const intradayAll = sanitizeBars(seen([...bundle.intraday5m].sort((a, b) => a.time - b.time)));
  const target = predictionSessionDate(now);

  const hourlyDates = new Set(uniqueDates(hourlyAll).slice(-10));
  const intradayDates = new Set(uniqueDates(intradayAll).slice(-4));
  const hourly = keepDates(hourlyAll, hourlyDates);
  const intraday5m = keepDates(intradayAll, intradayDates);

  const lastPrint = intraday5m[intraday5m.length - 1]?.close ?? daily[daily.length - 1]?.close ?? 0;
  const chartLevels = buildChartLevels({
    hourly: hourly.length > 0 ? hourly : hourlyAll,
    lastPrice: lastPrint,
    references: referencesFor({ ...bundle, daily }, target, intraday5m.length > 0 ? intraday5m : intradayAll),
  });

  const patternCandles = daily.filter(
    (candle) => candle.date < target || isRegularSessionClosed(candle.date, now)
  );
  const patterns = detectPatterns(patternCandles);
  const basis = daily.filter((candle) => candle.date < target);
  const basisCandles = basis.length > 0 ? basis : daily.slice(0, Math.min(60, daily.length));
  const positioning = bundle.optionChain
    ? buildOptionsPositioning({
        contracts: bundle.optionChain.contracts,
        spot: lastPrint,
        now,
        rate: bundle.optionChain.rate,
        dividendYield: bundle.optionChain.dividendYield,
        todayEt: pacificDateIso(now),
      })
    : null;
  const regimeBook = positioning?.aggregate ?? positioning?.nearest ?? null;
  const current = buildDailyAssessment(
    basisCandles,
    chartLevels,
    patterns.filter((pattern) => pattern.endDate < target),
    false,
    target,
    positioning
      ? { adjustment: optionsBiasAdjustment(lastPrint, regimeBook), narrative: positioning.narrative }
      : undefined
  );
  const history = historicalForecasts(daily, patterns, chartLevels, target).reverse();

  return {
    version: ARCHIVE_VERSION,
    symbol: 'SPY',
    dataSource: bundle.dataSource,
    initializedAt: options?.initializedAt ?? now.toISOString(),
    generatedAt: options?.generatedAt ?? now.toISOString(),
    referencePrice: lastPrint,
    baselineStartDate: daily[0]?.date ?? target,
    baselineEndDate: daily[daily.length - 1]?.date ?? target,
    lastUpdatedDate: daily[daily.length - 1]?.date ?? target,
    totalIncrementalUpdates: 0,
    candles: daily,
    hourly,
    intraday5m,
    chartLevels,
    keyLevels: chartLevels,
    optionChain: bundle.optionChain ?? null,
    options: positioning,
    marketBriefing: bundle.marketBriefing ?? null,
    vixClose: bundle.vixClose ?? null,
    patterns,
    patternFrequencies: computePatternFrequencies(patterns),
    dailyAssessments: scoreAssessments([current, ...history], daily, now),
  };
}

export function retargetArchive(archive: SpyArchive, now: Date): SpyArchive {
  return buildSpyArchive(
    {
      daily: archive.candles,
      hourly: archive.hourly ?? [],
      intraday5m: archive.intraday5m ?? [],
      dataSource: archive.dataSource,
      optionChain: archive.optionChain ?? null,
      marketBriefing: archive.marketBriefing ?? null,
      vixClose: archive.vixClose ?? null,
    },
    now,
    { initializedAt: archive.initializedAt, generatedAt: archive.generatedAt }
  );
}
