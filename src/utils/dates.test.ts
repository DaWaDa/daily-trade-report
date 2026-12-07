import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import {
  easterSunday,
  isNyseTradingDay,
  isReportGenerationTime,
  isRolloverPublishTime,
  nextTradingDay,
  pacificDateIso,
  pacificParts,
  predictionSessionDate,
  publishDecision,
  scheduledSlot,
} from './dates';

describe('NYSE calendar', () => {
  test('known Easter Sundays and Good Friday', () => {
    assert.deepEqual(easterSunday(2024), { month: 3, day: 31 });
    assert.deepEqual(easterSunday(2025), { month: 4, day: 20 });
    assert.deepEqual(easterSunday(2026), { month: 4, day: 5 });
    assert.deepEqual(easterSunday(2027), { month: 3, day: 28 });
    assert.equal(isNyseTradingDay('2026-04-03'), false);
    assert.equal(nextTradingDay('2026-04-02'), '2026-04-06');
  });

  test('fixed holidays and weekend observances', () => {
    assert.equal(isNyseTradingDay('2026-01-01'), false);
    assert.equal(nextTradingDay('2025-12-31'), '2026-01-02');
    assert.equal(isNyseTradingDay('2021-12-31'), false);
    assert.equal(isNyseTradingDay('2022-01-03'), true);
    assert.equal(isNyseTradingDay('2026-01-19'), false);
    assert.equal(isNyseTradingDay('2026-02-16'), false);
    assert.equal(isNyseTradingDay('2026-05-25'), false);
    assert.equal(isNyseTradingDay('2026-06-19'), false);
    assert.equal(isNyseTradingDay('2026-07-03'), false);
    assert.equal(isNyseTradingDay('2026-09-07'), false);
    assert.equal(isNyseTradingDay('2026-11-26'), false);
    assert.equal(isNyseTradingDay('2026-12-25'), false);
    assert.equal(nextTradingDay('2026-11-25'), '2026-11-27');
    assert.equal(isNyseTradingDay('2026-11-27'), true);
  });
});

describe('prediction session', () => {
  test('before and after 5:30 AM Pacific still shows that trading day', () => {
    const before = new Date(Date.UTC(2026, 0, 5, 13, 24));
    const at = new Date(Date.UTC(2026, 0, 5, 13, 30));
    const after = new Date(Date.UTC(2026, 0, 5, 13, 31));
    assert.equal(pacificDateIso(before), '2026-01-05');
    assert.equal(pacificParts(at).hour, 5);
    assert.equal(pacificParts(at).minute, 30);
    assert.equal(predictionSessionDate(before), '2026-01-05');
    assert.equal(predictionSessionDate(at), '2026-01-05');
    assert.equal(predictionSessionDate(after), '2026-01-05');
    assert.equal(isReportGenerationTime(before), false);
    assert.equal(isReportGenerationTime(at), true);
    assert.equal(isReportGenerationTime(after), true);
  });

  test('before 4:30 PM shows today and 4:30 PM rolls to the next session', () => {
    const before = new Date(Date.UTC(2026, 0, 6, 0, 29));
    const at = new Date(Date.UTC(2026, 0, 6, 0, 30));
    assert.equal(pacificParts(before).hour, 16);
    assert.equal(pacificParts(before).minute, 29);
    assert.equal(predictionSessionDate(before), '2026-01-05');
    assert.equal(predictionSessionDate(at), '2026-01-06');
    assert.equal(isRolloverPublishTime(before), false);
    assert.equal(isRolloverPublishTime(at), true);
  });

  test('Friday evening skips the weekend', () => {
    const before = new Date(Date.UTC(2026, 0, 10, 0, 29));
    const at = new Date(Date.UTC(2026, 0, 10, 0, 30));
    assert.equal(predictionSessionDate(before), '2026-01-09');
    assert.equal(predictionSessionDate(at), '2026-01-12');
  });

  test('Saturday and Sunday show the next open session', () => {
    const saturday = new Date(Date.UTC(2026, 0, 10, 18, 0));
    const sunday = new Date(Date.UTC(2026, 0, 11, 20, 0));
    assert.equal(pacificDateIso(saturday), '2026-01-10');
    assert.equal(pacificDateIso(sunday), '2026-01-11');
    assert.equal(predictionSessionDate(saturday), '2026-01-12');
    assert.equal(predictionSessionDate(sunday), '2026-01-12');
    assert.equal(scheduledSlot(saturday), null);
  });

  test('Thanksgiving is skipped, including the 5:30 AM slot', () => {
    const morning = new Date(Date.UTC(2026, 10, 26, 13, 30));
    assert.equal(pacificParts(morning).hour, 5);
    assert.equal(pacificParts(morning).minute, 30);
    assert.equal(isReportGenerationTime(morning), false);
    assert.equal(predictionSessionDate(morning), '2026-11-27');
    assert.equal(scheduledSlot(morning), null);
  });

  test('Friday after 4:30 PM before Memorial Day shows Tuesday', () => {
    const before = new Date(Date.UTC(2026, 4, 22, 23, 29));
    const at = new Date(Date.UTC(2026, 4, 22, 23, 30));
    const saturday = new Date(Date.UTC(2026, 4, 23, 17, 0));
    assert.equal(predictionSessionDate(before), '2026-05-22');
    assert.equal(predictionSessionDate(at), '2026-05-26');
    assert.equal(predictionSessionDate(saturday), '2026-05-26');
  });

  test('Thursday evening before observed Independence Day shows the next open Monday', () => {
    const at = new Date(Date.UTC(2026, 6, 2, 23, 30));
    assert.equal(predictionSessionDate(at), '2026-07-06');
    assert.equal(isNyseTradingDay('2026-07-03'), false);
  });
});

describe('DST and UTC cron slots', () => {
  test('5:30 AM PDT is 12:30 UTC and 13:30 UTC is the wrong slot', () => {
    const pdtSlot = new Date(Date.UTC(2026, 2, 9, 12, 30));
    const wrongSlot = new Date(Date.UTC(2026, 2, 9, 13, 30));
    assert.equal(pacificDateIso(pdtSlot), '2026-03-09');
    assert.equal(pacificParts(pdtSlot).hour, 5);
    assert.equal(pacificParts(pdtSlot).minute, 30);
    assert.equal(isReportGenerationTime(pdtSlot), true);
    assert.equal(predictionSessionDate(pdtSlot), '2026-03-09');
    assert.equal(pacificParts(wrongSlot).hour, 6);
    assert.equal(pacificParts(wrongSlot).minute, 30);
    assert.equal(isReportGenerationTime(wrongSlot), false);
    assert.equal(scheduledSlot(wrongSlot), 'morning');
    assert.equal(
      scheduledSlot(wrongSlot, {
        forecastDate: '2026-03-09',
        generatedAt: '2026-03-09T12:40:00.000Z',
      }),
      null
    );
    assert.equal(predictionSessionDate(wrongSlot), '2026-03-09');
  });

  test('5:30 AM PST is 13:30 UTC and 12:30 UTC is still 4:30 AM', () => {
    const wrongSlot = new Date(Date.UTC(2026, 0, 5, 12, 30));
    const pstSlot = new Date(Date.UTC(2026, 0, 5, 13, 30));
    assert.equal(pacificParts(wrongSlot).hour, 4);
    assert.equal(pacificParts(wrongSlot).minute, 30);
    assert.equal(isReportGenerationTime(wrongSlot), false);
    assert.equal(predictionSessionDate(wrongSlot), '2026-01-05');
    assert.equal(pacificParts(pstSlot).hour, 5);
    assert.equal(pacificParts(pstSlot).minute, 30);
    assert.equal(isReportGenerationTime(pstSlot), true);
    assert.equal(predictionSessionDate(pstSlot), '2026-01-05');
  });

  test('after the November change, 5:30 AM is again 13:30 UTC', () => {
    const pstSlot = new Date(Date.UTC(2026, 10, 2, 13, 30));
    const wrongSlot = new Date(Date.UTC(2026, 10, 2, 12, 30));
    assert.equal(pacificParts(pstSlot).hour, 5);
    assert.equal(isReportGenerationTime(pstSlot), true);
    assert.equal(predictionSessionDate(pstSlot), '2026-11-02');
    assert.equal(pacificParts(wrongSlot).hour, 4);
    assert.equal(isReportGenerationTime(wrongSlot), false);
  });

  test('4:30 PM rollover follows daylight and standard time', () => {
    const pdt = new Date(Date.UTC(2026, 6, 6, 23, 30));
    const pdtWrong = new Date(Date.UTC(2026, 6, 6, 22, 30));
    const pst = new Date(Date.UTC(2026, 0, 6, 0, 30));
    const pstWrong = new Date(Date.UTC(2026, 0, 5, 23, 30));
    assert.equal(pacificParts(pdt).hour, 16);
    assert.equal(pacificParts(pdt).minute, 30);
    assert.equal(isRolloverPublishTime(pdt), true);
    assert.equal(predictionSessionDate(pdt), '2026-07-07');
    assert.equal(pacificParts(pdtWrong).hour, 15);
    assert.equal(isRolloverPublishTime(pdtWrong), false);
    assert.equal(predictionSessionDate(pdtWrong), '2026-07-06');
    assert.equal(pacificParts(pst).hour, 16);
    assert.equal(isRolloverPublishTime(pst), true);
    assert.equal(predictionSessionDate(pst), '2026-01-06');
    assert.equal(pacificParts(pstWrong).hour, 15);
    assert.equal(isRolloverPublishTime(pstWrong), false);
  });
});

describe('late cron still publishes a stale session', () => {
  test('a morning run hours after 5:30 publishes until today has been generated', () => {
    const late = new Date(Date.UTC(2026, 11, 7, 16, 0));
    assert.equal(publishDecision(late, { forecastDate: '2026-12-04', generatedAt: '2026-12-04T13:30:00.000Z' }), 'morning');
    assert.equal(
      publishDecision(late, { forecastDate: '2026-12-07', generatedAt: '2026-12-07T13:40:00.000Z' }),
      null
    );
  });

  test('Friday night after a delayed close cron publishes Monday, then stops', () => {
    const late = new Date(Date.UTC(2026, 11, 5, 4, 35));
    assert.equal(pacificDateIso(late), '2026-12-04');
    assert.equal(
      publishDecision(late, { forecastDate: '2026-12-04', generatedAt: '2026-12-04T13:30:00.000Z' }),
      'rollover'
    );
    assert.equal(
      publishDecision(late, { forecastDate: '2026-12-07', generatedAt: '2026-12-05T01:00:00.000Z' }),
      null
    );
  });

  test('a Saturday retry and a pre-5:25 AM run do not publish', () => {
    const saturday = new Date(Date.UTC(2026, 11, 5, 16, 0));
    const early = new Date(Date.UTC(2026, 11, 7, 13, 0));
    assert.equal(publishDecision(saturday, null), null);
    assert.equal(publishDecision(early, null), null);
  });
});
