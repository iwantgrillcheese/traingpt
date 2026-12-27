import {Benchmarks} from '../components/Benchmarks';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { shift } from '../utils/history';
import { getSessionPriority } from '../utils/sessionPoints';
import { formatDay } from '../utils/training';
import { Alert } from 'react-native';
import { useEffect, useMemo, useState } from 'react';
import { Text, View, Pressable } from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';
import { useTraining } from '../lib/useTraining';
import { Page } from '../components/TrainingPage';
import { ui, Gradient, Track } from '../components/TrainingUI';
import { Switch, Volume } from '../components/Volume';
import { WorkoutRow } from './ScheduleScreen';
import { sessionIsComplete } from '../utils/sessionCompletion';
import { currentWeekStats, getCompletionStatus, normalizeSport } from '../utils/training';
import {
  getActiveWeekReferenceDate,
  getEarnedPoints,
  getSessionPoints,
  getTotalAvailablePoints,
  getWeeklyPointStats,
  sessionCompletionKey,
} from '../utils/sessionPoints';

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

function startOfToday() {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return today;
}

function addDays(date: Date, days: number) {
  const next = new Date(date);
  next.setDate(next.getDate() + days);
  return next;
}

function startOfWeek(date: Date) {
  const next = new Date(date);
  const day = next.getDay();
  const diff = day === 0 ? -6 : 1 - day;
  next.setDate(next.getDate() + diff);
  next.setHours(0, 0, 0, 0);
  return next;
}

function formatCountdown(value?: Date | null) {
  if (!value) return 'Resets soon';
  const diffMs = value.getTime() - new Date().getTime();
  const days = Math.max(0, Math.ceil(diffMs / 86400000));
  return days <= 1 ? 'Resets tomorrow' : `Resets in ${days} days`;
}

function scoreLabel(score: number, hasTrainingData: boolean) {
  if (!hasTrainingData) return 'Start building';
  if (score >= 85) return 'Excellent';
  if (score >= 80) return 'Race-ready range';
  if (score >= 65) return 'On track';
  if (score >= 45) return 'Building';
  return 'Foundation';
}

function headline(score: number, hasTrainingData: boolean) {
  if (!hasTrainingData) return 'Build toward race day';
  if (score >= 80) return 'You are in the race-ready range';
  if (score >= 65) return 'You are tracking well';
  return 'Keep stacking the work';
}

export function ProgressScreen() {
  const m = useTraining(),
    [tab, switchTo] = useState(0);
  const { completed } = m;
  const sessions = useMemo(
    () => m.sessions.filter((s) => !s.training_paused && (!m.plan || !s.plan_id || s.plan_id === m.plan.id)),
    [m.sessions, m.plan],
  );
  const stats = useMemo(() => currentWeekStats(sessions, completed), [sessions, completed]);

  const readiness = useMemo(() => {
    const today = startOfToday();
    const doneKeys = new Set(
      completed
        .filter((row) => row.status === 'done')
        .map((row) => sessionCompletionKey(row.date, row.session_title)),
    );
    const plannedToDate = sessions.filter(
      (session) => !session.training_paused && new Date(`${session.date}T00:00:00`) <= today,
    );
    const doneToDate = plannedToDate.filter((session) => sessionIsComplete(session, completed));
    const hasTrainingData = doneToDate.filter((s) => normalizeSport(s.sport) !== 'Rest').length >= 3;
    const recent = plannedToDate.filter(
      (s) => s.date >= shift(m.today, -27) && normalizeSport(s.sport) !== 'Rest',
    );
    const key = recent.filter((s) => getSessionPriority(s) === 'key');
    const count = (rows: typeof recent) => rows.filter((s) => sessionIsComplete(s, completed)).length;
    const factors: [string, number, number][] = [
      ['Key sessions', count(key), key.length],
      ['Plan adherence', count(recent), recent.length],
      ['Training points', getEarnedPoints(recent, completed), getTotalAvailablePoints(recent)],
    ];
    const planAdherence = plannedToDate.length
      ? Math.round((doneToDate.length / plannedToDate.length) * 100)
      : 0;
    const weeklyAdherence = stats.planned ? stats.adherence : planAdherence;
    const activeReferenceDate = getActiveWeekReferenceDate(sessions, completed, today);
    const weeklyPoints = getWeeklyPointStats(sessions, completed, activeReferenceDate);
    const pointsToDateEarned = getEarnedPoints(plannedToDate, completed);
    const pointsToDateAvailable = getTotalAvailablePoints(plannedToDate);
    const pointsToDateScore = pointsToDateAvailable
      ? Math.round((pointsToDateEarned / pointsToDateAvailable) * 100)
      : 0;
    const weeklyPointsScore = weeklyPoints.available
      ? Math.round((weeklyPoints.earned / weeklyPoints.available) * 100)
      : 0;

    let currentSessionStreak = 0;
    for (let i = plannedToDate.length - 1; i >= 0; i -= 1) {
      const session = plannedToDate[i];
      if (sessionIsComplete(session, completed)) currentSessionStreak += 1;
      else break;
    }

    let weeklyAdherenceStreak = 0;
    const thisWeekStart = startOfWeek(today);
    for (let i = 0; i < 12; i += 1) {
      const weekStart = addDays(thisWeekStart, -7 * i);
      const weekEnd = addDays(weekStart, 6);
      const weekSessions = sessions.filter((session) => {
        const sessionDate = new Date(`${session.date}T00:00:00`);
        return sessionDate >= weekStart && sessionDate <= weekEnd && sessionDate <= today;
      });
      if (!weekSessions.length) break;
      const weekDone = weekSessions.filter((session) => sessionIsComplete(session, completed)).length;
      if (Math.round((weekDone / weekSessions.length) * 100) >= 80) weeklyAdherenceStreak += 1;
      else break;
    }

    const streakBonus = clamp(currentSessionStreak * 2 + weeklyAdherenceStreak * 4, 0, 12);
    const score = hasTrainingData
      ? clamp(
          Math.round(
            pointsToDateScore * 0.34 +
              weeklyPointsScore * 0.42 +
              planAdherence * 0.12 +
              weeklyAdherence * 0.06 +
              streakBonus,
          ),
          1,
          99,
        )
      : 0;
    const weeklyPercent = weeklyPoints.available
      ? clamp(Math.round((weeklyPoints.earned / weeklyPoints.available) * 100), 0, 100)
      : 0;
    const nextBest =
      weeklyPoints.sessions
        .filter(
          (s) =>
            s.date >= m.today && normalizeSport(s.sport) !== 'Rest' && !getCompletionStatus(s, completed),
        )
        .filter((session) => !sessionIsComplete(session, completed))
        .sort((a, b) => getSessionPoints(b) - getSessionPoints(a))[0] ?? null;

    return {
      score,
      factors,
      label: scoreLabel(score, hasTrainingData),
      headline: headline(score, hasTrainingData),
      weeklyPercent,
      pointsThisWeek: weeklyPoints.earned,
      pointsAvailableThisWeek: weeklyPoints.available,
      pointsToGo: Math.max(weeklyPoints.available - weeklyPoints.earned, 0),
      weekResetText: formatCountdown(weeklyPoints.end),
      currentSessionStreak,
      weeklyAdherence,
      streakBonus,
      weekSessions: weeklyPoints.sessions.slice(0, 5),
      doneKeys,
      nextBest,
      hasTrainingData,
    };
  }, [completed, sessions, stats.adherence, stats.planned, m.today]);

  const r = readiness;
  const [trend, history] = useState<[string, number][]>([]);
  useEffect(() => {
    const id = m.plan?.id;
    if (!id || !r.hasTrainingData || m.loading || m.error) {
      history([]);
      return;
    }
    let active = true;
    const key = 'readiness:' + id;
    AsyncStorage.getItem(key)
      .then((raw) => {
        if (!active) return;
        const old: Record<string, number> = JSON.parse(raw || '{}');
        old[m.today] = r.score;
        const rows = Object.entries(old)
          .filter(([d, n]) => d >= shift(m.today, -27) && d <= m.today && Number.isFinite(n))
          .sort();
        history(rows);
        return AsyncStorage.setItem(key, JSON.stringify(Object.fromEntries(rows)));
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [m.plan?.id, m.today, r.score, r.hasTrainingData, m.loading, m.error]);
  const path = trend
    .map(
      ([d, n], i) =>
        (i ? 'L' : 'M') +
        (((Date.parse(d) - Date.parse(trend[0][0])) / 86400000) * 310) /
          Math.max(1, (Date.parse(m.today) - Date.parse(trend[0][0])) / 86400000) +
        ' ' +
        (102 - n),
    )
    .join(' ');

  return (
    <Page model={m}>
      <Text style={ui.head}>{tab ? 'Volume' : 'Readiness'}</Text>
      <Switch labels={['Readiness', 'Volume']} index={tab} pick={switchTo} />
      {!tab && <Benchmarks log={m.log} plan={m.plan} sessions={sessions.filter(s=>!getCompletionStatus(s,completed))} today={m.today} />}
      {tab ? (
        <Volume log={m.log} today={m.today} />
      ) : (
        <>
          <Gradient>
            <Pressable
              style={ui.spread}
              onPress={() =>
                Alert.alert(
                  'Race readiness',
                  'Your score combines weekly and overall workout points, plan adherence and streaks. It measures preparation for your race. It does not estimate physical recovery or finish time.',
                )
              }
            >
              <Text style={ui.hint}>Race readiness</Text>
              <Text style={ui.hint}>How it works ⓘ</Text>
            </Pressable>
            <View style={ui.row}>
              <View style={{ height: 118, width: 118, alignItems: 'center', justifyContent: 'center' }}>
                <Svg width={118} height={118} style={{ position: 'absolute' }}>
                  <Circle cx={59} cy={59} r={51} stroke="#ffffff22" strokeWidth={8} fill="none" />
                  <Circle
                    cx={59}
                    cy={59}
                    r={51}
                    stroke="#c3dbee"
                    strokeWidth={8}
                    fill="none"
                    strokeDasharray={[320.44, 320.44]}
                    strokeDashoffset={320.44 * (1 - (r.hasTrainingData ? r.score : 0) / 100)}
                    strokeLinecap="round"
                    rotation={-90}
                    origin="59,59"
                  />
                </Svg>
                <Text style={[ui.head, ui.white]}>{r.hasTrainingData ? r.score : '—'}</Text>
                <Text style={ui.hint}>of 100</Text>
              </View>
              <View style={{ flex: 1, gap: 7 }}>
                <Text style={[ui.title, ui.white]}>{r.label}</Text>
                <Text style={ui.hint}>
                  {r.hasTrainingData
                    ? 'Based on workout points, consistency and plan completion.'
                    : 'Complete three scheduled workouts to establish a baseline.'}
                </Text>
              </View>
            </View>
            <View style={ui.spread}>
              <Text style={ui.hint}>Training week</Text>
              <Text style={[ui.label, ui.white]}>
                {r.pointsThisWeek} / {r.pointsAvailableThisWeek} pts
              </Text>
            </View>
            <Track ratio={r.weeklyPercent / 100} />
          </Gradient>
          <View style={[ui.line, { gap: 12 }]}>
            <Text style={ui.title}>Readiness trend</Text>
            {trend.length >= 2 ? (
              <>
                <Svg width="100%" height={108} viewBox="-4 -2 318 108" preserveAspectRatio="none">
                  <Path d="M0 20H310 M0 52H310 M0 84H310" stroke="#e5e7eb" />
                  <Path d={path} stroke="#577898" strokeWidth={2.5} fill="none" />
                  <Circle cx={310} cy={102 - r.score} r={4} fill="#577898" />
                </Svg>
                <View style={ui.spread}>
                  <Text style={ui.meta}>{formatDay(trend[0][0])}</Text>
                  <Text style={ui.meta}>
                    Today · {r.score - trend[0][1] >= 0 ? '+' : ''}
                    {r.score - trend[0][1]} pts
                  </Text>
                </View>
              </>
            ) : (
              <Text style={ui.meta}>Daily scores will appear here as you check in on this device.</Text>
            )}
          </View>
          <Text style={ui.title}>Last 4 weeks</Text>
          {r.factors.map(([name, n, total]) => (
            <View key={name} style={{ gap: 9 }}>
              <View style={ui.spread}>
                <Text style={ui.label}>{name}</Text>
                <Text style={ui.meta}>
                  {n} / {total}
                </Text>
              </View>
              <Track ratio={n / total} />
            </View>
          ))}
          <Text style={[ui.meta, ui.line]}>Current streak · {r.currentSessionStreak} sessions</Text>
          {r.nextBest ? (
            <View>
              <Text style={ui.title}>Next priority</Text>
              <WorkoutRow x={r.nextBest} m={m} />
            </View>
          ) : null}
          <Pressable style={[ui.box, ui.spread]} onPress={() => switchTo(1)}>
            <Text style={ui.label}>Training volume</Text>
            <Text style={ui.tag}>View trends →</Text>
          </Pressable>
        </>
      )}
    </Page>
  );
}
