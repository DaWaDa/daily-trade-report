import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import Svg, { Circle, Line, Rect, Text as SvgText } from 'react-native-svg';
import { formatExposure, StrikeExposure } from '../analysis/greeks';
import {
  axisMoney,
  chartSides,
  exposureDomain,
  exposurePlot,
  formatCount,
  formatRange,
  indexAtY,
  labeledStrikes,
  nearestStrikeIndex,
  RANGE_CHOICES,
  rowCenterY,
  splitBar,
  strikesInRange,
  xFor,
  yForPrice,
} from './exposureChart';

type Side = 'gex' | 'dex';

interface ExposureChartProps {
  title: string;
  side: Side;
  rows: StrikeExposure[];
  spot: number;
  flip: number | null;
  callWall: number | null;
  putWall: number | null;
}

function signed(value: number): string {
  return formatExposure(value).replace('-', '−');
}

function pointerY(event: { nativeEvent: { locationY?: number; offsetY?: number } }): number {
  const native = event.nativeEvent;
  if (typeof native.locationY === 'number' && Number.isFinite(native.locationY)) return native.locationY;
  if (typeof native.offsetY === 'number' && Number.isFinite(native.offsetY)) return native.offsetY;
  return Number.NaN;
}

function pointerKind(event: { nativeEvent: { pointerType?: string } }): string {
  return event.nativeEvent.pointerType ?? 'mouse';
}

export function ExposureChart({ title, side, rows, spot, flip, callWall, putWall }: ExposureChartProps) {
  const { width: windowWidth } = useWindowDimensions();
  const [range, setRange] = useState<number>(0.08);
  const [open, setOpen] = useState(false);
  const [boxWidth, setBoxWidth] = useState(0);
  const [selected, setSelected] = useState(0);
  const dragging = useRef(false);
  const narrow = windowWidth < 520;
  const visible = useMemo(() => strikesInRange(rows, spot, range), [rows, spot, range]);
  const strikes = visible.map((row) => row.strike);
  const nearest = nearestStrikeIndex(strikes, spot);

  useEffect(() => {
    setSelected(nearestStrikeIndex(strikes, spot));
  }, [range, spot, rows]);

  const width = Math.max(280, boxWidth > 0 ? boxWidth : windowWidth - 64);
  const rowHeight = narrow ? 4 : 5;
  const sides = visible.map((row) => chartSides(side === 'gex' ? row.callGex : row.callDex, side === 'gex' ? row.putGex : row.putDex));
  const domain = exposureDomain(sides);
  const plot = exposurePlot(visible.length, width, rowHeight, domain);
  const active = visible[selected] ?? null;
  const activeSide = sides[selected] ?? null;
  const labelSet = new Set(labeledStrikes(strikes));
  const zero = xFor(plot, 0);
  const levels = [
    { id: 'spot', price: spot, color: '#38BDF8', dash: undefined, width: 1.6 },
    flip === null ? null : { id: 'flip', price: flip, color: '#FB923C', dash: '5,3', width: 1.25 },
    callWall === null ? null : { id: 'call', price: callWall, color: '#4ADE80', dash: '1.5,2.5', width: 1.25 },
    putWall === null ? null : { id: 'put', price: putWall, color: '#F87171', dash: '1.5,2.5', width: 1.25 },
  ].filter((level): level is NonNullable<typeof level> => level !== null);

  function selectAt(y: number) {
    const index = indexAtY(y, plot, visible.length);
    if (index !== null) setSelected(index);
  }

  const kind = side === 'gex' ? 'GEX' : 'DEX';
  const hint = selected === nearest ? 'nearest spot · tap, or hold and slide' : 'tap, or hold and slide';

  return (
    <View style={styles.card} onLayout={(event) => setBoxWidth(event.nativeEvent.layout.width)}>
      <View style={styles.header}>
        <Text style={styles.title}>{title}</Text>
        <View style={styles.rangeWrap}>
          <Pressable onPress={() => setOpen((value) => !value)} style={styles.rangeButton} accessibilityRole="button">
            <Text style={styles.rangeText}>{formatRange(range)}</Text>
          </Pressable>
          <View style={styles.steppers}>
            <Pressable
              onPress={() => setRange(RANGE_CHOICES[Math.min(RANGE_CHOICES.length - 1, RANGE_CHOICES.indexOf(range as (typeof RANGE_CHOICES)[number]) + 1)] ?? range)}
              accessibilityLabel="Wider strike window"
              style={styles.step}
            >
              <Text style={styles.chevron}>▴</Text>
            </Pressable>
            <Pressable
              onPress={() => setRange(RANGE_CHOICES[Math.max(0, RANGE_CHOICES.indexOf(range as (typeof RANGE_CHOICES)[number]) - 1)] ?? range)}
              accessibilityLabel="Narrower strike window"
              style={styles.step}
            >
              <Text style={styles.chevron}>▾</Text>
            </Pressable>
          </View>
          {open ? (
            <View style={styles.menu}>
              {RANGE_CHOICES.map((choice) => (
                <Pressable
                  key={choice}
                  onPress={() => {
                    setRange(choice);
                    setOpen(false);
                  }}
                  style={[styles.menuItem, choice === range && styles.menuItemOn]}
                >
                  <Text style={[styles.menuText, choice === range && styles.menuTextOn]}>{formatRange(choice)}</Text>
                </Pressable>
              ))}
            </View>
          ) : null}
        </View>
      </View>

      <View style={styles.legend}>
        <LegendItem color="#38BDF8" label={`Spot ${spot.toFixed(2)}`} />
        <LegendItem color="#FB923C" label={`Flip ${flip === null ? '—' : flip.toFixed(2)}`} dashed />
        <LegendItem color="#4ADE80" label={`Call wall ${callWall === null ? '—' : callWall.toFixed(2)}`} dotted />
        <LegendItem color="#F87171" label={`Put wall ${putWall === null ? '—' : putWall.toFixed(2)}`} dotted />
      </View>

      {active && activeSide ? (
        <View style={styles.readout}>
          <Text style={styles.readLine}>
            <Text style={styles.readLabel}>Strike </Text>
            <Text style={styles.readStrong}>{active.strike.toFixed(0)}   </Text>
            <Text style={styles.readLabel}>Call {kind} </Text>
            <Text style={styles.callText}>{signed(activeSide.call)}   </Text>
            <Text style={styles.readLabel}>Put {kind} </Text>
            <Text style={styles.putText}>{signed(activeSide.put)}</Text>
          </Text>
          <Text style={styles.readLine}>
            <Text style={styles.readLabel}>Net </Text>
            <Text style={{ color: activeSide.net >= 0 ? '#4ADE80' : '#F87171', fontWeight: '800' }}>{signed(activeSide.net)}   </Text>
            <Text style={styles.readLabel}>OI </Text>
            <Text style={styles.readStrong}>
              {formatCount(active.callOi)} C · {formatCount(active.putOi)} P
            </Text>
          </Text>
          <Text style={styles.hint}>{hint}</Text>
        </View>
      ) : (
        <Text style={styles.hint}>No strikes in this window.</Text>
      )}

      {visible.length > 0 ? (
        <View
          accessibilityRole="adjustable"
          accessibilityLabel={`${title}. Higher strikes are up. Tap or slide to read a strike.`}
          style={[styles.plot, { width, height: plot.height }, { touchAction: 'none' } as object]}
          onPointerDown={(event) => {
            dragging.current = true;
            const node = event.currentTarget as unknown as { setPointerCapture?: (id: number) => void };
            const pointerId = (event.nativeEvent as { pointerId?: number }).pointerId;
            if (pointerId !== undefined) node.setPointerCapture?.(pointerId);
            selectAt(pointerY(event));
          }}
          onPointerMove={(event) => {
            if (pointerKind(event) === 'mouse' || dragging.current) selectAt(pointerY(event));
          }}
          onPointerUp={() => {
            dragging.current = false;
          }}
          onPointerCancel={() => {
            dragging.current = false;
          }}
        >
          <Svg width={width} height={plot.height}>
            {domain.ticks.map((tick) => (
              <Line
                key={`grid-${tick}`}
                x1={xFor(plot, tick)}
                y1={plot.padTop}
                x2={xFor(plot, tick)}
                y2={plot.height - plot.padBottom}
                stroke="#1F2937"
                strokeWidth={1}
              />
            ))}
            <Line x1={zero} y1={plot.padTop} x2={zero} y2={plot.height - plot.padBottom} stroke="#64748B" strokeWidth={1.25} />
            {levels.map((level) => {
              const y = yForPrice(plot, strikes, level.price);
              if (y === null) return null;
              return (
                <Line
                  key={level.id}
                  x1={plot.plotLeft}
                  y1={y}
                  x2={width - 2}
                  y2={y}
                  stroke={level.color}
                  strokeWidth={level.width}
                  strokeDasharray={level.dash}
                />
              );
            })}
            {visible.map((row, index) => {
              const y = rowCenterY(plot, index, visible.length);
              const sideValues = sides[index];
              const bar = splitBar(plot, y, sideValues.call, sideValues.put, sideValues.net);
              const on = index === selected;
              return (
                <React.Fragment key={row.strike}>
                  {on ? (
                    <Rect x={plot.plotLeft} y={y - plot.rowHeight / 2} width={plot.plotRight - plot.plotLeft} height={plot.rowHeight} fill="#172033" />
                  ) : null}
                  {bar.put.width > 0.4 ? (
                    <Rect x={bar.put.x} y={bar.put.y} width={bar.put.width} height={bar.put.height} fill="#F87171" />
                  ) : null}
                  {bar.call.width > 0.4 ? (
                    <Rect x={bar.call.x} y={bar.call.y} width={bar.call.width} height={bar.call.height} fill="#4ADE80" />
                  ) : null}
                  <Circle cx={bar.dot.cx} cy={bar.dot.cy} r={Math.max(1.15, plot.rowHeight * 0.34)} fill="#F8FAFC" />
                </React.Fragment>
              );
            })}
            {domain.ticks.map((tick) => {
              const x = xFor(plot, tick);
              const anchor = x < plot.plotLeft + 28 ? 'start' : x > plot.plotRight - 28 ? 'end' : 'middle';
              return (
                <SvgText key={`tick-${tick}`} x={x} y={12} fill="#94A3B8" fontSize={10} textAnchor={anchor}>
                  {axisMoney(tick)}
                </SvgText>
              );
            })}
            {visible.map((row, index) =>
              labelSet.has(row.strike) ? (
                <SvgText
                  key={`lbl-${row.strike}`}
                  x={plot.plotLeft - 4}
                  y={rowCenterY(plot, index, visible.length) + 3}
                  fill={index === selected ? '#F8FAFC' : '#94A3B8'}
                  fontSize={10}
                  textAnchor="end"
                >
                  {row.strike.toFixed(0)}
                </SvgText>
              ) : null
            )}
          </Svg>
        </View>
      ) : null}
    </View>
  );
}

function LegendItem({ color, label, dashed, dotted }: { color: string; label: string; dashed?: boolean; dotted?: boolean }) {
  return (
    <View style={styles.legendItem}>
      <Svg width={16} height={8}>
        <Line x1={0} y1={4} x2={16} y2={4} stroke={color} strokeWidth={1.6} strokeDasharray={dotted ? '1.2,1.8' : dashed ? '4,2' : undefined} />
      </Svg>
      <Text style={styles.legendText}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: '#111827',
    borderRadius: 14,
    padding: 12,
    borderWidth: 1,
    borderColor: '#1F2937',
    overflow: 'visible',
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 8,
  },
  title: {
    color: '#F8FAFC',
    fontSize: 16,
    fontWeight: '700',
  },
  rangeWrap: {
    position: 'relative',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
  },
  rangeButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#0F172A',
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderWidth: 1,
    borderColor: '#334155',
  },
  rangeText: {
    color: '#E2E8F0',
    fontSize: 12,
    fontWeight: '700',
  },
  chevrons: {
    alignItems: 'center',
  },
  steppers: {
    alignItems: 'center',
  },
  step: {
    paddingHorizontal: 4,
    minWidth: 16,
    alignItems: 'center',
  },
  chevron: {
    color: '#94A3B8',
    fontSize: 9,
    lineHeight: 11,
    fontWeight: '700',
  },
  menu: {
    position: 'absolute',
    top: 30,
    right: 0,
    zIndex: 20,
    backgroundColor: '#0F172A',
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#334155',
    minWidth: 88,
    paddingVertical: 4,
  },
  menuItem: {
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  menuItemOn: {
    backgroundColor: '#172554',
  },
  menuText: {
    color: '#CBD5E1',
    fontSize: 12,
    fontWeight: '700',
  },
  menuTextOn: {
    color: '#F8FAFC',
  },
  legend: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 8,
  },
  legendItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  legendText: {
    color: '#CBD5E1',
    fontSize: 11,
    fontWeight: '600',
  },
  readout: {
    marginTop: 8,
    gap: 2,
  },
  readLine: {
    color: '#94A3B8',
    fontSize: 12,
    lineHeight: 18,
  },
  readLabel: {
    color: '#94A3B8',
    fontSize: 12,
  },
  readStrong: {
    color: '#F8FAFC',
    fontSize: 12,
    fontWeight: '800',
  },
  callText: {
    color: '#4ADE80',
    fontSize: 12,
    fontWeight: '800',
  },
  putText: {
    color: '#F87171',
    fontSize: 12,
    fontWeight: '800',
  },
  hint: {
    color: '#64748B',
    fontSize: 11,
    marginTop: 2,
  },
  plot: {
    marginTop: 6,
    cursor: 'pointer',
  },
});
