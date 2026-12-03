import assert from 'node:assert/strict';
import { test } from 'node:test';
import { publishedReportUrl } from './publishedReport';

test('the published report sits next to the GitHub Pages bundle', () => {
  const page = 'https://dawada.github.io/daily-trade-report/';
  const script =
    'https://dawada.github.io/daily-trade-report/_expo/static/js/web/index-abc.js';
  assert.equal(
    publishedReportUrl(page, script),
    'https://dawada.github.io/daily-trade-report/reports/latest.json'
  );
  assert.equal(
    publishedReportUrl('https://dawada.github.io/daily-trade-report', script),
    'https://dawada.github.io/daily-trade-report/reports/latest.json'
  );
});

test('a local page without the export bundle uses the page directory', () => {
  assert.equal(
    publishedReportUrl('http://localhost:8081/', null),
    'http://localhost:8081/reports/latest.json'
  );
  assert.equal(
    publishedReportUrl('http://localhost:4173/daily-trade-report/index.html', null),
    'http://localhost:4173/daily-trade-report/reports/latest.json'
  );
});
