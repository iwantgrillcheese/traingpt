import { VoiceCoach } from '../components/VoiceCoach';
import { supabase } from '../lib/supabase';
import { Art, Button } from '../components/Coast';
import { focus } from '../utils/workout';
import { monday, shift, sum } from '../utils/history';
import { useState, useEffect } from 'react';
import { Text, View, Pressable, Alert } from 'react-native';
import { useNavigation, type NavigationProp } from '@react-navigation/native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useTraining } from '../lib/useTraining';
import { Page } from '../components/TrainingPage';
import { Track, C, ui, Panel } from '../components/TrainingUI';
import { WorkoutRow } from './ScheduleScreen';
import { getCompletionStatus, normalizeSport, formatMinutes, formatDay, cleanTitle } from '../utils/training';
import { value } from '../utils/history';
import type { RootTabParamList } from '../types';
import { runPaces } from '../utils/pace';
import { useMetricPace } from '../components/RunPace';
export function TodayScreen() {
  const paceKm = useMetricPace();
  const m = useTraining(),
    nav = useNavigation<NavigationProp<RootTabParamList>>();
  const [choiceDay, pick] = useState<string | null>(null);
  const start = monday(m.today),
    days = Array.from({ length: 7 }, (_, i) => shift(start, i));
  const day = choiceDay && days.includes(choiceDay) ? choiceDay : m.today;
  const active = m.sessions.filter((s) => !s.training_paused && normalizeSport(s.sport) !== 'Rest');
  const todays = active.filter((s) => s.date === day);
  const x = todays.find((s) => !getCompletionStatus(s, m.completed)) || todays[0];
  const next = active.find((s) => s.date > day && !getCompletionStatus(s, m.completed));
  const weekly = active.filter((s) => days.includes(s.date)),
    entries = m.log.filter((e) => days.includes(e.date));
  const preview = () =>
    next ? m.select(next.id) : nav.navigate('Schedule', { date: day, stamp: Date.now() });
  const [adjust, show] = useState(false),
    [choice, choose] = useState({ key: '', minutes: 0 });
  const key = x ? 'short:' + x.user_id + ':' + x.id + ':' + x.date : '',
    duration = x?.duration || 0;
  const shorter = key === choice.key && choice.minutes > 0 && choice.minutes < duration ? choice.minutes : 0;
  useEffect(() => {
    let active = true;
    show(false);
    if (key)
      AsyncStorage.getItem(key)
        .then((n) => {
          if (active) choose({ key, minutes: Number(n) });
        })
        .catch(() => {});
    return () => {
      active = false;
    };
  }, [key]);
  async function save(minutes: number) {
    try {
      await AsyncStorage.setItem(key, String(minutes));
      choose({ key, minutes });
      show(false);
    } catch {
      Alert.alert('Unable to save the time change');
    }
  }
  const upcoming = active.filter(s => s.plan_id === m.plan?.id && s.date >= m.today && s.date < shift(start,14));
  const schedule = upcoming.map((s,slot) => ({
    slot, date:s.date, sport:s.sport || '', title:s.title || '', minutes:s.duration || 0,
    shortenOnly: /^long (run|ride)$/i.test(s.title || ''),
    editable: !m.paused && !s.strava_id && !getCompletionStatus(s,m.completed) &&
      (/^long (run|ride)$/i.test(s.title || '')
        ? (s.duration || 0) > 20
        : (s.duration || 0) >= 20 && /^(swim (technique|endurance)|bike endurance|run easy|easy run)$/i.test(s.title || '')) &&
      upcoming.filter(other => other.date === s.date).length === 1,
  }));
  const status = x ? getCompletionStatus(x, m.completed) : null;
  return (
    <Page model={m}>
      <View style={ui.spread}>
        {days.map((d, i) => (
          <Pressable
            accessibilityLabel={formatDay(d)}
            accessibilityState={{ selected: d === day }}
            key={d}
            onPress={() => pick(d)}
            style={{ flex: 1, gap: 6, alignItems: 'center' }}
          >
            <Text style={[ui.meta, { fontSize: 11 }]}>{'MTWTFSS'[i]}</Text>
            <View
              style={{
                width: 34,
                height: 34,
                borderRadius: 18,
                alignItems: 'center',
                justifyContent: 'center',
                backgroundColor: d === day ? C.ink : 'transparent',
              }}
            >
              <Text style={[ui.label, d === day && ui.white]}>{Number(d.slice(-2))}</Text>
            </View>
            <View style={{ height: 5, flexDirection: 'row', gap: 3 }}>
              {weekly
                .filter((s) => s.date === d)
                .map((s) => (
                  <View
                    key={s.id}
                    style={{
                      height: 4,
                      width: 4,
                      borderRadius: 3,
                      backgroundColor: getCompletionStatus(s, m.completed) === 'done' ? '#47826e' : '#8591a4',
                    }}
                  />
                ))}
            </View>
          </Pressable>
        ))}
      </View>
      {m.plan && <VoiceCoach context={{today:m.today, planId:m.plan.id, schedule,
        log:m.log.filter(e=>e.date >= shift(m.today,-27) && e.date <= m.today).slice(-60)
          .map(e=>({date:e.date,sport:e.sport,minutes:Math.round(e.seconds/60),meters:e.meters,estimated:e.estimated}))}}
        onReview={async draft => {
          if (draft.kind !== 'week') throw Error('Invalid workout.');
          const v = draft.value;
          const session = upcoming[v.slot];
          if (!session || !schedule[v.slot]?.editable) throw Error('Refresh your calendar and try again.');
          const { error } = await supabase.rpc('apply_coach_change', {
            p_session:session.id, p_expected:session.date, p_minutes:session.duration, p_date:v.date,
            p_new_minutes:v.minutes, p_zone:Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
          });
          if (error) {
            m.refresh();
            throw Error('Could not confirm this change. Check your calendar, rest days and availability.');
          }
          m.refresh();
          Alert.alert('Workout updated', session.title + ' · ' + v.date + ' · ' + v.minutes + ' min');
        }}
      />}
      <View style={[ui.dark, { padding: 22, minHeight: 230, justifyContent: 'space-between' }]}>
        <Art sport={x ? normalizeSport(x.sport) : 'Rest'} />
        <View style={{ gap: 8 }}>
          <Text style={ui.hint}>
            {day === m.today ? 'Today · ' : ''}
            {formatDay(day)}
            {status ? ' · ' + status : ''}
          </Text>
          <Text style={[ui.head, ui.white]}>
            {x
              ? runPaces(cleanTitle(x.title), paceKm)
              : m.paused
                ? 'Training paused'
                : m.error
                  ? 'Training unavailable'
                  : 'Rest day'}
          </Text>
          <Text style={ui.hint}>
            {x
              ? [
                  x.stravaActivity?.moving_time
                    ? value(x.stravaActivity.moving_time)
                    : formatMinutes(status ? duration : shorter || duration),
                  normalizeSport(x.sport),
                  shorter && !status ? 'Shortened' : '',
                ]
                  .filter(Boolean)
                  .join('  ·  ')
              : 'No workout scheduled'}
          </Text>
        </View>
        <View style={ui.spread}>
          <Button
            white
            label={
              x
                ? x.stravaActivity
                  ? 'View results  →'
                  : 'View workout  →'
                : next
                  ? 'Preview next workout  →'
                  : 'View schedule  →'
            }
            press={() => (x ? m.select(x.id) : preview())}
          />
          {x && !status && day === m.today && duration >= 20 ? (
            <Pressable hitSlop={8} onPress={() => show(true)}>
              <Text style={ui.hint}>Adjust today</Text>
            </Pressable>
          ) : null}
        </View>
      </View>
      {x || next ? (
        <View style={[ui.line, { gap: 9, paddingTop: 2 }]}>
          <Text style={ui.title}>
            {x ? 'Session focus' : 'Next session · ' + runPaces(cleanTitle(next?.title), paceKm)}
          </Text>
          <Text style={[ui.meta, { fontSize: 15, lineHeight: 23 }]}>
            {runPaces(focus(x || next!), paceKm)}
          </Text>
        </View>
      ) : null}
      {todays.length > 1 ? (
        <View>
          <Text style={ui.title}>Also on {formatDay(day)}</Text>
          {todays
            .filter((s) => s !== x)
            .map((s) => (
              <WorkoutRow key={s.id} m={m} x={s} />
            ))}
        </View>
      ) : null}
      {next ? (
        <View>
          <View style={ui.spread}>
            <Text style={ui.title}>Up next</Text>
            <Text style={ui.meta}>{formatDay(next.date)}</Text>
          </View>
          <WorkoutRow m={m} x={next} />
        </View>
      ) : null}
      <Pressable onPress={() => nav.navigate('Fitness')} style={{ gap: 15 }}>
        <View style={ui.spread}>
          <Text style={ui.title}>This week</Text>
          <Text style={ui.meta}>Readiness ↗</Text>
        </View>
        <View style={ui.row}>
          {[
            [
              value(sum(entries)),
              value(weekly.reduce((n, s) => n + (s.duration || 0) * 60, 0)),
              'Training time',
            ],
            [
              weekly.filter((s) => getCompletionStatus(s, m.completed) === 'done').length,
              weekly.length,
              'Sessions',
            ],
          ].map(([v, total, k]) => (
            <View key={k} style={{ flex: 1, gap: 5 }}>
              <Text style={ui.num}>
                {v}
                <Text style={ui.meta}> / {total}</Text>
              </Text>
              <Text style={ui.meta}>{k}</Text>
            </View>
          ))}
        </View>
        <View style={ui.row}>
          {weekly.map((s) => (
            <View key={s.id} style={{ flex: 1 }}>
              <Track ratio={getCompletionStatus(s, m.completed) === 'done' ? 1 : 0} />
            </View>
          ))}
        </View>
        {entries.some((e) => e.estimated) ? (
          <Text style={ui.meta}>Includes estimated time for manual completions.</Text>
        ) : null}
      </Pressable>
      {adjust && x ? (
        <Panel title="Adjust today" close={() => show(false)}>
          <Text style={ui.title}>{runPaces(cleanTitle(x.title), paceKm)}</Text>
          <Text style={ui.meta}>
            Choose a time cap for this workout on this phone. The original plan stays available for
            comparison. Other workouts stay the same.
          </Text>
          {Array.from(
            new Set([0.5, 0.75, 1].map((f) => (f === 1 ? duration : Math.round((duration * f) / 5) * 5))),
          ).map((n) => (
            <Pressable key={n} style={ui.box} onPress={() => save(n === duration ? 0 : n)}>
              <Text style={ui.label}>
                {formatMinutes(n)}
                {n === duration ? ' · Original' : ''}
                {n === (shorter || duration) ? ' ✓' : ''}
              </Text>
            </Pressable>
          ))}
        </Panel>
      ) : null}
    </Page>
  );
}
