import { useState } from 'react';
import { Text, Pressable, View } from 'react-native';
import Feather from '@expo/vector-icons/Feather';
import { useNavigation, type NavigationProp } from '@react-navigation/native';
import { ranges, period, shift, sum, measure, type Entry } from '../utils/history';
import { parseDate, formatDay, cleanTitle } from '../utils/training';
import type { RootTabParamList } from '../types';
import { C, ui, Panel, Gradient, Track } from './TrainingUI';
const palette: Record<string, string> = {
  Run: '#ad9bff',
  Bike: '#678bff',
  Swim: '#62daca',
  Strength: '#ffa87d',
  Brick: '#e384c8',
  Session: '#abaeba',
};
export function Switch({
  labels,
  index,
  pick,
}: {
  labels: string[];
  index: number;
  pick: (i: number) => void;
}) {
  return (
    <View style={{ flexDirection: 'row', padding: 4, backgroundColor: '#eeedeb', borderRadius: 15 }}>
      {labels.map((label, i) => (
        <Pressable
          accessibilityState={{ selected: index === i }}
          key={label}
          onPress={() => pick(i)}
          style={{
            flex: 1,
            borderRadius: 12,
            backgroundColor: index === i ? 'white' : 'transparent',
            paddingVertical: 10,
          }}
        >
          <Text
            style={[ui.label, { textAlign: 'center', fontSize: 13, color: index === i ? C.ink : C.gray }]}
          >
            {label}
          </Text>
        </Pressable>
      ))}
    </View>
  );
}
export function Volume({ today, log }: { today: string; log: Entry[] }) {
  const nav = useNavigation<NavigationProp<RootTabParamList>>();
  const [range, setRange] = useState(0),
    [offset, setOffset] = useState(0),
    [metric, setMetric] = useState(0),
    [sport, filter] = useState(''),
    [bucket, open] = useState<number | null>(null);
  const cuts = period(today, range, offset),
    last = cuts.length - 1,
    prior = period(today, range, offset + 1);
  const window = (a: string, b: string) => log.filter((e) => e.date >= a && e.date < b);
  const all = window(cuts[0], cuts[last]),
    selected = (e: Entry) => !sport || e.sport === sport;
  const rows = all.filter(selected),
    prev = window(prior[0], cuts[0]).filter(selected);
  const total = sum(rows, metric),
    base = sum(prev, metric);
  const groups = Array.from(new Set([...all.map((e) => e.sport), ...(sport ? [sport] : [])])).sort();
  const by = (r: Entry[], s: string) => r.filter((e) => e.sport === s);
  const bars = cuts.slice(0, last).map((a, i) => rows.filter((e) => e.date >= a && e.date < cuts[i + 1]));
  const max = Math.max(1, ...bars.map((b) => sum(b, metric)));
  const label = (d: string) =>
    parseDate(d).toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      ...(range === 3 || offset ? { year: '2-digit' } : {}),
    });
  const title = (i: number) =>
    range === 0 ? formatDay(cuts[i]) : label(cuts[i]) + ' – ' + label(shift(cuts[i + 1], -1));
  const detail = bucket === null ? [] : bucket === -1 ? rows : bars[bucket];
  return (
    <>
      <Switch
        labels={ranges}
        index={range}
        pick={(i) => {
          setRange(i);
          setOffset(0);
        }}
      />
      <View style={ui.spread}>
        <Pressable accessibilityLabel="Earlier period" hitSlop={10} onPress={() => setOffset(offset + 1)}>
          <Feather name="chevron-left" size={22} />
        </Pressable>
        <Pressable onPress={() => setOffset(0)}>
          <Text style={ui.label}>
            {label(cuts[0])} – {label(shift(cuts[last], -1))}
          </Text>
        </Pressable>
        <Pressable
          accessibilityLabel="Later period"
          hitSlop={10}
          disabled={!offset}
          onPress={() => setOffset(offset - 1)}
        >
          <Feather name="chevron-right" size={22} color={offset ? C.ink : '#c4c4cc'} />
        </Pressable>
      </View>
      <Gradient>
        <View style={ui.spread}>
          <Text style={[ui.head, ui.white]}>{measure(rows, metric)}</Text>
          <Pressable onPress={() => filter('')}>
            <Text style={ui.tag}>{sport ? sport + ' ×' : 'All sports'}</Text>
          </Pressable>
        </View>
        <Text style={ui.hint}>
          {base && measure(rows, metric) !== '—'
            ? (total > base ? '+' : '') + Math.round((total / base - 1) * 100) + '% · '
            : ''}
          {measure(prev, metric)} previous period
        </Text>
        <View style={{ flexDirection: 'row', gap: 5 }}>
          {bars.map((b, i) => (
            <Pressable
              key={i}
              accessibilityLabel={title(i) + ' ' + measure(b, metric)}
              style={{ flex: 1, gap: 7, alignItems: 'center' }}
              onPress={() => open(i)}
            >
              <View
                style={{
                  width: '100%',
                  height: 117,
                  borderRadius: 5,
                  overflow: 'hidden',
                  justifyContent: 'flex-end',
                  backgroundColor: '#ffffff0e',
                }}
              >
                {groups.map((s) => (
                  <View
                    key={s}
                    style={{
                      height: (117 * sum(by(b, s), metric)) / max,
                      backgroundColor: palette[s] || '#ccc',
                    }}
                  />
                ))}
              </View>
              <Text style={[ui.hint, { fontSize: 10 }]}>
                {range === 0
                  ? formatDay(cuts[i])[0]
                  : range === 3
                    ? parseDate(shift(cuts[i + 1], -1)).toLocaleDateString('en-US', { month: 'short' })[0]
                    : i + 1}
              </Text>
            </Pressable>
          ))}
        </View>
        <Pressable onPress={() => open(-1)} style={ui.spread}>
          <Text style={ui.hint}>{rows.length ? 'View sessions →' : 'No activities in this period'}</Text>
          <Text style={ui.hint}>{measure(rows, 2)}</Text>
        </Pressable>
      </Gradient>
      <Switch labels={['Time', 'Distance', 'Sessions']} index={metric} pick={setMetric} />
      <Text style={ui.title}>By sport</Text>
      {groups.map((s) => {
        const subset = by(all, s);
        return (
          <Pressable
            key={s}
            onPress={() => filter(s === sport ? '' : s)}
            style={[ui.box, { borderColor: s === sport ? C.accent : C.line }]}
          >
            <View style={ui.spread}>
              <Text style={ui.label}>
                {s === 'Session' ? 'Other' : s} · {subset.length}
              </Text>
              <Text style={ui.num}>{measure(subset, metric)}</Text>
            </View>
            <Track color={palette[s]} ratio={sum(subset, metric) / sum(all, metric)} />
          </Pressable>
        );
      })}
      {all.some((e) => e.estimated) ? (
        <Text style={ui.meta}>
          Manual completions use the planned duration. Distance includes recorded data only.
        </Text>
      ) : null}
      {bucket !== null ? (
        <Panel title={bucket === -1 ? 'Sessions' : title(bucket)} close={() => open(null)}>
          <Text style={ui.title}>{measure(detail, metric)}</Text>
          {detail.length ? (
            detail.map((e, i) => (
              <Pressable
                key={i}
                style={ui.line}
                onPress={() => {
                  open(null);
                  nav.navigate('Schedule', { date: e.date, stamp: Date.now() });
                }}
              >
                <Text style={ui.meta}>
                  {formatDay(e.date)} · {e.sport}
                </Text>
                <Text style={ui.label}>{cleanTitle(e.session?.title || e.activity?.name || e.sport)}</Text>
                <Text style={ui.meta}>
                  {measure([e], 0)}
                  {e.estimated ? ' estimated' : ''} · View in schedule →
                </Text>
              </Pressable>
            ))
          ) : (
            <Text style={ui.meta}>No sessions in this period</Text>
          )}
        </Panel>
      ) : null}
    </>
  );
}
