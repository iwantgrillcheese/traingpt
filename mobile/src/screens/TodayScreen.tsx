import { useState, useEffect } from 'react';
import { Text, View, Pressable, Alert } from 'react-native';
import { useNavigation, type NavigationProp } from '@react-navigation/native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useTraining } from '../lib/useTraining';
import { Page } from '../components/TrainingPage';
import { Gradient, Track, C, ui, Panel } from '../components/TrainingUI';
import { CoachUpdateCard } from '../components/CoachUpdateCard';
import { WorkoutRow } from './ScheduleScreen';
import {
  getCompletionStatus,
  getTodaysSessions,
  normalizeSport,
  formatMinutes,
  formatDay,
  cleanTitle,
} from '../utils/training';
import { getSessionPriority, getSessionPoints, getWeeklyPointStats } from '../utils/sessionPoints';
import { workBlocks, value } from '../utils/history';
import type { RootTabParamList } from '../types';
export function TodayScreen() {
  const m = useTraining(),
    nav = useNavigation<NavigationProp<RootTabParamList>>();
  const todays = getTodaysSessions(m.sessions).filter(
    (x) => !x.training_paused && normalizeSport(x.sport) !== 'Rest',
  );
  const x = todays.find((x) => !getCompletionStatus(x, m.completed)) || todays[0];
  const next = m.sessions.find(
    (s) =>
      s.date > m.today &&
      !s.training_paused &&
      !getCompletionStatus(s, m.completed) &&
      normalizeSport(s.sport) !== 'Rest',
  );
  const week = getWeeklyPointStats(
    m.sessions.filter((s) => !s.training_paused),
    m.completed,
  );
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
  const blocks = workBlocks([x?.title, x?.details, x?.structured_workout].join(' '), duration);
  const status = x ? getCompletionStatus(x, m.completed) : null;
  return (
    <Page model={m} action={<Text style={ui.meta}>{formatDay(m.today)}</Text>}>
      <View style={ui.spread}>
        <Text style={ui.head}>Today</Text>
        {todays.length > 1 ? <Text style={ui.tag}>{todays.length} sessions</Text> : null}
      </View>
      {x ? (
        <Gradient>
          <View style={ui.spread}>
            <Text style={[ui.label, ui.white]}>
              {normalizeSport(x.sport)} · {status || getSessionPriority(x)}
            </Text>
            <Text style={ui.tag}>
              {x.stravaActivity ? 'Strava' : (status === 'done' ? '' : '+') + getSessionPoints(x) + ' pts'}
            </Text>
          </View>
          <Text style={[ui.head, ui.white, { fontSize: 29 }]}>{cleanTitle(x.title)}</Text>
          <Text style={[ui.num, ui.white]}>
            {x.stravaActivity?.moving_time
              ? value(x.stravaActivity.moving_time)
              : formatMinutes(status ? duration : shorter || duration)}
            {shorter && !status ? ' · shortened' : ''}
          </Text>
          {x.details ? (
            <Text style={ui.hint} numberOfLines={3}>
              {x.details}
            </Text>
          ) : null}
          {blocks.length && !shorter ? (
            <View style={{ gap: 7 }}>
              <View style={{ height: 45, flexDirection: 'row', alignItems: 'flex-end', gap: 3 }}>
                {blocks.map((n, i) => (
                  <View
                    key={i}
                    style={{ flex: 1, height: 43, borderRadius: 4, backgroundColor: '#a59bff' }}
                  />
                ))}
              </View>
              <Text style={ui.hint}>
                {blocks.length} × {blocks[0]} min efforts
              </Text>
            </View>
          ) : null}
          <Pressable style={[ui.button, { backgroundColor: 'white' }]} onPress={() => m.select(x.id)}>
            <Text style={ui.label}>{x.stravaActivity ? 'View results' : 'View workout'}</Text>
          </Pressable>
          {!status && duration >= 20 ? (
            <Pressable onPress={() => show(true)} hitSlop={7}>
              <Text style={[ui.hint, { textAlign: 'center' }]}>
                {shorter ? 'Edit time · ' + formatMinutes(duration) + ' planned' : 'Adjust today'}
              </Text>
            </Pressable>
          ) : null}
        </Gradient>
      ) : (
        <Gradient>
          <Text style={[ui.head, ui.white]}>
            {m.paused
              ? 'Training paused'
              : m.error
                ? 'Training unavailable'
                : m.plan
                  ? 'Rest day'
                  : 'No workout today'}
          </Text>
          <Pressable onPress={() => nav.navigate('Schedule', { date: m.today, stamp: Date.now() })}>
            <Text style={ui.hint}>View schedule →</Text>
          </Pressable>
        </Gradient>
      )}
      {todays.length > 1 ? (
        <View>
          <Text style={ui.title}>Also today</Text>
          {todays
            .filter((s) => s !== x)
            .map((s) => (
              <WorkoutRow key={s.id} m={m} x={s} />
            ))}
        </View>
      ) : null}
      <Pressable style={ui.box} onPress={() => nav.navigate('Fitness')}>
        <View style={ui.spread}>
          <Text style={ui.title}>This week</Text>
          <Text style={ui.label}>
            {week.earned} / {week.available} pts
          </Text>
        </View>
        <Track ratio={week.earned / week.available} />
        <Text style={ui.meta}>
          {week.sessions.filter((s) => getCompletionStatus(s, m.completed) === 'done').length} of{' '}
          {week.sessions.length} complete · Readiness →
        </Text>
      </Pressable>
      {next ? (
        <View>
          <Text style={ui.title}>Up next · {formatDay(next.date)}</Text>
          <WorkoutRow m={m} x={next} />
        </View>
      ) : null}
      <CoachUpdateCard />
      {adjust && x ? (
        <Panel title="Adjust today" close={() => show(false)}>
          <Text style={ui.title}>{cleanTitle(x.title)}</Text>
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
