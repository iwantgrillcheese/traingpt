import type { Guide } from '../utils/guidedTour';
import { Alert } from 'react-native';
import { VoiceCoach } from './VoiceCoach';
import { supabase } from '../lib/supabase';
import type { useTraining } from '../lib/useTraining';
import { getCompletionStatus, normalizeSport } from '../utils/training';
import { monday, shift } from '../utils/history';

export function WeekCoach({
  m,
  tourWeek,
  guide,
}: {
  guide?: Guide;
  m: ReturnType<typeof useTraining>;
  tourWeek?: string;
}) {
  if (!m.plan) return null;
  const start = monday(m.today);
  const active = m.sessions.filter((s) => !s.training_paused && normalizeSport(s.sport) !== 'Rest');
  const upcoming = active.filter(
    (s) => s.plan_id === m.plan?.id && s.date >= m.today && s.date < shift(start, 14),
  );
  const schedule = upcoming.map((s, slot) => ({
    slot,
    date: s.date,
    sport: s.sport || '',
    title: s.title || '',
    minutes: s.duration || 0,
    shortenOnly: /^long (run|ride)$/i.test(s.title || ''),
    editable:
      !m.paused &&
      !s.strava_id &&
      !getCompletionStatus(s, m.completed) &&
      (/^long (run|ride)$/i.test(s.title || '')
        ? (s.duration || 0) > 20
        : (s.duration || 0) >= 20 &&
          /^(swim (technique|endurance)|bike endurance|run easy|easy run)$/i.test(s.title || '')) &&
      upcoming.filter((other) => other.date === s.date).length === 1,
  }));
  return (
    <VoiceCoach
      guide={guide}
      context={{
        tourWeek,
        today: m.today,
        planId: m.plan.id,
        schedule,
        log: m.log
          .filter((e) => e.date >= shift(m.today, -27) && e.date <= m.today)
          .slice(-60)
          .map((e) => ({
            date: e.date,
            sport: e.sport,
            minutes: Math.round(e.seconds / 60),
            meters: e.meters,
            estimated: e.estimated,
          })),
      }}
      onReview={async (draft) => {
        if (draft.kind !== 'week') throw Error('Invalid workout.');
        const v = draft.value;
        const session = upcoming[v.slot];
        if (!session || !schedule[v.slot]?.editable) throw Error('Refresh your calendar and try again.');
        const { error } = await supabase.rpc('apply_coach_change', {
          p_session: session.id,
          p_expected: session.date,
          p_minutes: session.duration,
          p_date: v.date,
          p_new_minutes: v.minutes,
          p_zone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
        });
        if (error) {
          m.refresh();
          throw Error('Could not confirm this change. Check your calendar, rest days and availability.');
        }
        m.refresh();
        guide?.skip();
        Alert.alert('Workout updated', session.title + ' · ' + v.date + ' · ' + v.minutes + ' min');
      }}
    />
  );
}
