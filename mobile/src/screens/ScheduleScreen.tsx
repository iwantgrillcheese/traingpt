import { useIsFocused, useNavigation, type NavigationProp } from '@react-navigation/native';
import { WeekCoach } from '../components/WeekCoach';
import { supabase } from '../lib/supabase';
import { guidedTour, type Stop } from '../utils/guidedTour';
const weekVisibility = { itemVisiblePercentThreshold: 10 };
import { useEffect, useState } from 'react';
import { Text, View, Pressable, ScrollView } from 'react-native';
import { useRoute, type RouteProp } from '@react-navigation/native';
import Feather from '@expo/vector-icons/Feather';
import { useTraining, type Training } from '../lib/useTraining';
import { Panel, Gradient, C, ui } from '../components/TrainingUI';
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
import { FlatList, RefreshControl, ActivityIndicator } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Thumb, sportColor } from '../components/Coast';
import { Switch } from '../components/Volume';
import { SessionDetailSheet } from '../components/SessionDetailSheet';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { dateKey } from '../utils/history';
import { useAuth } from '../auth/AuthProvider';

import { runPaces } from '../utils/pace';
import { useMetricPace } from '../components/RunPace';
import { breakdown, focus } from '../utils/workout';

export function WorkoutRow({ m, x, expanded = false }: { m: Training; x: SessionRow; expanded?: boolean }) {
  const paceKm = useMetricPace();
  const km = useAuth().user?.user_metadata?.distance_unit === 'km';
  const a = x.stravaActivity,
    status = getCompletionStatus(x, m.completed),
    sport = normalizeSport(x.sport);
  const showDetails = expanded && sport !== 'Rest';
  const parts = showDetails ? breakdown(x) : [];
  const display = (text: string) => (sport === 'Run' ? runPaces(text, paceKm) : text);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityHint="Opens full workout details"
      style={showDetails ? [ui.box, { marginTop: 12, gap: 14 }] : undefined}
      onPress={() => m.select(x.id)}
    >
      <View style={[ui.row, ui.line, showDetails && { paddingTop: 0 }]}>
        <Thumb sport={sport} />
        <View style={{ flex: 1, gap: 3 }}>
          <Text style={ui.label}>{runPaces(cleanTitle(x.title), paceKm)}</Text>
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
              {a.distance ? ' · ' + (km ? (a.distance / 1000).toFixed(1) + ' km' : value(a.distance, 1)) : ''}
              {activityDay(a) !== x.date ? ' · ' + formatDay(activityDay(a)) : ''}
            </Text>
          ) : null}
        </View>
        <Feather name="chevron-right" size={17} color={C.gray} />
      </View>
      {showDetails &&
        (parts.length ? (
          parts.map((part, index) => (
            <View key={index} style={{ gap: 4 }}>
              <Text style={ui.meta}>{part.name}</Text>
              <Text style={{ fontSize: 15, lineHeight: 22, color: C.ink }}>
                {!!part.amount && (
                  <Text style={ui.label}>
                    {display(part.amount)}
                    {part.body ? ' ' : ''}
                  </Text>
                )}
                {display(part.body)}
              </Text>
            </View>
          ))
        ) : (
          <Text style={ui.label}>{display(focus(x))}</Text>
        ))}
    </Pressable>
  );
}

export function ScheduleScreen() {
  const m = useTraining(),
    safe = useSafeAreaInsets(),
    params = useRoute<RouteProp<RootTabParamList, 'Schedule'>>().params;
  const [anchor, set] = useState(m.today),
    [mode, pick] = useState(0),
    [entry, review] = useState<Entry | null>(null),
    [stamp, reset] = useState(0);
  const nav = useNavigation<NavigationProp<RootTabParamList>>();
  const focused = useIsFocused();
  const { user } = useAuth();
  const [requested, request] = useState(!!params?.tour);
  const [tour, saveTour] = useState<{ id: string; steps: Stop[] } | null>(null);
  const [index, go] = useState(0);
  const [warning, warn] = useState('');
  const steps = tour?.id === m.plan?.id ? tour?.steps : undefined;
  const step = focused ? steps?.[index] : undefined;
  function endTour() {
    request(false);
    saveTour(null);
    go(0);
  }
  useEffect(() => {
    if (!focused) endTour();
  }, [focused]);
  useEffect(() => {
    const id = m.plan?.id;
    if (!focused || !requested || m.loading || !id || !user) return;
    let active = true;
    warn('');
    async function load() {
      try {
        const { data } = await supabase
          .from('plans')
          .select('plan')
          .eq('id', id!)
          .eq('user_id', user!.id)
          .maybeSingle();
        if (!active) return;
        const rows = m.sessions.filter(
          (x) => x.plan_id === id && !x.training_paused && normalizeSport(x.sport) !== 'Rest',
        );
        const stops = guidedTour(
          data?.plan,
          rows,
          m.today,
          user?.user_metadata?.training_defaults?.['Run threshold'],
        );
        if (!stops.length) throw Error();
        saveTour({ id: id!, steps: stops });
        go(0);
        pick(1);
        jump(stops[0].start);
      } catch {
        if (active) warn('Tour unavailable. Tap Pip tour to retry.');
      } finally {
        if (active) request(false);
      }
    }
    void load();
    return () => {
      active = false;
    };
  }, [requested, focused, m.loading, m.plan?.id, user?.id]);
  function move(delta: number) {
    const next = steps?.[index + delta];
    if (!next) {
      endTour();
      nav.navigate('Today');
      return;
    }
    jump(next.start);
    go(index + delta);
  }
  const featured = m.sessions.find((x) => x.id === step?.workout);
  const pref = 'calendar:' + useAuth().user?.id;
  useEffect(() => {
    let valid = true;
    if (!params)
      AsyncStorage.getItem(pref)
        .then((n) => {
          if (valid && n === '1') pick(1);
        })
        .catch(() => {});
    return () => {
      valid = false;
    };
  }, [pref, params]);
  function jump(d: string) {
    more(0);
    extend(5);
    firstSet(monday(d));
    set(d);
    reset((n) => n + 1);
  }
  useEffect(() => {
    if (params) {
      jump(params.date);
      pick(1);
    }
  }, [params]);
  const [before, more] = useState(0),
    [after, extend] = useState(5);
  const start = monday(anchor);
  const weeks = Array.from({ length: before + after }, (_, i) => shift(start, 7 * (i - before)));
  const sessions = (d: string) => m.sessions.filter((s) => s.date === d);
  const entries = (d: string) => m.log.filter((e) => e.date === d);
  const extra = (d: string) => entries(d).filter((e) => e.session?.date !== d);
  function contents(d: string, expanded = false) {
    const planned = sessions(d),
      other = extra(d);
    return (
      <View style={{ flex: 1 }}>
        {planned.map((x) => (
          <WorkoutRow key={x.id} x={x} m={m} expanded={expanded} />
        ))}
        {other.map((e, i) => (
          <Pressable
            style={[ui.line, ui.row]}
            key={i}
            onPress={() => (e.session ? m.select(e.session.id) : review(e))}
          >
            <Thumb sport={e.sport} />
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
        {!planned.length && !other.length ? (
          <Text style={[ui.meta, ui.line, { paddingVertical: 21 }]}>Rest day</Text>
        ) : null}
      </View>
    );
  }
  function stats(ds: string[]) {
    const planned = ds
        .flatMap(sessions)
        .filter((s) => !s.training_paused && normalizeSport(s.sport) !== 'Rest'),
      log = ds.flatMap(entries);
    const total = planned.reduce((n, s) => n + (s.duration || 0) * 60, 0),
      count = planned.filter((s) => getCompletionStatus(s, m.completed) === 'done').length;
    return (
      <Gradient>
        <View style={ui.spread}>
          {[
            ['Training time', value(sum(log)), value(total)],
            ['Sessions', count, planned.length],
          ].map(([k, v, t]) => (
            <View key={k} style={{ gap: 4 }}>
              <Text style={ui.hint}>{k}</Text>
              <Text style={[ui.num, ui.white]}>
                {v}
                <Text style={ui.hint}> / {t}</Text>
              </Text>
            </View>
          ))}
        </View>
        <View style={{ flexDirection: 'row', gap: 3 }}>
          {planned.map((s) => (
            <View
              key={s.id}
              style={{
                flex: Math.max(1, s.duration || 0),
                borderRadius: 6,
                height: 5,
                backgroundColor:
                  getCompletionStatus(s, m.completed) === 'done'
                    ? '#c5dded'
                    : getCompletionStatus(s, m.completed) === 'skipped'
                      ? '#d4a891'
                      : '#ffffff35',
              }}
            />
          ))}
        </View>
        {log.some((e) => e.estimated) ? <Text style={ui.hint}>Includes estimated time</Text> : null}
      </Gradient>
    );
  }
  const [first, firstSet] = useState(start);
  function change(n: number, d = anchor) {
    jump(d);
    pick(n);
    AsyncStorage.setItem(pref, String(n)).catch(() => {});
  }
  function week(w: string) {
    const ds = Array.from({ length: 7 }, (_, i) => shift(w, i));
    return (
      <View
        style={{
          paddingHorizontal: 21,
          paddingVertical: 18,
          gap: 11,
          borderBottomWidth: 5,
          borderColor: '#efefee',
        }}
      >
        <View style={ui.spread}>
          <Text style={ui.title}>
            {formatDay(w).slice(5)} – {formatDay(ds[6]).slice(5)}
          </Text>
          <Text style={ui.meta}>{w === monday(m.today) ? 'This week' : w.slice(0, 4)}</Text>
        </View>
        {stats(ds)}
        <View>
          {ds.map((d) => (
            <View key={d} style={[ui.row, { alignItems: 'flex-start', gap: 14 }]}>
              <Pressable onPress={() => change(1, d)} style={{ alignItems: 'center', paddingTop: 13 }}>
                <Text style={[ui.meta, { fontSize: 10 }]}>{formatDay(d).slice(0, 3).toUpperCase()}</Text>
                <View
                  style={{
                    width: 32,
                    height: 32,
                    borderRadius: 16,
                    alignItems: 'center',
                    justifyContent: 'center',
                    backgroundColor: d === m.today ? C.ink : 'transparent',
                  }}
                >
                  <Text style={[ui.label, d === m.today && ui.white]}>{Number(d.slice(-2))}</Text>
                </View>
              </Pressable>
              {contents(d)}
            </View>
          ))}
        </View>
      </View>
    );
  }
  const dt = parseDate(anchor);
  function month(n: number) {
    return dateKey(new Date(dt.getFullYear(), dt.getMonth() + n, 1));
  }
  const begin = month(0),
    last = shift(month(1), -1);
  const cells = step
    ? Array.from({ length: step.days + 14 }, (_, i) => shift(monday(step.start), i - 7))
    : Array.from({ length: 42 }, (_, i) => shift(monday(begin), i)).filter(
        (d, i) => i < 35 || monday(d) <= last,
      );
  return (
    <View style={[ui.screen, { paddingTop: safe.top }]}>
      <View style={{ paddingHorizontal: 21, paddingTop: 12, gap: 15, paddingBottom: 8 }}>
        <View style={ui.spread}>
          <Text style={[ui.title, { fontSize: 21, fontWeight: '700', letterSpacing: -1.1 }]}>TrainGPT</Text>
          <Text style={ui.meta}>{m.plan?.race_type}</Text>
        </View>
        <View style={ui.spread}>
          <Text style={ui.head}>Schedule</Text>
          {!step && m.plan && (
            <Pressable hitSlop={8} onPress={() => request(!requested)}>
              <Text style={[ui.label, { color: C.accent }]}>{requested ? 'Cancel' : 'Pip tour'}</Text>
            </Pressable>
          )}
          {!step && (
            <Pressable onPress={() => jump(m.today)} style={[ui.box, { paddingVertical: 8 }]}>
              <Text style={ui.meta}>Today</Text>
            </Pressable>
          )}
        </View>
        {warning ? <Text style={ui.meta}>{warning}</Text> : null}
        {!step && (
          <Switch
            labels={['Week', 'Calendar']}
            index={mode}
            pick={(n) => {
              if (n !== mode) change(n, n === 1 ? (first === start ? anchor : first) : anchor);
            }}
          />
        )}
        {m.error ? <Text style={ui.meta}>{m.error}</Text> : null}
      </View>
      {m.loading ? (
        <ActivityIndicator style={{ flex: 1 }} />
      ) : mode === 0 ? (
        <FlatList
          key={stamp}
          data={weeks}
          keyExtractor={(d) => d}
          renderItem={({ item }) => week(item)}
          initialNumToRender={2}
          windowSize={5}
          refreshing={m.refreshing}
          onRefresh={m.refresh}
          viewabilityConfig={weekVisibility}
          onViewableItemsChanged={({ viewableItems }) => {
            if (viewableItems[0]) firstSet(viewableItems[0].item);
          }}
          maintainVisibleContentPosition={{ minIndexForVisible: 1 }}
          ListHeaderComponent={
            <Pressable onPress={() => more((n) => n + 4)} style={{ alignItems: 'center', padding: 10 }}>
              <Text style={ui.meta}>↑ Earlier weeks</Text>
            </Pressable>
          }
          onEndReachedThreshold={0.45}
          onEndReached={() => extend((n) => n + 4)}
        />
      ) : (
        <ScrollView
          key={'month' + begin + (step ? step.title : '')}
          refreshControl={<RefreshControl refreshing={m.refreshing} onRefresh={m.refresh} />}
          contentContainerStyle={{ padding: 21, gap: 19 }}
        >
          {step?.targets ? (
            <Text style={ui.title}>Plan benchmarks</Text>
          ) : featured ? (
            <View>
              <Text style={ui.title}>{formatDay(featured.date)}</Text>
              <WorkoutRow m={m} x={featured} expanded />
            </View>
          ) : (
            <>
              <View style={ui.spread}>
                <Text style={ui.title}>
                  {step
                    ? [step.start, shift(step.start, step.days - 1)]
                        .map((d) =>
                          parseDate(d).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }),
                        )
                        .join(' – ')
                    : dt.toLocaleDateString('en-US', { month: 'long', year: 'numeric' })}
                </Text>
                <View style={[ui.row, { gap: 27 }]}>
                  {!step &&
                    [-1, 1].map((n) => (
                      <Pressable key={n} onPress={() => set(month(n))} hitSlop={10}>
                        <Feather name={n < 0 ? 'chevron-left' : 'chevron-right'} size={20} />
                      </Pressable>
                    ))}
                </View>
              </View>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
                {'MTWTFSS'.split('').map((s, i) => (
                  <Text key={i} style={[ui.meta, { width: '14.28%', textAlign: 'center' }]}>
                    {s}
                  </Text>
                ))}
                {cells.map((d) => (
                  <Pressable
                    key={d}
                    accessibilityLabel={formatDay(d)}
                    disabled={!!step}
                    onPress={() => set(d)}
                    style={{
                      width: '14.28%',
                      height: step ? 48 : 56,
                      alignItems: 'center',
                      paddingTop: 5,
                      backgroundColor:
                        step && d >= step.start && d < shift(step.start, step.days) ? C.soft : undefined,
                      opacity: step
                        ? d >= step.start && d < shift(step.start, step.days)
                          ? 1
                          : 0.22
                        : d < begin || d > last
                          ? 0.28
                          : 1,
                    }}
                  >
                    <View
                      style={{
                        width: 33,
                        height: 33,
                        borderRadius: 17,
                        backgroundColor: anchor === d ? C.ink : 'transparent',
                        alignItems: 'center',
                        justifyContent: 'center',
                        borderWidth: d === m.today ? 1 : 0,
                        borderColor: C.gray,
                      }}
                    >
                      <Text style={[ui.label, anchor === d && ui.white]}>{Number(d.slice(-2))}</Text>
                    </View>
                    <View style={{ flexDirection: 'row', gap: 3, marginTop: 5 }}>
                      {[
                        ...sessions(d)
                          .filter((x) => !x.training_paused && normalizeSport(x.sport) !== 'Rest')
                          .map((x) => ({
                            s: normalizeSport(x.sport),
                            status: getCompletionStatus(x, m.completed),
                          })),
                        ...extra(d).map((e) => ({ s: e.sport, status: 'done' })),
                      ]
                        .slice(0, 5)
                        .map(({ s, status }, i) => {
                          const color = sportColor[s] || C.gray;
                          return status !== 'done' && (d < m.today || status === 'skipped') ? (
                            <View key={i} style={{ width: 7, height: 2, backgroundColor: '#a3a5a7' }} />
                          ) : (
                            <View
                              key={i}
                              style={{
                                width: 6,
                                height: 6,
                                borderRadius: 4,
                                borderColor: color,
                                borderWidth: 1,
                                backgroundColor: status === 'done' ? color : 'transparent',
                              }}
                            />
                          );
                        })}
                    </View>
                  </Pressable>
                ))}
              </View>
            </>
          )}
          {step?.lines?.map((line, i) => (
            <Text key={i} style={[ui.label, ui.line]}>
              {line}
            </Text>
          ))}
          {!step && (
            <>
              <View style={[ui.spread, ui.line]}>
                {['Swim', 'Bike', 'Run'].map((s) => (
                  <Text key={s} style={ui.meta}>
                    <Text style={{ color: sportColor[s] }}>● </Text>
                    {s}
                  </Text>
                ))}
                <Text style={ui.meta}>○ Planned</Text>
                <Text style={ui.meta}>– Missed</Text>
              </View>
              <View>
                <Text style={ui.title}>{formatDay(anchor)}</Text>
                {contents(anchor, true)}
              </View>
            </>
          )}
        </ScrollView>
      )}
      {step && steps && (
        <WeekCoach
          m={m}
          tourWeek={monday(step.start)}
          guide={{
            title: step.title,
            index,
            count: steps.length,
            text: featured ? step.text + ' ' + focus(featured) : step.text,
            move,
            skip: endTour,
          }}
        />
      )}
      <SessionDetailSheet {...m.sheet} />
      {entry?.activity ? (
        <Panel title={entry.sport} close={() => review(null)}>
          <ActivityReview activity={entry.activity} />
        </Panel>
      ) : null}
    </View>
  );
}
