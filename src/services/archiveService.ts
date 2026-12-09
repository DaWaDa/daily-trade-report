import { SpyArchive } from '../types/trading';
import { buildSpyArchive, retargetArchive } from './buildArchive';
import { buildSimulatedBundle, generateNextSimulatedCandle, synthesizeIntraday } from './fallbackData';
import { getItem, removeItem, setItem } from './kv';
import { fetchSpyBundle, type MarketBundle } from './marketData';
import { describeRefresh, fetchPublishedReport } from './publishedReport';

const ARCHIVE_STORAGE_KEY = '@daily_trade_report/spy_archive_v2';
const ARCHIVE_VERSION = 2;

export { retargetArchive };

function isArchive(value: unknown): value is SpyArchive {
  if (!value || typeof value !== 'object') return false;
  const record = value as Partial<SpyArchive>;
  return (
    record.version === ARCHIVE_VERSION &&
    Array.isArray(record.candles) &&
    Array.isArray(record.hourly) &&
    Array.isArray(record.intraday5m) &&
    Array.isArray(record.chartLevels)
  );
}

export async function loadSpyArchive(): Promise<SpyArchive | null> {
  try {
    const raw = await getItem(ARCHIVE_STORAGE_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    return isArchive(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

export async function saveSpyArchive(archive: SpyArchive): Promise<void> {
  try {
    await setItem(ARCHIVE_STORAGE_KEY, JSON.stringify(archive));
  } catch {
    // Persistence is best-effort. A storage failure must not block the report.
  }
}

export async function clearSpyArchive(): Promise<void> {
  try {
    await removeItem(ARCHIVE_STORAGE_KEY);
  } catch {
    // Same as save: the next load rebuilds the report either way.
  }
}

function newerArchive(published: SpyArchive | null, cached: SpyArchive | null): SpyArchive | null {
  if (published && cached) {
    const publishedAt = Date.parse(published.generatedAt);
    const cachedAt = Date.parse(cached.generatedAt);
    return publishedAt >= cachedAt ? published : cached;
  }
  return published ?? cached;
}

export async function loadReport(now: Date = new Date()): Promise<{ archive: SpyArchive; message: string }> {
  try {
    const live = await fetchSpyBundle();
    const archive = buildSpyArchive(live, now);
    await saveSpyArchive(archive);
    return { archive, message: describeRefresh('live', archive.generatedAt) };
  } catch {
    // Yahoo does not send CORS headers, so the public Pages app cannot recompute
    // quotes in the browser. Reload the published snapshot instead of a secret.
  }

  const cached = await loadSpyArchive();
  const published = await fetchPublishedReport();
  const seed = newerArchive(published, cached);
  if (seed) {
    const archive = retargetArchive(seed, now);
    await saveSpyArchive(archive);
    const source = published && seed === published ? 'published' : 'saved';
    return { archive, message: describeRefresh(source, seed.generatedAt) };
  }

  const archive = buildSpyArchive(buildSimulatedBundle(now), now);
  await saveSpyArchive(archive);
  return { archive, message: describeRefresh('offline', archive.generatedAt) };
}

export async function simulateNextTradingDayUpdate(
  archive: SpyArchive
): Promise<{ archive: SpyArchive; addedCount: number }> {
  const last = archive.candles[archive.candles.length - 1];
  const next = generateNextSimulatedCandle(last);
  const synth = synthesizeIntraday([next], 1);
  const bundle: MarketBundle = {
    daily: [...archive.candles, next],
    hourly: [...(archive.hourly ?? []), ...synth.hourly],
    intraday5m: [...(archive.intraday5m ?? []), ...synth.intraday5m],
    dataSource: archive.dataSource,
    optionChain: archive.optionChain ?? null,
    marketBriefing: archive.marketBriefing ?? null,
    vixClose: archive.vixClose ?? null,
  };
  const updated = buildSpyArchive(bundle, new Date(), {
    initializedAt: archive.initializedAt,
    generatedAt: new Date().toISOString(),
  });
  await saveSpyArchive(updated);
  return { archive: updated, addedCount: 1 };
}
