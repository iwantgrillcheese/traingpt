import { useEffect, useState } from 'react';
import { Text, View, Pressable } from 'react-native';
import { useRoute, type RouteProp } from '@react-navigation/native';
import Feather from '@expo/vector-icons/Feather';
import { useTraining, type Training } from '../lib/useTraining';
import { Page } from '../components/TrainingPage';
import { Panel, Gradient, Track, C, ui } from '../components/TrainingUI';
import { ActivityReview } from '../components/ActivityReview';
import { monday, shift, sum, value, activityDay, type Entry } from '../utils/history';
import {
  getCompletionStatus,
  normalizeSport,
  formatMinutes,
  formatDay,
  cleanTitle,
  parseDate,
} from '../utils/training';
import type { RootTabParamList, SessionRow } from '../types';

export function WorkoutRow({ m, x }: { m: Training; x: SessionRow }) {
  const a = x.stravaActivity,
    status = getCompletionStatus(x, m.completed),
    sport = normalizeSport(x.sport);
  return (
    <Pressable style={[ui.row, ui.line]} onPress={() => m.select(x.id)}>
      <Text style={ui.sport}>{sport === 'Strength' ? 'STR' : sport === 'Session' ? 'Other' : sport}</Text>
      <View style={{ flex: 1, gap: 3 }}>
        <Text style={ui.label}>{cleanTitle(x.title)}</Text>
        <Text style={ui.meta}>
          {[
            formatMinutes(x.duration),
            a
              ? 'planned'
              : x.training_paused
                ? 'Paused'
                : status === 'done'
                  ? 'Completed'
                  : status === 'skipped'
                    ? 'Skipped'
                    : x.date < m.today && sport !== 'Rest'
                      ? 'Missed'
                      : '',
          ]
            .filter(Boolean)
            .join(' · ')}
        </Text>
        {a ? (
          <Text style={[ui.meta, { color: C.orange }]}>
            Strava{a.moving_time ? ' · ' + value(a.moving_time) : ''}
            {a.distance ? ' · ' + value(a.distance, 1) : ''}
            {activityDay(a) !== x.date ? ' · ' + formatDay(activityDay(a)) : ''}
          </Text>
        ) : null}
      </View>
      <Feather name="chevron-right" size={17} color={C.gray} />
    </Pressable>
  );
}
export function ScheduleScreen() {
  const m = useTraining(),
    params = useRoute<RouteProp<RootTabParamList, 'Schedule'>>().params;
  const [anchor, set] = useState<string | null>(null),
    [picker, show] = useState(false),
    [entry, review] = useState<Entry | null>(null);
  useEffect(() => {
    if (params) set(params.date);
  }, [params]);
  const start = monday(anchor || m.today);
  const dates = Array.from({ length: 7 }, (_, i) => shift(start, i));
  const sessions = m.sessions.filter((x) => dates.includes(x.date)),
    entries = m.log.filter((x) => dates.includes(x.date));
  const planned = sessions.reduce((n, x) => n + (x.training_paused ? 0 : x.duration || 0) * 60, 0),
    actual = sum(entries);
  const weeks = Array.from(
    new Set([
      start,
      monday(m.today),
      ...m.sessions.map((x) => monday(x.date)),
      ...m.log.map((e) => monday(e.date)),
    ]),
  )
    .sort()
    .reverse();
  const label = (d: string) => parseDate(d).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  return (
    <Page
      model={m}
      action={
        <Pressable hitSlop={12} onPress={() => set(null)}>
          <Text style={ui.tag}>This week</Text>
        </Pressable>
      }
    >
      <Text style={ui.head}>Schedule</Text>
      <View style={ui.spread}>
        {[-1, 0, 1].map((i) => (
          <Pressable
            key={i}
            hitSlop={10}
            style={ui.row}
            accessibilityLabel={i ? (i < 0 ? 'Previous week' : 'Next week') : 'Choose week'}
            onPress={() => (i ? set(shift(start, 7 * i)) : show(true))}
          >
            {i ? (
              <Feather name={i < 0 ? 'chevron-left' : 'chevron-right'} size={23} />
            ) : (
              <>
                <Text style={ui.title}>
                  {label(start)} – {label(dates[6])}, {start.slice(0, 4)}
                </Text>
                <Feather name="chevron-down" size={15} />
              </>
            )}
          </Pressable>
        ))}
      </View>
      <Gradient>
        <View style={ui.spread}>
          <Text style={ui.hint}>Completed</Text>
          <Text style={ui.hint}>Planned</Text>
        </View>
        <View style={ui.spread}>
          <Text style={[ui.num, ui.white]}>{value(actual)}</Text>
          <Text style={[ui.num, ui.white]}>{value(planned)}</Text>
        </View>
        <Track ratio={planned ? actual / planned : 0} />
        <Text style={ui.hint}>
          {value(entries.length, 2)}
          {entries.some((e) => e.estimated) ? ' · Includes estimated time' : ''}
        </Text>
      </Gradient>
      {dates.map((day) => {
        const rows = sessions.filter((x) => x.date === day),
          extra = entries.filter((e) => e.date === day && e.session?.date !== day);
        return (
          <View key={day} style={{ gap: 3 }}>
            <View style={ui.spread}>
              <Text style={[ui.label, { color: day === m.today || day === anchor ? C.accent : C.gray }]}>
                {formatDay(day)}
              </Text>
              {day === m.today ? <Text style={ui.tag}>Today</Text> : null}
            </View>
            {rows.map((x) => (
              <WorkoutRow m={m} key={x.id} x={x} />
            ))}
            {extra.map((e, i) => (
              <Pressable
                key={i}
                style={[ui.line, ui.spread]}
                onPress={() => (e.session ? m.select(e.session.id) : review(e))}
              >
                <View style={{ flex: 1 }}>
                  <Text style={ui.label}>{e.activity?.name || e.session?.title || e.sport}</Text>
                  <Text style={ui.meta}>
                    {e.activity ? 'Strava' : 'Completed'} · {value(e.seconds)} ·{' '}
                    {e.session ? 'Planned ' + formatDay(e.session.date) : 'Unplanned'}
                  </Text>
                </View>
                <Feather name="chevron-right" size={16} />
              </Pressable>
            ))}
            {!rows.length && !extra.length ? <Text style={[ui.meta, ui.line]}>No sessions</Text> : null}
          </View>
        );
      })}
      {picker ? (
        <Panel title="Choose week" close={() => show(false)}>
          {weeks.map((w) => (
            <Pressable
              style={ui.line}
              key={w}
              onPress={() => {
                set(w);
                show(false);
              }}
            >
              <Text style={ui.label}>
                {label(w)} – {label(shift(w, 6))}, {w.slice(0, 4)}
                {w === monday(m.today) ? ' · This week' : ''}
              </Text>
            </Pressable>
          ))}
        </Panel>
      ) : null}
      {entry?.activity ? (
        <Panel title={entry.sport} close={() => review(null)}>
          <ActivityReview activity={entry.activity} />
        </Panel>
      ) : null}
    </Page>
  );
}
