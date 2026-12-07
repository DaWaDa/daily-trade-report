import { SpyArchive } from '../types/trading';
import { formatPacificStamp } from '../utils/dates';

function isArchive(value: unknown): value is SpyArchive {
  if (!value || typeof value !== 'object') return false;
  const record = value as Partial<SpyArchive>;
  return record.version === 2 && Array.isArray(record.candles) && Array.isArray(record.intraday5m);
}

/**
 * Resolve the snapshot next to the exported web app.
 * GitHub Pages serves the bundle under /daily-trade-report/_expo/, and the page
 * URL may or may not end in a slash.
 */
export function publishedReportUrl(pageUrl: string, scriptSrc: string | null): string {
  if (scriptSrc) {
    const scriptUrl = new URL(scriptSrc, pageUrl);
    const marker = '/_expo/';
    const index = scriptUrl.pathname.indexOf(marker);
    if (index >= 0) {
      return `${scriptUrl.origin}${scriptUrl.pathname.slice(0, index)}/reports/latest.json`;
    }
  }
  const page = new URL(pageUrl);
  const directory = page.pathname.endsWith('/') ? page.pathname : page.pathname.replace(/[^/]*$/, '');
  return `${page.origin}${directory}reports/latest.json`;
}

export function describeRefresh(
  source: 'live' | 'published' | 'saved' | 'offline',
  generatedAt: string
): string {
  const when = formatPacificStamp(generatedAt);
  if (source === 'live') return `Updated at ${when}`;
  if (source === 'published') {
    return `Updated at ${when}. Live quotes aren't available in the browser, so this is the published snapshot.`;
  }
  if (source === 'saved') return `Couldn't refresh. Showing the saved report from ${when}.`;
  return `Couldn't refresh. Showing offline sample data from ${when}.`;
}

/** Same-origin snapshot written by the scheduled report workflow. */
export async function fetchPublishedReport(): Promise<SpyArchive | null> {
  if (typeof document === 'undefined' || typeof fetch !== 'function') return null;
  try {
    const script = document.querySelector('script[src*="_expo"]');
    const scriptSrc = script instanceof HTMLScriptElement ? script.src : null;
    const url = `${publishedReportUrl(document.baseURI, scriptSrc)}?ts=${Date.now()}`;
    const response = await fetch(url, { cache: 'no-store' });
    if (!response.ok) return null;
    const json: unknown = await response.json();
    return isArchive(json) ? json : null;
  } catch {
    return null;
  }
}
