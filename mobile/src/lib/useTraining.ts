import { updateReminders } from './reminders';
import { useEffect, useState, useCallback, useMemo, useRef } from 'react';
import { useFocusEffect } from '@react-navigation/native';
import { Alert, AppState } from 'react-native';
import { supabase } from './supabase';
import { useAuth } from '../auth/AuthProvider';
import type { SessionRow, CompletedSessionRow, StravaActivityRow, PlanRow } from '../types';
import { dateIsPaused, trainingIsPaused, type TrainingPause } from '../utils/trainingPause';
import { matchSessions, trainingLog, dateKey } from '../utils/history';
import { completionMatches, sessionIsComplete } from '../utils/sessionCompletion';

async function pages<T>(table: string, columns: string, user: string, order: string) {
  const result: T[] = [];
  for (let start = 0; ; start += 500) {
    const { data, error } = await supabase
      .from(table)
      .select(columns)
      .eq('user_id', user)
      .order(order, { ascending: false })
      .order('id')
      .range(start, start + 499);
    if (error) throw error;
    result.push(...((data ?? []) as unknown as T[]));
    if (!data || data.length < 500) return result;
  }
}
type Snapshot = {
  raw: SessionRow[];
  completed: CompletedSessionRow[];
  activities: StravaActivityRow[];
  plan: PlanRow | null;
  paused: boolean;
};
export function useTraining() {
  const { user } = useAuth(),
    id = user?.id;
  const [state, set] = useState<Snapshot>({
    raw: [],
    completed: [],
    activities: [],
    plan: null,
    paused: false,
  });
  const [loading, setLoading] = useState(true),
    [refreshing, setRefreshing] = useState(false),
    [error, setError] = useState('');
  const [today, setDay] = useState(dateKey(new Date()));
  const [selected, select] = useState<string | null>(null);
  const version = useRef(0),
    writing = useRef(false);
  const load = useCallback(async () => {
    if (!id || writing.current) return;
    setDay(dateKey(new Date()));
    const seq = ++version.current;
    try {
      const [raw, completed, activityResult, plans, pauses] = await Promise.all([
        pages<SessionRow>(
          'sessions',
          'id,user_id,plan_id,date,sport,title,duration,details,structured_workout,strava_id,coach:raw->coach',
          id,
          'date',
        ),
        pages<CompletedSessionRow>(
          'completed_sessions',
          'user_id,date,session_title,status,session_id,completed_at',
          id,
          'date',
        ),
        pages<StravaActivityRow>(
          'strava_activities',
          'id,strava_id,name,sport_type,start_date,start_date_local,moving_time,distance,average_heartrate,max_heartrate,average_watts,weighted_average_watts,total_elevation_gain,trainer,manual',
          id,
          'start_date',
        ).catch(() => null),
        supabase
          .from('plans')
          .select('id,race_type,race_date,coaching:plan->metadata->coaching')
          .eq('user_id', id)
          .order('created_at', { ascending: false })
          .limit(1),
        supabase.from('training_pauses').select('*').eq('user_id', id),
      ]);
      if (plans.error || pauses.error) throw Error();
      if (version.current !== seq) return;
      const windows = (pauses.data || []) as TrainingPause[];
      const plan = (plans.data?.[0] as PlanRow | undefined) ?? null;
      const active = raw
        .filter((x) => !plan || !x.plan_id || x.plan_id === plan.id || x.date < dateKey(new Date()))
        .reverse();
      set({
        raw: active.map((x) => ({
          ...x,
          training_paused: dateIsPaused(
            x.date,
            windows.filter((p) => p.plan_id === x.plan_id),
          ),
        })),
        completed,
        activities: activityResult ?? [],
        plan,
        paused: trainingIsPaused(windows.filter((p) => p.plan_id === plan?.id)),
      });
      setError(activityResult ? '' : 'Strava results unavailable. Pull down to retry.');
    } catch {
      if (seq === version.current) setError('Could not refresh training. Pull down to retry.');
    } finally {
      if (seq === version.current) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, [id]);
  useFocusEffect(
    useCallback(() => {
      load();
      const sub = AppState.addEventListener('change', (v) => {
        if (v === 'active') load();
      });
      const tick = setInterval(() => {
        if (dateKey(new Date()) !== today) load();
      }, 60000);
      return () => {
        sub.remove();
        clearInterval(tick);
      };
    }, [load, today]),
  );
  useEffect(
    () => () => {
      version.current++;
    },
    [id],
  );
  const refresh = () => {
    if (!writing.current) {
      setRefreshing(true);
      load();
    }
  };
  const { sessions, unmatched } = useMemo(
    () => matchSessions(state.raw, state.completed, state.activities),
    [state],
  );
  const log = useMemo(
    () => trainingLog(sessions, state.completed, unmatched),
    [sessions, state.completed, unmatched],
  );
  useEffect(() => {
    if (id && !loading && !error) updateReminders(id, sessions, state.completed).catch(() => {});
  }, [id, sessions, state.completed, error, loading]);
  const selectedSession = sessions.find((x) => x.id === selected) ?? null;
  const save = async (x: SessionRow, skip = false) => {
    if (writing.current || !id || x.stravaActivity || x.strava_id || x.training_paused)
      throw Error('Unavailable');
    const undo = !skip && sessionIsComplete(x, state.completed);
    writing.current = true;
    version.current++;
    try {
      const { data, error } = await supabase.rpc('set_session_completion', {
        p_session_id: x.id,
        p_status: skip ? 'skipped' : 'done',
        p_undo: undo,
      });
      if (error) throw Error('Could not save workout');
      set((old) => ({
        ...old,
        completed: [
          ...old.completed.filter((row) => !completionMatches(row, x)),
          {
            session_id: x.id,
            date: x.date,
            session_title: x.title || '',
            completed_at: skip || undo ? null : data || new Date().toISOString(),
            status: skip ? 'skipped' : undo ? 'planned' : 'done',
          },
        ],
      }));
    } finally {
      writing.current = false;
      setRefreshing(false);
    }
  };
  return {
    sessions,
    log,
    completed: state.completed,
    paused: state.paused,
    plan: state.plan,
    today,
    loading,
    error,
    refresh,
    refreshing,
    select,
    sheet: {
      session: selectedSession,
      completed: state.completed,
      open: !!selectedSession,
      onClose: () => select(null),
      onMarkDone: (x: SessionRow) => save(x),
      onSkip: async (x: SessionRow) => {
        try {
          await save(x, true);
          select(null);
        } catch {
          Alert.alert('Could not skip session', 'Please try again.');
        }
      },
      onSessionUpdated: (updated: SessionRow) =>
        set((old) => ({ ...old, raw: old.raw.map((x) => (x.id === updated.id ? { ...x, ...updated } : x)) })),
    },
  };
}
export type Training = ReturnType<typeof useTraining>;
