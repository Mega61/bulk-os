import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { fmtDay } from './format';
import { C, S, T } from './theme';

export type ChartPoint = { day: string; value: number; dot?: number };

const DAY = 86_400_000;
const AXIS = 40;

/** Round, evenly spaced y ticks that cover min–max. */
export function ticks(min: number, max: number, want = 3) {
  const span = Math.max(max - min, 0.5);
  const step = [0.2, 0.5, 1, 2, 5, 10, 20, 50, 100].find((s) => span / s <= want) ?? 200;
  const lo = Math.floor(min / step) * step;
  const out: number[] = [];
  for (let v = lo; v < max + step - 1e-9; v += step) out.push(Math.round(v * 10) / 10);
  return out.length > 1 ? out : [lo, lo + step];
}

/** One line over time; `dot` is the raw reading behind it. Touch or drag to read a day. */
export function TrendChart({ points, unit, height = 160, dotLabel }: { points: ChartPoint[]; unit: string; height?: number; dotLabel?: string }) {
  const [width, setWidth] = useState(0);
  const [at, setAt] = useState<number | null>(null);
  if (points.length < 2) return null;
  const x0 = Date.parse(points[0].day);
  const span = Math.max(DAY, Date.parse(points[points.length - 1].day) - x0);
  const all = points.flatMap((p) => (p.dot === undefined ? [p.value] : [p.value, p.dot]));
  const ys = ticks(Math.min(...all), Math.max(...all));
  const lo = ys[0];
  const hi = ys[ys.length - 1];
  const plotW = Math.max(0, width - AXIS - 6);
  const x = (p: ChartPoint) => ((Date.parse(p.day) - x0) / span) * plotW;
  const y = (v: number) => height - ((v - lo) / (hi - lo)) * height;
  const pick = (px: number) => {
    let best = 0;
    points.forEach((p, i) => {
      if (Math.abs(x(p) - px) < Math.abs(x(points[best]) - px)) best = i;
    });
    setAt(best);
  };
  const sel = at !== null ? points[at] : undefined;

  return (
    <View onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
      <Text style={[T.label, { minHeight: 18, color: sel ? C.text : C.muted }]}>
        {sel ? `${fmtDay(sel.day)} · ${sel.value} ${unit}${sel.dot !== undefined && dotLabel ? ` · ${dotLabel} ${sel.dot}` : ''}` : 'Touch the chart to read a day'}
      </Text>
      <View style={{ height: height + 12, marginTop: S.sm }}>
        {ys.map((v) => (
          <View key={v} style={[styles.grid, { top: 6 + y(v) }]} pointerEvents="none">
            <Text style={[T.caption, styles.tick]}>{v}</Text>
            <View style={styles.rule} />
          </View>
        ))}
        {width ? (
          <View
            style={{ position: 'absolute', left: AXIS, top: 6, width: plotW, height }}
            onStartShouldSetResponder={() => true}
            onMoveShouldSetResponder={() => true}
            onResponderGrant={(e) => pick(e.nativeEvent.locationX)}
            onResponderMove={(e) => pick(e.nativeEvent.locationX)}>
            {/* Children ignore touches so locationX is always relative to the plot. */}
            <View style={StyleSheet.absoluteFill} pointerEvents="none">
              {points.map((p, i) => (p.dot === undefined ? null : <View key={i} style={[styles.dot, { left: x(p) - 3, top: y(p.dot) - 3 }]} />))}
              {points.slice(1).map((p, i) => {
                const a = points[i];
                const dx = x(p) - x(a);
                const dy = y(p.value) - y(a.value);
                const len = Math.hypot(dx, dy);
                return (
                  <View
                    key={p.day}
                    style={[
                      styles.line,
                      { width: len + 1, left: (x(a) + x(p)) / 2 - len / 2, top: (y(a.value) + y(p.value)) / 2 - 1, transform: [{ rotate: `${Math.atan2(dy, dx)}rad` }] },
                    ]}
                  />
                );
              })}
              {sel ? <View style={[styles.cross, { left: x(sel), height }]} /> : null}
              {sel ? <View style={[styles.pin, { left: x(sel) - 6, top: y(sel.value) - 6 }]} /> : null}
            </View>
          </View>
        ) : null}
      </View>
      <View style={styles.xAxis}>
        <Text style={T.caption}>{fmtDay(points[0].day)}</Text>
        <Text style={T.caption}>{fmtDay(points[points.length - 1].day)}</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  grid: { position: 'absolute', left: 0, right: 0, flexDirection: 'row', alignItems: 'center', height: 0 },
  tick: { width: AXIS - 6, textAlign: 'right', marginRight: 6 },
  rule: { flex: 1, height: 1, backgroundColor: C.lineSoft },
  dot: { position: 'absolute', width: 6, height: 6, borderRadius: 3, backgroundColor: C.faint },
  line: { position: 'absolute', height: 2, borderRadius: 1, backgroundColor: C.text },
  cross: { position: 'absolute', top: 0, width: 1, backgroundColor: C.line },
  pin: { position: 'absolute', width: 12, height: 12, borderRadius: 6, backgroundColor: C.text, borderWidth: 2, borderColor: C.bg },
  xAxis: { flexDirection: 'row', justifyContent: 'space-between', paddingLeft: AXIS, marginTop: 2 },
});
