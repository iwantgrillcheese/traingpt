import { useFocusEffect } from '@react-navigation/native';
import { dateIsPaused, type TrainingPause } from '../utils/trainingPause';
import { completionMatches, sessionIsComplete } from '../utils/sessionCompletion';
import { useCallback, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, radius, spacing, typography } from '../design/theme';
import { useAuth } from '../auth/AuthProvider';
import { supabase } from '../lib/supabase';
import type { CompletedSessionRow, PlanRow, SessionRow, StravaActivityRow } from '../types';
import Feather from '@expo/vector-icons/Feather';
import { SessionCard, SportIcon } from '../components/SessionCard';
import { SessionDetailSheet } from '../components/SessionDetailSheet';
import { CoachUpdateCard } from '../components/CoachUpdateCard';
import { cleanTitle, formatDay, formatMinutes, getNextSession, getTodaysSessions, normalizeSport, getCompletionStatus } from '../utils/training';
import { getActiveWeekReferenceDate, getSessionPoints, getWeeklyPointStats } from '../utils/sessionPoints';
import { sessionHasSameDayStravaMatch } from '../utils/stravaMatching';

function dateKey(date: Date) {
  return [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0')].join('-');
}

function startOfToday() {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return today;
}

function weeksToRace(plan?: PlanRow | null) {
  const raceDate = plan?.race_date ?? plan?.plan?.raceDate ?? plan?.plan?.race_date;
  if (!raceDate) return null;
  const race = new Date(`${raceDate}T00:00:00`);
  if (Number.isNaN(race.getTime())) return null;
  const days = Math.ceil((race.getTime() - startOfToday().getTime()) / 86400000);
  if (days < 0) return 'Race complete';
  if (days < 7) return `${days} days to race day`;
  return `${Math.ceil(days / 7)} weeks to race day`;
}

function isRestSession(session?: SessionRow | null) {
  if (!session) return false;
  const sport = normalizeSport(session.sport);
  const text = `${session.title ?? ''} ${session.details ?? ''}`.toLowerCase();
  return sport === 'Rest' || text.includes('rest day') || text === 'rest' || text.includes('recovery day');
}

export function TodayScreen() {
  const { user } = useAuth();
  const insets = useSafeAreaInsets();
  const [sessions, setSessions] = useState<SessionRow[]>([]);
  const [completed, setCompleted] = useState<CompletedSessionRow[]>([]);
  const [stravaActivities, setStravaActivities] = useState<StravaActivityRow[]>([]);
  const [plan, setPlan] = useState<PlanRow | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selectedSession, setSelectedSession] = useState<SessionRow | null>(null);

  const load = useCallback(async () => {
    if (!user?.id) return;
    setError(null);

    const [{ data: sessionRows, error: sessionError }, { data: completedRows, error: completedError }, { data: stravaRows }, { data: planRows }] = await Promise.all([
      supabase.from('sessions').select('id,user_id,plan_id,date,sport,title,duration,details,structured_workout,strava_id').eq('user_id', user.id).order('date', { ascending: true }).limit(500),
      supabase.from('completed_sessions').select('id,user_id,date,session_title,status,session_id,completed_at').eq('user_id', user.id),
      supabase.from('strava_activities').select('id,user_id,strava_id,name,sport_type,start_date,start_date_local,moving_time,distance').eq('user_id', user.id).order('start_date', { ascending: false }).limit(120),
      supabase.from('plans').select('id,user_id,race_type,race_date,plan').eq('user_id', user.id).order('created_at', { ascending: false }).limit(1),
    ]);

    if (sessionError || completedError) {
      setError(sessionError?.message ?? completedError?.message ?? 'Could not load training data.');
    }

    const { data: pauses, error: pauseError } = await supabase.from('training_pauses').select('*').eq('user_id', user.id);
    if (pauseError) { setLoading(false); return; }
    setSessions(((sessionRows ?? []) as SessionRow[]).map(session => ({ ...session, training_paused: dateIsPaused(session.date, ((pauses ?? []) as TrainingPause[]).filter(pause => pause.plan_id === session.plan_id)) })));
    setCompleted((completedRows ?? []) as CompletedSessionRow[]);
    setStravaActivities((stravaRows ?? []) as StravaActivityRow[]);
    setPlan(((planRows ?? []) as PlanRow[])[0] ?? null);
    setLoading(false);
  }, [user?.id]);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  const refresh = async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  };

  const [selectedDay, setSelectedDay] = useState<string | null>(null);
  const today = startOfToday();
  const todayKey = dateKey(today);
  const days = Array.from({ length: 7 }, (_, index) => {
    const day = new Date(today);
    day.setDate(day.getDate() - (today.getDay() + 6) % 7 + index);
    return day;
  });
  const browsing = selectedDay && days.some(day => dateKey(day) === selectedDay) ? selectedDay : null;
  const todaysSessions = getTodaysSessions(sessions);
  const nextSession = getNextSession(sessions);
  const visible = browsing ? sessions.filter(item => item.date === browsing) : todaysSessions;
  const heroSession = visible.find(item => !isRestSession(item) && !item.training_paused && !getCompletionStatus(item, completed))
    ?? visible[0] ?? (browsing ? null : nextSession);
  const status = heroSession ? getCompletionStatus(heroSession, completed) : null;
  const activeWeekDate = useMemo(() => getActiveWeekReferenceDate(sessions), [sessions]);
  const pointStats = useMemo(() => getWeeklyPointStats(sessions, completed, activeWeekDate), [sessions, completed, activeWeekDate]);
  const heroPoints = heroSession ? getSessionPoints(heroSession) : 0;
  const heroViaStrava = heroSession && status === 'done' ? sessionHasSameDayStravaMatch(heroSession, stravaActivities) : false;
  const raceCountdown = weeksToRace(plan);
  const heroIsRest = isRestSession(heroSession);
  const duration = formatMinutes(heroSession?.duration);
  const goal = heroSession?.details?.replace(/Purpose:|Workout:|Intensity:/gi, '').trim();
  const remaining = (browsing ? visible : sessions.filter(item => item.date && item.date >= todayKey))
    .filter(item => item.id !== heroSession?.id);
  const upcoming = browsing ? remaining : remaining.filter(item => !getCompletionStatus(item, completed));
  const loggedToday = browsing ? [] : remaining.filter(item => item.date === todayKey && getCompletionStatus(item, completed));
  const progress = pointStats.available ? Math.min(100, 100 * pointStats.earned / pointStats.available) : 0;
  const heading = browsing ? formatDay(browsing) : 'Today';
  const state = status === 'done' ? (heroViaStrava ? 'Via Strava' : 'Completed') :
    heroSession?.training_paused ? 'Paused' : status === 'skipped' ? 'Skipped' : heroPoints && !heroIsRest ? `${heroPoints} pts` : '';

  const updateSessionLocally = (updated: SessionRow) => {
    setSessions((prev) => prev.map((session) => (session.id === updated.id ? { ...session, ...updated } : session)));
    setSelectedSession((prev) => (prev?.id === updated.id ? { ...prev, ...updated } : prev));
  };

  const markDoneFor = async (session: SessionRow) => {
    if (!user?.id || !session.title) return;
    const undo = getCompletionStatus(session, completed) === 'done';
    const existing = completed.filter((row) => !completionMatches(row, session));
    const next = [...existing, { user_id: user.id, session_id: session.id, completed_at: undo ? null : new Date().toISOString(), date: session.date, session_title: String(session.title), status: undo ? 'planned' : 'done' }];
    setCompleted(next);

    const { data: completedAt, error } = await supabase.rpc('set_session_completion', { p_session_id: session.id, p_status: 'done', p_undo: undo });
    if (error) { await load(); throw new Error(error.message); }
    setCompleted(rows => rows.map(row => row.session_id === session.id ? { ...row, completed_at: completedAt } : row));
  };

  const skipSession = async (session: SessionRow) => {
    if (!user?.id || !session.title) return;
    const existing = completed.filter((row) => !completionMatches(row, session));
    const next = [...existing, { user_id: user.id, session_id: session.id, completed_at: null, date: session.date, session_title: String(session.title), status: 'skipped' }];
    setCompleted(next);

    const { error } = await supabase.rpc('set_session_completion', { p_session_id: session.id, p_status: 'skipped', p_undo: false });
    if (error) { await load(); }
  };

  if (loading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator />
        <Text style={styles.loadingText}>Opening today’s workout...</Text>
      </View>
    );
  }

  return (
    <>
      <ScrollView
        style={styles.container}
        contentContainerStyle={[styles.content, { paddingTop: insets.top + 14 }]}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} />}
      >
        <View style={styles.row}>
          <Text style={styles.brand}>TrainGPT</Text>
          <Text style={styles.meta}>{raceCountdown ?? today.toLocaleDateString('en-US', { month: 'long', year: 'numeric' })}</Text>
        </View>
        <View style={styles.row}>
          <Text style={styles.title}>{heading}</Text>
          {browsing ? <Pressable hitSlop={10} onPress={() => setSelectedDay(null)}><Text style={styles.link}>Today</Text></Pressable>
            : <Text style={styles.meta}>{formatDay(todayKey)}</Text>}
        </View>
        <View style={styles.days}>
          {days.map(day => {
            const key = dateKey(day);
            const active = key === (browsing ?? todayKey);
            const items = sessions.filter(item => item.date === key && !item.training_paused && !isRestSession(item));
            const done = items.length > 0 && items.every(item => sessionIsComplete(item, completed));
            return (
              <Pressable key={key} accessibilityRole="button" accessibilityState={{ selected: active }}
                accessibilityLabel={formatDay(key) + (done ? ', complete' : items.length ? ', scheduled' : '')}
                onPress={() => setSelectedDay(key === todayKey ? null : key)} style={[styles.day, active && styles.active]}>
                <Text style={[styles.initial, active && styles.onDark]}>{day.toLocaleDateString('en-US', { weekday: 'narrow' })}</Text>
                <Text style={[styles.number, active && styles.onDark]}>{day.getDate()}</Text>
                <View style={styles.marker}>{done ? <Feather name="check" size={13} color={active ? colors.lime : colors.success} />
                  : items.length ? <View style={[styles.dot, active && { backgroundColor: colors.lime }]} /> : null}</View>
              </Pressable>
            );
          })}
        </View>
        {error ? <Text style={styles.error}>{error}</Text> : null}
        {heroSession ? (
          <Pressable accessibilityRole="button" onPress={() => setSelectedSession(heroSession)}
            style={({ pressed }) => [styles.hero, pressed && { opacity: 0.93 }]}>
            <View style={styles.row}>
              <SportIcon light sport={normalizeSport(heroSession.sport)} />
              <Text style={styles.sport}>{!browsing && heroSession.date !== todayKey ? formatDay(heroSession.date) + ' · ' : ''}{normalizeSport(heroSession.sport)}</Text>
              <Text style={styles.state}>{state}</Text>
            </View>
            <Text style={styles.workout}>{heroIsRest ? 'Rest day' : cleanTitle(heroSession.title)}</Text>
            {duration && !heroIsRest ? <Text style={styles.duration}>{duration}</Text> : null}
            {goal ? <Text style={styles.goal} numberOfLines={3}>{goal}</Text> : null}
            <View style={styles.action}>
              <Text style={styles.button}>{heroIsRest ? 'Recovery notes' : status || heroSession.training_paused ? 'View session' : 'View workout'}</Text>
              <Feather name="arrow-up-right" size={21} color={colors.ink} />
            </View>
          </Pressable>
        ) : <Text style={styles.empty}>No workout scheduled {browsing ? 'for this day' : 'today'}.</Text>}

        <View style={styles.week}>
          <View style={styles.row}>
            <Text style={styles.label}>{dateKey(activeWeekDate) < dateKey(days[0]) ? 'Last training week' : dateKey(activeWeekDate) > dateKey(days[6]) ? 'Next training week' : 'This week'}</Text>
            <Text style={styles.meta}>{pointStats.earned} / {pointStats.available || 0} pts</Text>
          </View>
          <View style={styles.track}><View style={[styles.fill, { width: `${progress}%` }]} /></View>
        </View>
        <CoachUpdateCard />
        {upcoming.length ? (
          <View>
            <Text style={styles.section}>{browsing ? 'Also on this day' : 'Coming up'}</Text>
            {(browsing ? upcoming : upcoming.slice(0, Math.max(3, visible.length - 1))).map(session => (
              <SessionCard key={session.id} session={session} completed={completed} stravaActivities={stravaActivities} onPress={() => setSelectedSession(session)} />
            ))}
          </View>
        ) : null}
        {loggedToday.length ? (
          <View>
            <Text style={styles.section}>Logged today</Text>
            {loggedToday.map(session => (
              <SessionCard key={session.id} session={session} completed={completed} stravaActivities={stravaActivities} onPress={() => setSelectedSession(session)} />
            ))}
          </View>
        ) : null}
      </ScrollView>

      <SessionDetailSheet
        session={selectedSession}
        completed={completed}
        open={Boolean(selectedSession)}
        onClose={() => setSelectedSession(null)}
        onMarkDone={markDoneFor}
        onSkip={skipSession}
        onSessionUpdated={updateSessionLocally}
      />
    </>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  content: { paddingHorizontal: spacing.pageX, paddingBottom: 40 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.background },
  loadingText: { marginTop: 12, color: colors.muted },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  brand: { color: colors.ink, fontSize: 19, fontWeight: '900', letterSpacing: -0.9 },
  meta: { color: colors.muted, fontSize: 13, fontWeight: '600', flexShrink: 1, textAlign: 'right' },
  title: { ...typography.title, color: colors.ink, marginVertical: 15, flexShrink: 1 },
  link: { color: colors.success, fontWeight: '700' },
  days: { flexDirection: 'row', gap: 4, marginBottom: 18 },
  day: { flex: 1, alignItems: 'center', paddingTop: 8, paddingBottom: 4, borderRadius: 14, gap: 3 },
  active: { backgroundColor: colors.forest },
  initial: { color: colors.muted, fontSize: 11, fontWeight: '600' },
  number: { color: colors.ink, fontSize: 16, fontWeight: '700' },
  onDark: { color: colors.surface },
  marker: { height: 13, justifyContent: 'center' },
  dot: { width: 5, height: 5, borderRadius: 3, backgroundColor: colors.success },
  error: { color: colors.danger, marginBottom: 16 },
  hero: { backgroundColor: colors.forest, padding: 21, borderRadius: 23 },
  sport: { ...typography.kicker, color: colors.lime, flex: 1 },
  state: { color: colors.mist, fontSize: 13, fontWeight: '600', flexShrink: 1 },
  workout: { color: colors.surface, fontSize: 32, lineHeight: 36, fontWeight: '800', letterSpacing: -1.25, marginTop: 18 },
  duration: { color: colors.lime, fontSize: 24, fontWeight: '600', letterSpacing: -0.6, marginTop: 5 },
  goal: { marginTop: 12, color: colors.mist, fontSize: 15, lineHeight: 21 },
  action: { marginTop: 22, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 50, padding: 14, backgroundColor: colors.lime, borderRadius: 14 },
  button: { color: colors.ink, fontWeight: '700', fontSize: 16, flexShrink: 1 },
  empty: { backgroundColor: colors.surface, borderRadius: radius.card, padding: 22, color: colors.ink, fontSize: 17 },
  week: { paddingVertical: 22 },
  label: { fontWeight: '700', color: colors.ink, fontSize: 16 },
  track: { marginTop: 10, backgroundColor: colors.border, borderRadius: 4, height: 7 },
  fill: { backgroundColor: colors.success, height: 7, borderRadius: 4 },
  section: { color: colors.ink, fontWeight: '800', fontSize: 22, letterSpacing: -0.7, marginVertical: 10 },
});
