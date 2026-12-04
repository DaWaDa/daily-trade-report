import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import Svg, { Line, Rect, Text as SvgText } from 'react-native-svg';
import { ExpiryBook, formatExposure, OptionsPositioning, StrikeExposure } from '../analysis/greeks';
import { barIndexAt, tooltipOrigin } from './gexTooltip';

interface OptionsPanelProps {
  positioning: OptionsPositioning | null | undefined;
}

function money(value: number | null): string {
  return value === null ? '—' : `$${value.toFixed(2)}`;
}

export const OptionsPanel: React.FC<OptionsPanelProps> = ({ positioning }) => {
  const [scope, setScope] = useState<'nearest' | 'aggregate'>('aggregate');
  if (!positioning) {
    return (
      <View style={styles.card}>
        <Text style={styles.title}>Options positioning</Text>
        <Text style={styles.note}>The options chain was not available for this snapshot.</Text>
      </View>
    );
  }
  const book = scope === 'nearest' ? positioning.nearest : positioning.aggregate;
  const regimeColor = positioning.regime === 'positive' ? '#4ADE80' : positioning.regime === 'negative' ? '#F87171' : '#FBBF24';

  return (
    <View style={styles.card}>
      <View style={styles.header}>
        <View style={styles.titleBlock}>
          <Text style={styles.title}>Dealer gamma and delta</Text>
          <Text style={[styles.regime, { color: regimeColor }]}>
            {positioning.regime === 'positive' ? 'POSITIVE GAMMA' : positioning.regime === 'negative' ? 'NEGATIVE GAMMA' : 'FLAT GAMMA'}
          </Text>
        </View>
        <View style={styles.toggle}>
          {(['nearest', 'aggregate'] as const).map((key) => {
            const active = scope === key;
            return (
              <Pressable key={key} onPress={() => setScope(key)} style={[styles.toggleBtn, active && styles.toggleBtnActive]}>
                <Text style={[styles.toggleText, active && styles.toggleTextActive]}>
                  {key === 'nearest' ? 'Front' : '30 DTE'}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </View>
      <Text style={styles.note}>{positioning.convention}</Text>
      {book ? (
        <>
          <View style={styles.stats}>
            <Stat label="Net GEX" value={formatExposure(book.netGex)} color={book.netGex >= 0 ? '#4ADE80' : '#F87171'} />
            <Stat label="Net DEX" value={formatExposure(book.netDex)} color="#7DD3FC" />
            <Stat label="Gamma flip" value={money(book.gammaFlip)} color="#F0ABFC" />
          </View>
          <View style={styles.stats}>
            <Stat label="Put wall" value={money(book.putWall)} color="#FB923C" />
            <Stat label="Call wall" value={money(book.callWall)} color="#C084FC" />
            <Stat label="Max pain" value={money(book.maxPain)} color="#E2E8F0" />
          </View>
          <Text style={styles.meta}>
            {scope === 'nearest' ? `Front expiry ${book.expiration} · ${book.dte} DTE` : `Through ${book.expiration} · ${book.dte} DTE`}
            {` · r ${(positioning.rate * 100).toFixed(2)}% · q ${(positioning.dividendYield * 100).toFixed(2)}%`}
          </Text>
          <GexBars book={book} spot={positioning.spot} />
        </>
      ) : (
        <Text style={styles.note}>No listed SPY expirations inside this window.</Text>
      )}
    </View>
  );
};

function Stat({ label, value, color }: { label: string; value: string; color: string }) {
  return (
    <View style={styles.stat}>
      <Text style={styles.statLabel}>{label}</Text>
      <Text style={[styles.statValue, { color }]} numberOfLines={1}>
        {value}
      </Text>
    </View>
  );
}

function pointerX(event: { nativeEvent: { locationX?: number; offsetX?: number } }): number {
  const native = event.nativeEvent;
  if (typeof native.locationX === 'number' && Number.isFinite(native.locationX)) return native.locationX;
  if (typeof native.offsetX === 'number' && Number.isFinite(native.offsetX)) return native.offsetX;
  return Number.NaN;
}

function pointerKind(event: { nativeEvent: { pointerType?: string } }): string {
  return event.nativeEvent.pointerType ?? 'mouse';
}

function GexBars({ book, spot }: { book: ExpiryBook; spot: number }) {
  const windowWidth = useWindowDimensions().width;
  const [boxWidth, setBoxWidth] = useState(0);
  const [hover, setHover] = useState<number | null>(null);
  const [pinned, setPinned] = useState<number | null>(null);
  const chartRef = useRef<React.ComponentRef<typeof View>>(null);
  const rows = useMemo(
    () => book.byStrike.filter((row) => Math.abs(row.strike - spot) / spot <= 0.05),
    [book.byStrike, spot]
  );

  useEffect(() => {
    setHover(null);
    setPinned(null);
  }, [book, spot]);

  useEffect(() => {
    if (pinned === null || typeof window === 'undefined') return;
    const dismiss = (event: PointerEvent) => {
      const node = chartRef.current as unknown as { contains?: (target: EventTarget | null) => boolean } | null;
      if (node?.contains?.(event.target)) return;
      setPinned(null);
    };
    window.addEventListener('pointerdown', dismiss);
    return () => window.removeEventListener('pointerdown', dismiss);
  }, [pinned]);

  if (rows.length === 0) return <Text style={styles.note}>No strikes inside 5% of spot.</Text>;
  const width = Math.max(280, boxWidth > 0 ? boxWidth : windowWidth - 64);
  const height = 168;
  const padLeft = 8;
  const padRight = 8;
  const padTop = 16;
  const padBottom = 22;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;
  const peak = Math.max(...rows.map((row) => Math.abs(row.netGex)), 1);
  const zeroY = padTop + plotH / 2;
  const step = plotW / rows.length;
  const labelEvery = Math.max(1, Math.ceil(rows.length / 6));
  const activeIndex = hover ?? pinned;
  const active = activeIndex === null ? null : rows[activeIndex] ?? null;
  const tip = active === null || activeIndex === null ? null : placeTip(active, activeIndex);

  function indexAt(x: number): number | null {
    return barIndexAt(x, padLeft, step, rows.length);
  }

  function placeTip(row: StrikeExposure, index: number) {
    const barH = Math.max(1, (Math.abs(row.netGex) / peak) * (plotH / 2 - 2));
    const barTop = row.netGex >= 0 ? zeroY - barH : zeroY;
    return {
      row,
      ...tooltipOrigin({
        barCenter: padLeft + index * step + step / 2,
        barTop,
        barBottom: barTop + barH,
        positive: row.netGex >= 0,
        tipWidth: 148,
        tipHeight: 62,
        chartWidth: width,
        chartHeight: height,
      }),
    };
  }

  return (
    <View onLayout={(event) => setBoxWidth(event.nativeEvent.layout.width)}>
      <Text style={styles.chartTitle}>Net GEX by strike · ±5% of spot</Text>
      <View
        accessibilityRole="adjustable"
        accessibilityLabel="Net gamma by strike. Hover or tap a bar for its strike, GEX, and delta."
        ref={chartRef}
        style={[styles.chartHit, { width, height }]}
        onPointerMove={(event) => setHover(indexAt(pointerX(event)))}
        onPointerLeave={(event) => {
          setHover(null);
          if (pointerKind(event) !== 'touch') setPinned(null);
        }}
        onPointerDown={(event) => {
          event.stopPropagation();
          setPinned(indexAt(pointerX(event)));
        }}
      >
        <Svg width={width} height={height} viewBox={`0 0 ${width} ${height}`}>
          <Line x1={padLeft} y1={zeroY} x2={width - padRight} y2={zeroY} stroke="#334155" strokeWidth={1} />
          {rows.map((row, index) => {
            const barH = Math.max(1, (Math.abs(row.netGex) / peak) * (plotH / 2 - 2));
            const x = padLeft + index * step + step * 0.15;
            const y = row.netGex >= 0 ? zeroY - barH : zeroY;
            const selected = index === activeIndex;
            return (
              <Rect
                key={row.strike}
                x={x}
                y={y}
                width={Math.max(1.5, step * 0.7)}
                height={barH}
                fill={row.netGex >= 0 ? '#4ADE80' : '#F87171'}
                opacity={selected ? 1 : 0.9}
                stroke={selected ? '#F8FAFC' : 'none'}
                strokeWidth={selected ? 1 : 0}
              />
            );
          })}
          {rows.map((row, index) =>
            index % labelEvery === 0 ? (
              <SvgText key={`lbl-${row.strike}`} x={padLeft + index * step} y={height - 6} fontSize={9} fill="#94A3B8">
                {row.strike.toFixed(0)}
              </SvgText>
            ) : null
          )}
        </Svg>
        {tip ? (
          <View pointerEvents="none" style={[styles.tip, { left: tip.left, top: tip.top }]}>
            <Text style={styles.tipStrike}>${tip.row.strike.toFixed(2)}</Text>
            <Text style={[styles.tipValue, { color: tip.row.netGex >= 0 ? '#4ADE80' : '#F87171' }]}>
              GEX {formatExposure(tip.row.netGex)}
            </Text>
            <Text style={styles.tipDex}>DEX {formatExposure(tip.row.netDex)}</Text>
          </View>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: '#111827',
    borderRadius: 14,
    padding: 14,
    borderWidth: 1,
    borderColor: '#1F2937',
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: 8,
  },
  titleBlock: {
    flex: 1,
  },
  title: {
    color: '#F8FAFC',
    fontSize: 16,
    fontWeight: '700',
  },
  regime: {
    fontSize: 12,
    fontWeight: '800',
    marginTop: 2,
    letterSpacing: 0.4,
  },
  note: {
    color: '#94A3B8',
    fontSize: 12,
    lineHeight: 18,
    marginTop: 8,
  },
  meta: {
    color: '#64748B',
    fontSize: 11,
    marginTop: 8,
    marginBottom: 4,
  },
  stats: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 10,
  },
  stat: {
    flex: 1,
    backgroundColor: '#0F172A',
    borderRadius: 10,
    paddingVertical: 8,
    paddingHorizontal: 8,
  },
  statLabel: {
    color: '#94A3B8',
    fontSize: 10,
    fontWeight: '600',
  },
  statValue: {
    fontSize: 13,
    fontWeight: '800',
    marginTop: 3,
  },
  chartTitle: {
    color: '#CBD5E1',
    fontSize: 12,
    fontWeight: '700',
    marginTop: 10,
    marginBottom: 4,
  },
  chartHit: {
    position: 'relative',
    cursor: 'pointer',
  },
  tip: {
    position: 'absolute',
    width: 148,
    minHeight: 58,
    paddingHorizontal: 8,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: '#020617',
    borderWidth: 1,
    borderColor: '#334155',
    zIndex: 2,
  },
  tipStrike: {
    color: '#F8FAFC',
    fontSize: 12,
    fontWeight: '800',
  },
  tipValue: {
    fontSize: 12,
    fontWeight: '700',
    marginTop: 2,
  },
  tipDex: {
    color: '#7DD3FC',
    fontSize: 11,
    fontWeight: '700',
    marginTop: 1,
  },
  toggle: {
    flexDirection: 'row',
    backgroundColor: '#0F172A',
    borderRadius: 9,
    padding: 2,
  },
  toggleBtn: {
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderRadius: 7,
  },
  toggleBtnActive: {
    backgroundColor: '#0284C7',
  },
  toggleText: {
    color: '#94A3B8',
    fontSize: 11,
    fontWeight: '700',
  },
  toggleTextActive: {
    color: '#F8FAFC',
  },
});
