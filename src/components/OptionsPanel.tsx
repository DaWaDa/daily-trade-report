import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import Svg, { Line, Rect, Text as SvgText } from 'react-native-svg';
import { ExpiryBook, formatExposure, OptionsPositioning } from '../analysis/greeks';
import { separateLabelYs } from '../utils/chartLayout';
import { barBox, gexLadder, ladderIndexAt, splitPriceMarkers, tooltipOrigin, yForStrike } from './gexTooltip';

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

function pointerY(event: { nativeEvent: { locationY?: number; offsetY?: number } }): number {
  const native = event.nativeEvent;
  if (typeof native.locationY === 'number' && Number.isFinite(native.locationY)) return native.locationY;
  if (typeof native.offsetY === 'number' && Number.isFinite(native.offsetY)) return native.offsetY;
  return Number.NaN;
}

function priceText(price: number): string {
  return Number.isInteger(price) ? price.toFixed(0) : price.toFixed(1);
}

function pointerKind(event: { nativeEvent: { pointerType?: string } }): string {
  return event.nativeEvent.pointerType ?? 'mouse';
}

function GexBars({ book, spot }: { book: ExpiryBook; spot: number }) {
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();
  const [boxWidth, setBoxWidth] = useState(0);
  const [hover, setHover] = useState<number | null>(null);
  const [pinned, setPinned] = useState<number | null>(null);
  const chartRef = useRef<React.ComponentRef<typeof View>>(null);
  const scrollRef = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const centered = useRef(false);
  const rows = useMemo(
    () => book.byStrike.filter((row) => Math.abs(row.strike - spot) / spot <= 0.05),
    [book.byStrike, spot]
  );
  const narrow = windowWidth < 520;
  const rowHeight = narrow ? 22 : 18;
  const strikeFont = narrow ? 12 : 11;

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

  const width = Math.max(280, boxWidth > 0 ? boxWidth : windowWidth - 64);
  const markers = [
    { id: 'spot', price: spot, label: 'SPOT', color: '#7DD3FC', dash: undefined, width: 1.5 },
    book.gammaFlip === null ? null : { id: 'flip', price: book.gammaFlip, label: 'FLIP', color: '#F0ABFC', dash: '4,3', width: 1 },
    book.callWall === null ? null : { id: 'call', price: book.callWall, label: 'CALL', color: '#C084FC', dash: '3,2', width: 1 },
    book.putWall === null ? null : { id: 'put', price: book.putWall, label: 'PUT', color: '#FB923C', dash: '3,2', width: 1 },
  ].filter((marker): marker is NonNullable<typeof marker> => marker !== null);
  const low = rows[0]?.strike ?? spot;
  const high = rows[rows.length - 1]?.strike ?? spot;
  const split = splitPriceMarkers(markers, low, high);
  const ladder = gexLadder(rows.length, width, rowHeight, { labelWidth: narrow ? 46 : 50, gutter: narrow ? 78 : 86 });
  const peak = Math.max(...rows.map((row) => Math.abs(row.netGex)), 1);
  const strikes = rows.map((row) => row.strike);
  const spotY = yForStrike(ladder, strikes, spot);
  const viewport = Math.min(ladder.height, Math.max(240, Math.min(460, Math.round(windowHeight * 0.46))));

  useEffect(() => {
    centered.current = false;
  }, [book, spot]);

  function centerOnSpot() {
    if (centered.current || spotY === null) return;
    const node = scrollRef.current as unknown as {
      scrollTop?: number;
      scrollHeight?: number;
      clientHeight?: number;
      scrollTo?: (opts: { y: number; animated: boolean }) => void;
    } | null;
    if (!node || (node.scrollHeight ?? 0) <= (node.clientHeight ?? 0) + 20) return;
    const raw = Math.max(0, spotY - viewport / 2);
    const y = ladder.padTop + Math.max(0, Math.round((raw - ladder.padTop) / rowHeight) * rowHeight);
    if (typeof node.scrollTop === 'number') node.scrollTop = y;
    node.scrollTo?.({ y, animated: false });
    centered.current = true;
  }

  useEffect(() => {
    centerOnSpot();
  }, [spotY, viewport, boxWidth, book, spot]);

  if (rows.length === 0) return <Text style={styles.note}>No strikes inside 5% of spot.</Text>;

  const activeIndex = hover ?? pinned;
  const active = activeIndex === null ? null : rows[activeIndex] ?? null;
  const tip =
    active === null || activeIndex === null
      ? null
      : {
          row: active,
          ...tooltipOrigin({
            rowCenter: rowTopFor(ladder, activeIndex, rows.length),
            zeroX: ladder.zeroX,
            positive: active.netGex >= 0,
            tipWidth: narrow ? 136 : 148,
            tipHeight: 62,
            chartWidth: Math.max(220, width - (narrow ? 20 : 8)),
            chartHeight: ladder.height,
          }),
        };

  function indexAt(y: number): number | null {
    return ladderIndexAt(y, ladder, rows.length);
  }

  const insideYs = separateLabelYs(
    split.inside.map((marker) => yForStrike(ladder, strikes, marker.price) ?? ladder.padTop),
    13,
    ladder.padTop + 10,
    ladder.height - ladder.padBottom - 2
  );

  return (
    <View onLayout={(event) => setBoxWidth(event.nativeEvent.layout.width)}>
      <Text style={styles.chartTitle}>Net GEX by strike · ±5% of spot</Text>
      <Text style={styles.chartHint}>Strikes ascend upward. Green extends right of zero, red extends left.</Text>
      <View style={styles.ladderFrame}>
      <ScrollView
        ref={scrollRef}
        style={{ height: Math.min(viewport, ladder.height) }}
        onLayout={centerOnSpot}
        nestedScrollEnabled
        showsVerticalScrollIndicator
      >
        <View
          accessibilityRole="adjustable"
          accessibilityLabel="Net gamma by strike, higher strikes toward the top. Hover or tap a bar for its strike, GEX, and delta."
          ref={chartRef}
          style={[styles.chartHit, { width, height: ladder.height }]}
          onPointerMove={(event) => setHover(indexAt(pointerY(event)))}
          onPointerLeave={(event) => {
            setHover(null);
            if (pointerKind(event) !== 'touch') setPinned(null);
          }}
          onPointerDown={(event) => {
            event.stopPropagation();
            setPinned(indexAt(pointerY(event)));
          }}
        >
          <Svg width={width} height={ladder.height} viewBox={`0 0 ${width} ${ladder.height}`}>
            <Line x1={ladder.zeroX} y1={ladder.padTop} x2={ladder.zeroX} y2={ladder.height - ladder.padBottom} stroke="#334155" strokeWidth={1} />
            {rows.map((row, index) => {
              const box = barBox(ladder, index, rows.length, row.netGex, peak);
              if (box.width <= 0) return null;
              const selected = index === activeIndex;
              return (
                <Rect
                  key={row.strike}
                  x={box.x}
                  y={box.y}
                  width={box.width}
                  height={box.height}
                  rx={2}
                  fill={row.netGex >= 0 ? '#4ADE80' : '#F87171'}
                  opacity={selected ? 1 : 0.9}
                  stroke={selected ? '#F8FAFC' : 'none'}
                  strokeWidth={selected ? 1 : 0}
                />
              );
            })}
            {rows.map((row, index) => (
              <SvgText
                key={`lbl-${row.strike}`}
                x={ladder.plotLeft - 6}
                y={rowTopFor(ladder, index, rows.length) + 4}
                fontSize={strikeFont}
                fill="#CBD5E1"
                textAnchor="end"
              >
                {priceText(row.strike)}
              </SvgText>
            ))}
            {split.inside.map((marker, index) => (
              <LevelMark
                key={marker.id}
                marker={marker}
                y={yForStrike(ladder, strikes, marker.price) ?? ladder.padTop}
                labelY={insideYs[index] ?? ladder.padTop}
                plotLeft={ladder.plotLeft}
                plotRight={ladder.plotRight}
              />
            ))}
          </Svg>
          {tip ? (
            <View pointerEvents="none" style={[styles.tip, { left: tip.left, top: tip.top, width: narrow ? 136 : 148 }]}>
              <Text style={styles.tipStrike}>${tip.row.strike.toFixed(2)}</Text>
              <Text style={[styles.tipValue, { color: tip.row.netGex >= 0 ? '#4ADE80' : '#F87171' }]}>
                GEX {formatExposure(tip.row.netGex)}
              </Text>
              <Text style={styles.tipDex}>DEX {formatExposure(tip.row.netDex)}</Text>
            </View>
          ) : null}
        </View>
      </ScrollView>
      {split.above.map((marker, index) => (
        <View key={marker.id} pointerEvents="none" style={[styles.edgeChip, { top: 4 + index * 18, borderColor: marker.color }]}>
          <Text style={[styles.edgeChipText, { color: marker.color }]}>
            {marker.label} {priceText(marker.price)}
          </Text>
        </View>
      ))}
      {split.below.map((marker, index) => (
        <View key={marker.id} pointerEvents="none" style={[styles.edgeChip, { bottom: 4 + index * 18, borderColor: marker.color }]}>
          <Text style={[styles.edgeChipText, { color: marker.color }]}>
            {marker.label} {priceText(marker.price)}
          </Text>
        </View>
      ))}
      </View>
    </View>
  );
}

function rowTopFor(ladder: { padTop: number; rowHeight: number }, indexFromBottom: number, count: number): number {
  return ladder.padTop + (count - 1 - indexFromBottom) * ladder.rowHeight + ladder.rowHeight / 2;
}

function LevelMark({
  marker,
  y,
  labelY,
  plotLeft,
  plotRight,
}: {
  marker: { label: string; price: number; color: string; dash?: string; width: number };
  y: number;
  labelY: number;
  plotLeft: number;
  plotRight: number;
}) {
  const text = `${marker.label} ${priceText(marker.price)}`;
  return (
    <>
      <Line
        x1={plotLeft}
        y1={y}
        x2={plotRight}
        y2={y}
        stroke={marker.color}
        strokeWidth={marker.width}
        strokeDasharray={marker.dash}
      />
      <Rect x={plotRight + 3} y={labelY - 9} width={Math.max(44, text.length * 5.6)} height={13} rx={2} fill="#0B1120" />
      <SvgText x={plotRight + 5} y={labelY} fontSize={10} fill={marker.color} fontWeight="700">
        {text}
      </SvgText>
    </>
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
  },
  chartHint: {
    color: '#64748B',
    fontSize: 11,
    marginTop: 2,
    marginBottom: 6,
  },
  ladderFrame: {
    position: 'relative',
  },
  edgeChip: {
    position: 'absolute',
    right: 6,
    backgroundColor: '#0B1120',
    borderRadius: 6,
    borderWidth: 1,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  edgeChipText: {
    fontSize: 10,
    fontWeight: '800',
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
