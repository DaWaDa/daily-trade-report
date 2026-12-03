import React, { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import Svg, { Line, Rect, Text as SvgText } from 'react-native-svg';
import { optionChartLevels, type OptionsPositioning } from '../analysis/greeks';
import { formatLevelPrice } from '../analysis/levels';
import { IntradayBar, KeyLevel } from '../types/trading';
import { separateLabelYs } from '../utils/chartLayout';
import { formatDisplayDate, formatEtTime } from '../utils/dates';
import { aggregateIntraday, latestSessionBars } from '../utils/intraday';

interface SpyChartProps {
  bars: IntradayBar[];
  levels: KeyLevel[];
  lastPrice: number;
  options?: OptionsPositioning | null;
}

type Timeframe = 5 | 10;

function PinnedLabel({
  marker,
  y,
  width,
}: {
  marker: { id: string; text: string; color: string };
  y: number;
  width: number;
}) {
  const textWidth = marker.text.length * 5.6 + 8;
  return (
    <React.Fragment>
      <Rect
        x={width - textWidth - 2}
        y={y - 11}
        width={textWidth}
        height={14}
        rx={3}
        fill="#0B1120"
        stroke={marker.color}
        strokeOpacity={0.8}
      />
      <SvgText x={width - 6} y={y} fontSize={10} fill={marker.color} fontWeight="700" textAnchor="end">
        {marker.text}
      </SvgText>
    </React.Fragment>
  );
}

function labelText(level: KeyLevel): string {
  const price = formatLevelPrice(level.price);
  return level.label ? `${price} ${level.label}` : price;
}

export const SpyChart: React.FC<SpyChartProps> = ({ bars, levels, lastPrice, options }) => {
  const windowWidth = useWindowDimensions().width;
  const [timeframe, setTimeframe] = useState<Timeframe>(5);
  const [boxWidth, setBoxWidth] = useState(0);

  const session = useMemo(() => latestSessionBars(bars), [bars]);
  const visible = useMemo(() => {
    const aggregated = timeframe === 10 ? aggregateIntraday(session, 10) : session;
    return aggregated.slice(-160);
  }, [session, timeframe]);

  const above = levels.filter((level) => level.price > lastPrice);
  const below = levels.filter((level) => level.price < lastPrice);

  if (visible.length === 0 || !Number.isFinite(lastPrice)) {
    return (
      <View style={styles.container}>
        <Text style={styles.chartTitle}>SPY chart</Text>
        <Text style={styles.empty}>Intraday bars are not in this report yet.</Text>
      </View>
    );
  }

  const width = Math.max(280, (boxWidth > 0 ? boxWidth : windowWidth - 32) - 24);
  const height = Math.max(390, Math.min(500, Math.round(width * 0.92)));
  const keyMarkers = levels.map((level) => ({
    id: level.id,
    price: level.price,
    text: labelText(level),
    color: level.price > lastPrice ? '#FCA5A5' : '#86EFAC',
    dash: '4,3',
  }));
  const optionMarkers = optionChartLevels(options ?? null).map((level) => ({
    id: level.id,
    price: level.price,
    text: `${level.price.toFixed(0)} ${level.label}`,
    color: level.color,
    dash: '1,3',
  }));
  const gutter = Math.min(
    128,
    Math.max(78, ...keyMarkers.map((marker) => marker.text.length * 5.8 + 10), ...optionMarkers.map((marker) => marker.text.length * 5.8 + 10), 78)
  );
  const padLeft = 8;
  const padTop = 12;
  const padBottom = 22;
  const plotW = width - padLeft - gutter;
  const plotH = height - padTop - padBottom;
  const keyPrices = [
    ...visible.map((bar) => bar.high),
    ...visible.map((bar) => bar.low),
    ...keyMarkers.map((marker) => marker.price),
    lastPrice,
  ];
  const rawMin = Math.min(...keyPrices);
  const rawMax = Math.max(...keyPrices);
  const rawSpan = Math.max(0.2, rawMax - rawMin);
  const minPrice = rawMin - rawSpan * 0.06;
  const maxPrice = rawMax + rawSpan * 0.06;
  const span = Math.max(0.2, maxPrice - minPrice);
  const yForPrice = (price: number) => padTop + ((maxPrice - price) / span) * plotH;
  const insideOptions = optionMarkers.filter((marker) => marker.price >= minPrice && marker.price <= maxPrice);
  const pinnedHigh = optionMarkers.filter((marker) => marker.price > maxPrice);
  const pinnedLow = optionMarkers.filter((marker) => marker.price < minPrice);
  const levelMarkers = [...keyMarkers, ...insideOptions];
  const labelYs = separateLabelYs(
    levelMarkers.map((marker) => yForPrice(marker.price)),
    16,
    padTop + 10 + pinnedHigh.length * 16,
    height - padBottom - 2 - pinnedLow.length * 16
  );
  const lastY = yForPrice(lastPrice);
  const stepX = plotW / visible.length;
  const candleW = Math.max(1.4, Math.min(6, stepX * 0.62));
  const sessionLabel = formatDisplayDate(visible[visible.length - 1].date);

  return (
    <View style={styles.container} onLayout={(event) => setBoxWidth(event.nativeEvent.layout.width)}>
      <View style={styles.legendRow}>
        <View style={styles.titleBlock}>
          <Text style={styles.chartTitle}>
            SPY {timeframe}-minute · {sessionLabel}
          </Text>
          <Text style={styles.chartMeta}>
            {above.length} above · {below.length} below
            {options ? ' · CALL / PUT / FLIP' : ''}
          </Text>
        </View>
        <View style={styles.toggle}>
          {([5, 10] as Timeframe[]).map((option) => {
            const active = timeframe === option;
            return (
              <Pressable
                key={option}
                onPress={() => setTimeframe(option)}
                style={[styles.toggleBtn, active && styles.toggleBtnActive]}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
              >
                <Text style={[styles.toggleText, active && styles.toggleTextActive]}>{option}m</Text>
              </Pressable>
            );
          })}
        </View>
      </View>

      <Svg width="100%" height={height} viewBox={`0 0 ${width} ${height}`}>
        <Line
          x1={padLeft}
          y1={lastY}
          x2={padLeft + plotW}
          y2={lastY}
          stroke="#7DD3FC"
          strokeWidth={1.5}
        />
        <Rect x={padLeft + 2} y={lastY - 16} width={78} height={14} rx={3} fill="#0B1120" stroke="#7DD3FC" strokeOpacity={0.7} />
        <SvgText x={padLeft + 6} y={lastY - 5} fontSize={10} fill="#7DD3FC" fontWeight="700">
          {`${lastPrice.toFixed(2)} LAST`}
        </SvgText>

        {levelMarkers.map((marker, index) => {
          const y = yForPrice(marker.price);
          const labelY = labelYs[index];
          const textWidth = marker.text.length * 5.6 + 8;
          return (
            <React.Fragment key={marker.id}>
              <Line
                x1={padLeft}
                y1={y}
                x2={padLeft + plotW}
                y2={y}
                stroke={marker.color}
                strokeWidth={1}
                strokeDasharray={marker.dash}
                strokeOpacity={0.9}
              />
              {Math.abs(labelY - y) > 7 && (
                <Line
                  x1={padLeft + plotW}
                  y1={y}
                  x2={padLeft + plotW + 6}
                  y2={labelY - 3}
                  stroke={marker.color}
                  strokeWidth={0.8}
                  strokeOpacity={0.8}
                />
              )}
              <Rect
                x={width - textWidth - 2}
                y={labelY - 11}
                width={textWidth}
                height={14}
                rx={3}
                fill="#0B1120"
                stroke={marker.color}
                strokeOpacity={0.45}
              />
              <SvgText
                x={width - 6}
                y={labelY}
                fontSize={10}
                fill={marker.color}
                fontWeight="700"
                textAnchor="end"
              >
                {marker.text}
              </SvgText>
            </React.Fragment>
          );
        })}

        {pinnedHigh.map((marker, index) => (
          <PinnedLabel key={marker.id} marker={marker} y={padTop + 12 + index * 16} width={width} />
        ))}
        {pinnedLow.map((marker, index) => (
          <PinnedLabel
            key={marker.id}
            marker={marker}
            y={height - padBottom - 2 - (pinnedLow.length - 1 - index) * 16}
            width={width}
          />
        ))}

        {visible.map((bar, index) => {
          const xCenter = padLeft + index * stepX + stepX / 2;
          const up = bar.close >= bar.open;
          const color = up ? '#22C55E' : '#EF4444';
          const bodyTop = Math.min(yForPrice(bar.open), yForPrice(bar.close));
          const bodyHeight = Math.max(1.2, Math.abs(yForPrice(bar.close) - yForPrice(bar.open)));
          return (
            <React.Fragment key={`${bar.time}`}>
              <Line
                x1={xCenter}
                y1={yForPrice(bar.high)}
                x2={xCenter}
                y2={yForPrice(bar.low)}
                stroke={color}
                strokeWidth={1}
              />
              <Rect
                x={xCenter - candleW / 2}
                y={bodyTop}
                width={candleW}
                height={bodyHeight}
                fill={color}
              />
            </React.Fragment>
          );
        })}

        <SvgText x={padLeft} y={height - 5} fontSize={10} fill="#94A3B8">
          {formatEtTime(visible[0].time)}
        </SvgText>
        <SvgText x={padLeft + plotW / 2 - 16} y={height - 5} fontSize={10} fill="#94A3B8">
          {formatEtTime(visible[Math.floor(visible.length / 2)].time)}
        </SvgText>
        <SvgText x={padLeft + plotW - 36} y={height - 5} fontSize={10} fill="#94A3B8">
          {formatEtTime(visible[visible.length - 1].time)}
        </SvgText>
      </Svg>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    backgroundColor: '#111827',
    borderRadius: 14,
    padding: 12,
    borderWidth: 1,
    borderColor: '#1F2937',
  },
  legendRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
    gap: 8,
  },
  titleBlock: {
    flex: 1,
  },
  chartTitle: {
    color: '#E2E8F0',
    fontSize: 13,
    fontWeight: '700',
  },
  chartMeta: {
    color: '#94A3B8',
    fontSize: 11,
    marginTop: 2,
  },
  empty: {
    color: '#94A3B8',
    fontSize: 13,
    marginTop: 8,
  },
  toggle: {
    flexDirection: 'row',
    backgroundColor: '#0F172A',
    borderRadius: 9,
    padding: 2,
  },
  toggleBtn: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 7,
  },
  toggleBtnActive: {
    backgroundColor: '#0284C7',
  },
  toggleText: {
    color: '#94A3B8',
    fontSize: 12,
    fontWeight: '700',
  },
  toggleTextActive: {
    color: '#F8FAFC',
  },
});
