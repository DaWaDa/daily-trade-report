import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { LevelsMap } from './src/components/LevelsMap';
import { ScenariosCard } from './src/components/ScenariosCard';
import { MarketNewsPanel } from './src/components/MarketNewsPanel';
import { OptionsPanel } from './src/components/OptionsPanel';
import { SpyChart } from './src/components/SpyChart';
import {
  clearSpyArchive,
  loadReport,
  retargetArchive,
  simulateNextTradingDayUpdate,
} from './src/services/archiveService';
import { summarizeForecasts } from './src/analysis/technicalAnalysis';
import { DirectionBias, ForecastResult, KeyLevel, SpyArchive } from './src/types/trading';
import {
  formatDisplayDate,
  formatPacificStamp,
  isNyseTradingDay,
  pacificDateIso,
  pacificParts,
  predictionSessionDate,
} from './src/utils/dates';

type TabKey = 'report' | 'patterns' | 'levels' | 'news' | 'archive';

function directionColor(direction: DirectionBias): string {
  if (direction === 'BULLISH') return '#22C55E';
  if (direction === 'BEARISH') return '#EF4444';
  return '#F59E0B';
}

function directionBg(direction: DirectionBias): string {
  if (direction === 'BULLISH') return 'rgba(34, 197, 94, 0.14)';
  if (direction === 'BEARISH') return 'rgba(239, 68, 68, 0.14)';
  return 'rgba(245, 158, 11, 0.14)';
}

function resultColor(result: ForecastResult): string {
  if (result === 'correct') return '#22C55E';
  if (result === 'wrong') return '#EF4444';
  return '#94A3B8';
}

function resultLabel(result: ForecastResult): string {
  if (result === 'correct') return 'CORRECT';
  if (result === 'wrong') return 'WRONG';
  return 'PENDING';
}

function aboveBelowLabel(levels: KeyLevel[], price: number): string {
  const above = levels.filter((level) => level.price > price).length;
  const below = levels.filter((level) => level.price < price).length;
  return `${above} above and ${below} below`;
}

function sessionNote(forecastDate: string, basisDate: string): string {
  const now = new Date();
  const today = pacificDateIso(now);
  const parts = pacificParts(now);
  const minutes = parts.hour * 60 + parts.minute;
  const basis = formatDisplayDate(basisDate);
  if (forecastDate === today) {
    return `Today's NYSE session, from the ${basis} close. Switches at 4:30 PM PT.`;
  }
  if (isNyseTradingDay(today) && minutes >= 16 * 60 + 30) {
    return `Next NYSE session, after 4:30 PM PT. Based on the ${basis} close.`;
  }
  return `Next NYSE session. Based on the ${basis} close.`;
}

function MainApp() {
  const [archive, setArchive] = useState<SpyArchive | null>(null);
  const [activeTab, setActiveTab] = useState<TabKey>('report');
  const [loading, setLoading] = useState(true);
  const [updating, setUpdating] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    const { archive: next, message } = await loadReport();
    setArchive(next);
    setStatusMessage(message);
  }, []);

  useEffect(() => {
    let active = true;
    setLoading(true);
    refresh()
      .catch(() => {
        if (active) setStatusMessage('Could not build the report.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [refresh]);

  useEffect(() => {
    const id = setInterval(() => {
      setArchive((current) => {
        if (!current) return current;
        const target = predictionSessionDate(new Date());
        if (current.dailyAssessments[0]?.forecastDate === target) return current;
        return retargetArchive(current, new Date());
      });
    }, 15000);
    return () => clearInterval(id);
  }, []);

  const handleRefresh = async () => {
    if (updating) return;
    setUpdating(true);
    setStatusMessage('Refreshing…');
    try {
      await refresh();
    } catch {
      setStatusMessage(
        archive
          ? `Couldn't refresh. Showing the report from ${formatPacificStamp(archive.generatedAt)}.`
          : "Couldn't refresh. No report is available."
      );
    } finally {
      setUpdating(false);
    }
  };

  const handleSimulateNextDay = async () => {
    if (!archive || updating) return;
    setUpdating(true);
    try {
      const { archive: updated } = await simulateNextTradingDayUpdate(archive);
      setArchive(updated);
      setStatusMessage(`Simulated & archived next session (${updated.lastUpdatedDate}).`);
    } finally {
      setUpdating(false);
    }
  };

  const handleResetScan = () => {
    Alert.alert(
      'Reset 6-Month Archive?',
      'This clears your archived daily assessments and runs a fresh 6-month SPY scan.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Reset & Rescan',
          style: 'destructive',
          onPress: async () => {
            setUpdating(true);
            try {
              await clearSpyArchive();
              await refresh();
            } finally {
              setUpdating(false);
            }
          },
        },
      ]
    );
  };

  if (!archive) {
    return (
      <SafeAreaView style={styles.centered}>
        <StatusBar style="light" />
        {loading ? (
          <ActivityIndicator size="large" color="#38BDF8" />
        ) : (
          <Pressable style={[styles.primaryBtn, styles.retryBtn]} onPress={() => void refresh()}>
            <Text style={styles.primaryBtnText}>Try again</Text>
          </Pressable>
        )}
        <Text style={styles.loadingTitle}>
          {loading ? 'Building the SPY report...' : 'The report could not be loaded.'}
        </Text>
        <Text style={styles.loadingSub}>
          {loading
            ? 'Loading the session prediction, key levels, and intraday chart.'
            : statusMessage ?? 'Refresh to build it again.'}
        </Text>
      </SafeAreaView>
    );
  }

  const latest = archive.dailyAssessments[0];
  const movePct = latest.closePrice
    ? ((archive.referencePrice - latest.closePrice) / latest.closePrice) * 100
    : latest.dailyChangePct;
  const topPattern = archive.patternFrequencies[0];
  const maxPatternCount = topPattern?.count ?? 1;
  const record = summarizeForecasts(archive.dailyAssessments);

  return (
    <SafeAreaView style={styles.container} edges={['top', 'left', 'right']}>
      <StatusBar style="light" />

      {/* Header */}
      <View style={styles.header}>
        <View>
          <Text style={styles.headerTitle}>DAILY TRADE REPORT</Text>
          <View style={styles.titleRow}>
            <Text style={styles.headerEyebrow}>SPY</Text>
            <Text style={styles.priceText}>${archive.referencePrice.toFixed(2)}</Text>
            <Text
              style={[
                styles.changeText,
                { color: movePct >= 0 ? '#22C55E' : '#EF4444' },
              ]}
            >
              {movePct >= 0 ? '+' : ''}
              {movePct.toFixed(2)}%
            </Text>
          </View>
        </View>
        <View style={styles.badge}>
          <Text style={styles.badgeText}>
            {archive.dataSource === 'yahoo' ? 'YAHOO' : 'OFFLINE SIM'}
          </Text>
        </View>
      </View>

      {statusMessage && (
        <View style={[styles.statusBanner, statusMessage.startsWith("Couldn't") && styles.statusBannerError]}>
          <Text style={[styles.statusBannerText, statusMessage.startsWith("Couldn't") && styles.statusBannerErrorText]}>
            {statusMessage}
          </Text>
        </View>
      )}

      {/* Main Content */}
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        {activeTab === 'report' && (
          <>
            {archive.marketBriefing?.banner ? (
              <View style={styles.alertBanner}>
                <Text style={styles.alertBannerText}>{archive.marketBriefing.banner}</Text>
              </View>
            ) : null}
            {/* Direction Signal Card */}
            <View
              style={[
                styles.signalCard,
                {
                  borderColor: directionColor(latest.direction),
                  backgroundColor: directionBg(latest.direction),
                },
              ]}
            >
              <View style={styles.signalHeader}>
                <Text style={styles.signalLabel}>PREDICTION FOR</Text>
                <Text style={styles.signalDate}>{formatDisplayDate(latest.forecastDate)}</Text>
              </View>
              <View style={styles.signalMainRow}>
                <Text
                  style={[
                    styles.signalDirection,
                    { color: directionColor(latest.direction) },
                  ]}
                >
                  {latest.direction}
                </Text>
                <View style={styles.confidencePill}>
                  <Text style={styles.confidenceText}>
                    {latest.confidence}% confidence
                  </Text>
                </View>
              </View>
              <Text style={styles.signalAsOf}>{sessionNote(latest.forecastDate, latest.date)}</Text>
              <Text style={styles.signalAsOf}>Data as of {formatPacificStamp(archive.generatedAt)}</Text>
              <Text style={styles.signalSummary}>{latest.summary}</Text>
            </View>

            {/* Quick Action Bar */}
            <View style={styles.actionRow}>
              <Pressable
                style={[styles.primaryBtn, updating && styles.disabledBtn]}
                onPress={handleRefresh}
                disabled={updating}
              >
                <Text style={styles.primaryBtnText}>
                  {updating ? 'Refreshing…' : 'Refresh report'}
                </Text>
              </Pressable>
            </View>

            {/* Chart */}
            <SpyChart
              bars={archive.intraday5m}
              levels={archive.chartLevels}
              lastPrice={archive.referencePrice}
              options={archive.options}
            />

            <OptionsPanel positioning={archive.options} />

            {/* Key Stats Strip */}
            <View style={styles.statsGrid}>
              <View style={styles.statBox}>
                <Text style={styles.statLabel}>Nearest Support</Text>
                <Text style={[styles.statValue, { color: '#22C55E' }]}>
                  {latest.nearestSupport ? `$${latest.nearestSupport.toFixed(2)}` : '—'}
                </Text>
              </View>
              <View style={styles.statBox}>
                <Text style={styles.statLabel}>Nearest Resistance</Text>
                <Text style={[styles.statValue, { color: '#EF4444' }]}>
                  {latest.nearestResistance ? `$${latest.nearestResistance.toFixed(2)}` : '—'}
                </Text>
              </View>
              <View style={styles.statBox}>
                <Text style={styles.statLabel}>Most Common Pattern</Text>
                <Text style={styles.statValueSmall} numberOfLines={1}>
                  {topPattern ? `${topPattern.type} (${topPattern.count}x)` : 'None yet'}
                </Text>
              </View>
            </View>

            <LevelsMap
              daily={archive.candles}
              intraday={archive.intraday5m.length > 0 ? archive.intraday5m : archive.hourly}
              sessionDate={latest.forecastDate}
              vixClose={archive.vixClose}
            />

            {/* Rationale */}
            <View style={styles.card}>
              <Text style={styles.cardTitle}>Next-Session Forecast</Text>
              {latest.reasons.map((reason, idx) => (
                <View key={idx} style={styles.bulletRow}>
                  <Text style={styles.bulletDot}>•</Text>
                  <Text style={styles.bulletText}>{reason}</Text>
                </View>
              ))}
            </View>

            <ScenariosCard
              daily={archive.candles}
              intraday={archive.intraday5m}
              sessionDate={latest.forecastDate}
              direction={latest.direction}
              confidence={latest.confidence}
              releases={archive.marketBriefing?.releases}
              fomcDecisionDates={archive.marketBriefing?.fomc.map((meeting) => meeting.decisionDate)}
              vixClose={archive.vixClose}
            />
          </>
        )}

        {activeTab === 'patterns' && (
          <>
            <View style={styles.card}>
              <Text style={styles.cardTitle}>Most Frequent Chart Patterns</Text>
              <Text style={styles.cardSubtitle}>
                Ranked across your archived 6-month baseline + daily updates ({archive.candles.length}{' '}
                sessions)
              </Text>
              {archive.patternFrequencies.length === 0 ? (
                <Text style={styles.emptyText}>No classic chart patterns detected yet.</Text>
              ) : (
                archive.patternFrequencies.map((item) => {
                  const pct = Math.max(12, Math.round((item.count / maxPatternCount) * 100));
                  const barColor = item.bias === 'bullish' ? '#22C55E' : '#EF4444';
                  return (
                    <View key={item.type} style={styles.freqRow}>
                      <View style={styles.freqTop}>
                        <Text style={styles.freqName}>{item.type}</Text>
                        <Text style={[styles.freqCount, { color: barColor }]}>
                          {item.count}x ({item.bias})
                        </Text>
                      </View>
                      <View style={styles.freqBarTrack}>
                        <View
                          style={[
                            styles.freqBarFill,
                            { width: `${pct}%`, backgroundColor: barColor },
                          ]}
                        />
                      </View>
                      <Text style={styles.freqMeta}>Last seen: {item.lastSeenDate}</Text>
                    </View>
                  );
                })
              )}
            </View>

            <View style={styles.card}>
              <Text style={styles.cardTitle}>
                Detected Pattern History ({archive.patterns.length})
              </Text>
              {archive.patterns.slice(0, 15).map((p) => (
                <View key={p.id} style={styles.listItem}>
                  <View style={styles.listItemHeader}>
                    <Text style={styles.listItemTitle}>{p.type}</Text>
                    <Text
                      style={[
                        styles.pill,
                        {
                          color: p.bias === 'bullish' ? '#22C55E' : '#EF4444',
                          borderColor: p.bias === 'bullish' ? '#22C55E' : '#EF4444',
                        },
                      ]}
                    >
                      {p.bias.toUpperCase()} • {p.confidence}%
                    </Text>
                  </View>
                  <Text style={styles.listItemSub}>
                    {p.startDate} → {p.endDate} • Key level ${p.keyPrice.toFixed(2)}
                  </Text>
                  <Text style={styles.listItemBody}>{p.description}</Text>
                </View>
              ))}
            </View>
          </>
        )}

        {activeTab === 'news' && <MarketNewsPanel briefing={archive.marketBriefing} />}

        {activeTab === 'levels' && (
          <View style={styles.card}>
            <Text style={styles.cardTitle}>SPY Key Support & Resistance Levels</Text>
            <Text style={styles.cardSubtitle}>
              {aboveBelowLabel(archive.chartLevels, archive.referencePrice)} relative to last $
              {archive.referencePrice.toFixed(2)}. Hourly wicks from the last 10 sessions, plus
              premarket and prior-day levels, rounded to $0.50.
            </Text>
            {archive.chartLevels.map((lvl) => {
              const distPct = ((lvl.price - archive.referencePrice) / archive.referencePrice) * 100;
              const isSupport = lvl.type === 'support';
              const color = isSupport ? '#22C55E' : '#EF4444';
              return (
                <View key={lvl.id} style={styles.levelRow}>
                  <View>
                    <Text style={styles.levelPrice}>
                      ${lvl.price.toFixed(2)}
                      {lvl.label ? `  ${lvl.label}` : ''}
                    </Text>
                    <Text style={styles.levelMeta}>
                      {lvl.touches} touches • Last: {lvl.lastTouchedDate}
                    </Text>
                  </View>
                  <View style={styles.levelRight}>
                    <Text style={[styles.levelType, { color }]}>
                      {lvl.price > archive.referencePrice ? 'ABOVE' : 'BELOW'}
                    </Text>
                    <Text style={styles.levelDist}>
                      {distPct >= 0 ? '+' : ''}
                      {distPct.toFixed(2)}%
                    </Text>
                  </View>
                </View>
              );
            })}
          </View>
        )}

        {activeTab === 'archive' && (
          <>
            <View style={styles.card}>
              <Text style={styles.cardTitle}>Archive Status</Text>
              <Text style={styles.archiveNote}>
                Initial 6-month SPY scan completed & archived.
              </Text>
              <Text style={styles.archiveMeta}>
                Baseline 6-Month Scan: {archive.baselineStartDate} → {archive.baselineEndDate}
              </Text>
              <Text style={styles.archiveMeta}>
                Last Updated Session: {archive.lastUpdatedDate}
              </Text>
              <Text style={styles.archiveMeta}>
                Total Candles Archived: {archive.candles.length} • Incremental Days Added:{' '}
                {archive.totalIncrementalUpdates}
              </Text>
              <View style={styles.archiveActions}>
                <Pressable
                  style={styles.secondaryBtn}
                  onPress={handleSimulateNextDay}
                  disabled={updating}
                >
                  <Text style={styles.secondaryBtnText}>+ Simulate Next Day</Text>
                </Pressable>
                <Pressable
                  style={styles.dangerBtn}
                  onPress={handleResetScan}
                  disabled={updating}
                >
                  <Text style={styles.dangerBtnText}>Reset 6-Mo Scan</Text>
                </Pressable>
              </View>
            </View>

            <View style={styles.card}>
              <Text style={styles.cardTitle}>Prediction Record</Text>
              <Text style={styles.cardSubtitle}>
                Scored when the forecast session closes. A move under 0.20% counts as flat, so only a
                Neutral call is correct.
              </Text>
              <View style={styles.recordRow}>
                <View style={styles.recordBox}>
                  <Text style={[styles.recordValue, { color: '#22C55E' }]}>{record.correct}</Text>
                  <Text style={styles.recordLabel}>Correct</Text>
                </View>
                <View style={styles.recordBox}>
                  <Text style={[styles.recordValue, { color: '#EF4444' }]}>{record.wrong}</Text>
                  <Text style={styles.recordLabel}>Wrong</Text>
                </View>
                <View style={styles.recordBox}>
                  <Text style={styles.recordValue}>
                    {record.accuracy === null ? '—' : `${record.accuracy}%`}
                  </Text>
                  <Text style={styles.recordLabel}>Accuracy</Text>
                </View>
              </View>
              <Text style={styles.recordPending}>
                {record.pending} awaiting a close
              </Text>
              {archive.dailyAssessments.slice(0, 6).map((item) => (
                <View key={item.date} style={styles.recordDay}>
                  <Text style={styles.recordDayDate}>
                    {formatDisplayDate(item.forecastDate)}
                  </Text>
                  <Text style={styles.recordDayCall}>{item.direction}</Text>
                  <Text style={[styles.recordDayResult, { color: resultColor(item.result) }]}>
                    {resultLabel(item.result)}
                  </Text>
                </View>
              ))}
            </View>

            <View style={styles.card}>
              <Text style={styles.cardTitle}>
                Daily Assessments Log ({archive.dailyAssessments.length})
              </Text>
              {archive.dailyAssessments.map((item) => (
                <View key={item.date} style={styles.listItem}>
                  <View style={styles.listItemHeader}>
                    <Text style={styles.listItemTitle}>
                      Forecast {formatDisplayDate(item.forecastDate)}
                    </Text>
                    <Text
                      style={[
                        styles.pill,
                        {
                          color: resultColor(item.result),
                          borderColor: resultColor(item.result),
                        },
                      ]}
                    >
                      {resultLabel(item.result)}
                    </Text>
                  </View>
                  <Text style={styles.listItemSub}>
                    Called {item.direction} ({item.confidence}%) from{' '}
                    {formatDisplayDate(item.date)} close ${item.closePrice.toFixed(2)}
                  </Text>
                  <Text style={styles.listItemBody}>
                    {item.result === 'pending' || item.actualClose === null
                      ? 'Waiting for that session to close.'
                      : `Closed $${item.actualClose.toFixed(2)} (${
                          (item.actualChangePct ?? 0) >= 0 ? '+' : ''
                        }${(item.actualChangePct ?? 0).toFixed(2)}%).`}
                  </Text>
                </View>
              ))}
            </View>
          </>
        )}
      </ScrollView>

      {/* Bottom Tab Bar */}
      <View style={styles.tabBar}>
        {(
          [
            { key: 'report', label: 'Report' },
            { key: 'patterns', label: 'Patterns' },
            { key: 'levels', label: 'Key Levels' },
            { key: 'news', label: 'News' },
            { key: 'archive', label: 'Archive' },
          ] as Array<{ key: TabKey; label: string }>
        ).map((tab) => {
          const active = activeTab === tab.key;
          return (
            <Pressable
              key={tab.key}
              style={styles.tabItem}
              onPress={() => setActiveTab(tab.key)}
            >
              <Text style={[styles.tabLabel, active && styles.tabLabelActive]} numberOfLines={1}>
                {tab.label}
              </Text>
              {active && <View style={styles.tabIndicator} />}
            </Pressable>
          );
        })}
      </View>
    </SafeAreaView>
  );
}

export default function App() {
  return (
    <SafeAreaProvider>
      <MainApp />
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#0B1120',
  },
  centered: {
    flex: 1,
    backgroundColor: '#0B1120',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
  },
  loadingTitle: {
    color: '#F8FAFC',
    fontSize: 18,
    fontWeight: '700',
    marginTop: 16,
  },
  loadingSub: {
    color: '#94A3B8',
    fontSize: 13,
    textAlign: 'center',
    marginTop: 8,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingTop: 8,
    paddingBottom: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#1E293B',
  },
  headerEyebrow: {
    color: '#38BDF8',
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 1.2,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 8,
    marginTop: 2,
  },
  headerTitle: {
    color: '#F8FAFC',
    fontSize: 17,
    fontWeight: '800',
    letterSpacing: 0.4,
  },
  priceText: {
    color: '#E2E8F0',
    fontSize: 18,
    fontWeight: '600',
  },
  changeText: {
    fontSize: 14,
    fontWeight: '700',
  },
  badge: {
    backgroundColor: '#1E293B',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: '#334155',
  },
  badgeText: {
    color: '#94A3B8',
    fontSize: 10,
    fontWeight: '700',
  },
  statusBanner: {
    backgroundColor: '#172554',
    paddingVertical: 6,
    paddingHorizontal: 16,
  },
  statusBannerText: {
    color: '#93C5FD',
    fontSize: 12,
    fontWeight: '500',
  },
  statusBannerError: {
    backgroundColor: '#451a1a',
  },
  statusBannerErrorText: {
    color: '#FCA5A5',
  },
  scroll: {
    flex: 1,
  },
  scrollContent: {
    padding: 16,
    gap: 14,
    paddingBottom: 28,
  },
  signalCard: {
    borderRadius: 16,
    padding: 16,
    borderWidth: 1.5,
  },
  signalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  signalLabel: {
    color: '#CBD5E1',
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 1,
  },
  signalDate: {
    color: '#F8FAFC',
    fontSize: 13,
    fontWeight: '700',
  },
  signalAsOf: {
    color: '#94A3B8',
    fontSize: 12,
    marginBottom: 6,
  },
  signalMainRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 6,
    marginBottom: 8,
  },
  signalDirection: {
    fontSize: 30,
    fontWeight: '900',
    letterSpacing: 0.5,
  },
  confidencePill: {
    backgroundColor: 'rgba(15, 23, 42, 0.7)',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
  },
  confidenceText: {
    color: '#E2E8F0',
    fontSize: 12,
    fontWeight: '600',
  },
  signalSummary: {
    color: '#E2E8F0',
    fontSize: 13,
    lineHeight: 19,
  },
  actionRow: {
    flexDirection: 'row',
    gap: 10,
  },
  primaryBtn: {
    flex: 1,
    backgroundColor: '#0284C7',
    paddingVertical: 12,
    borderRadius: 12,
    alignItems: 'center',
  },
  retryBtn: {
    flex: 0,
    paddingHorizontal: 18,
  },
  disabledBtn: {
    opacity: 0.6,
  },
  primaryBtnText: {
    color: '#F8FAFC',
    fontSize: 14,
    fontWeight: '700',
  },
  statsGrid: {
    flexDirection: 'row',
    gap: 8,
  },
  statBox: {
    flex: 1,
    backgroundColor: '#111827',
    borderRadius: 12,
    padding: 10,
    borderWidth: 1,
    borderColor: '#1F2937',
  },
  statLabel: {
    color: '#94A3B8',
    fontSize: 10,
    fontWeight: '600',
  },
  statValue: {
    fontSize: 16,
    fontWeight: '800',
    marginTop: 4,
  },
  statValueSmall: {
    color: '#F8FAFC',
    fontSize: 12,
    fontWeight: '700',
    marginTop: 6,
  },
  card: {
    backgroundColor: '#111827',
    borderRadius: 14,
    padding: 14,
    borderWidth: 1,
    borderColor: '#1F2937',
  },
  cardTitle: {
    color: '#F8FAFC',
    fontSize: 16,
    fontWeight: '700',
    marginBottom: 4,
  },
  cardSubtitle: {
    color: '#94A3B8',
    fontSize: 12,
    marginBottom: 12,
  },
  bulletRow: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 6,
  },
  bulletDot: {
    color: '#38BDF8',
    fontSize: 14,
    fontWeight: '700',
  },
  bulletText: {
    flex: 1,
    color: '#CBD5E1',
    fontSize: 13,
    lineHeight: 19,
  },
  emptyText: {
    color: '#94A3B8',
    fontSize: 13,
  },
  freqRow: {
    marginBottom: 12,
  },
  freqTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 5,
  },
  freqName: {
    color: '#F1F5F9',
    fontSize: 14,
    fontWeight: '600',
  },
  freqCount: {
    fontSize: 13,
    fontWeight: '700',
  },
  freqBarTrack: {
    height: 8,
    backgroundColor: '#1E293B',
    borderRadius: 4,
    overflow: 'hidden',
  },
  freqBarFill: {
    height: 8,
    borderRadius: 4,
  },
  freqMeta: {
    color: '#64748B',
    fontSize: 11,
    marginTop: 3,
  },
  listItem: {
    borderTopWidth: 1,
    borderTopColor: '#1F2937',
    paddingTop: 10,
    marginTop: 10,
  },
  listItemHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 8,
  },
  listItemTitle: {
    color: '#F8FAFC',
    fontSize: 14,
    fontWeight: '700',
  },
  pill: {
    fontSize: 10,
    fontWeight: '700',
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  listItemSub: {
    color: '#64748B',
    fontSize: 11,
    marginTop: 3,
  },
  listItemBody: {
    color: '#CBD5E1',
    fontSize: 12,
    lineHeight: 18,
    marginTop: 4,
  },
  levelRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderTopWidth: 1,
    borderTopColor: '#1F2937',
    paddingVertical: 10,
  },
  levelPrice: {
    color: '#F8FAFC',
    fontSize: 16,
    fontWeight: '700',
  },
  levelMeta: {
    color: '#64748B',
    fontSize: 11,
    marginTop: 2,
  },
  levelRight: {
    alignItems: 'flex-end',
  },
  levelType: {
    fontSize: 11,
    fontWeight: '800',
  },
  levelDist: {
    color: '#94A3B8',
    fontSize: 12,
    marginTop: 2,
  },
  archiveMeta: {
    color: '#CBD5E1',
    fontSize: 12,
    marginTop: 4,
  },
  archiveNote: {
    color: '#93C5FD',
    fontSize: 13,
    fontWeight: '600',
    marginTop: 4,
    marginBottom: 6,
  },
  recordRow: {
    flexDirection: 'row',
    gap: 8,
  },
  recordBox: {
    flex: 1,
    backgroundColor: '#0F172A',
    borderRadius: 10,
    paddingVertical: 10,
    alignItems: 'center',
  },
  recordValue: {
    color: '#F8FAFC',
    fontSize: 20,
    fontWeight: '800',
  },
  recordLabel: {
    color: '#94A3B8',
    fontSize: 11,
    fontWeight: '600',
    marginTop: 2,
  },
  recordPending: {
    color: '#64748B',
    fontSize: 12,
    marginTop: 8,
  },
  recordDay: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 8,
    gap: 8,
  },
  recordDayDate: {
    flex: 1,
    color: '#E2E8F0',
    fontSize: 13,
    fontWeight: '600',
  },
  recordDayCall: {
    color: '#94A3B8',
    fontSize: 12,
    fontWeight: '600',
  },
  recordDayResult: {
    width: 78,
    textAlign: 'right',
    fontSize: 12,
    fontWeight: '800',
  },
  archiveActions: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 14,
  },
  secondaryBtn: {
    flex: 1,
    backgroundColor: '#1E293B',
    paddingVertical: 10,
    borderRadius: 10,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#334155',
  },
  secondaryBtnText: {
    color: '#38BDF8',
    fontSize: 13,
    fontWeight: '700',
  },
  dangerBtn: {
    flex: 1,
    backgroundColor: 'rgba(239, 68, 68, 0.12)',
    paddingVertical: 10,
    borderRadius: 10,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#EF4444',
  },
  dangerBtnText: {
    color: '#EF4444',
    fontSize: 13,
    fontWeight: '700',
  },
  tabBar: {
    flexDirection: 'row',
    backgroundColor: '#0F172A',
    borderTopWidth: 1,
    borderTopColor: '#1E293B',
    paddingBottom: 14,
    paddingTop: 10,
  },
  tabItem: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  alertBanner: {
    backgroundColor: 'rgba(245, 158, 11, 0.16)',
    borderRadius: 12,
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderWidth: 1,
    borderColor: '#F59E0B',
  },
  alertBannerText: {
    color: '#FDE68A',
    fontSize: 13,
    fontWeight: '700',
    lineHeight: 18,
  },
  tabLabel: {
    color: '#64748B',
    fontSize: 11,
    fontWeight: '600',
  },
  tabLabelActive: {
    color: '#38BDF8',
    fontWeight: '700',
  },
  tabIndicator: {
    width: 24,
    height: 3,
    borderRadius: 2,
    backgroundColor: '#38BDF8',
    marginTop: 4,
  },
});
