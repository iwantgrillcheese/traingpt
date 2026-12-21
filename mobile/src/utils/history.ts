import type {
  SessionRow as Session,
  CompletedSessionRow as Done,
  StravaActivityRow as Activity,
} from '../types';
import { findCompletion, sessionIsComplete } from './sessionCompletion';
import { normalizeSport, parseDate } from './training';

export function dateKey(d: Date) {
  return [
    d.getFullYear(),
    String(d.getMonth() + 1).padStart(2, '0'),
    String(d.getDate()).padStart(2, '0'),
  ].join('-');
}
export function shift(key: string, days: number) {
  const d = parseDate(key);
  d.setDate(d.getDate() + days);
  return dateKey(d);
}
export function monday(key: string) {
  return shift(key, -((parseDate(key).getDay() + 6) % 7));
}
export const activityDay = (a: Activity) =>
  a.start_date_local?.slice(0, 10) || (a.start_date ? dateKey(new Date(a.start_date)) : '');
export function sportOf(a: Activity) {
  const raw = a.sport_type || '';
  return /weight|workout|crossfit|strength/i.test(raw) ? 'Strength' : normalizeSport(raw);
}
export function completedDate(x: Session, done: Done[]) {
  const row = findCompletion(done, x);
  if (row?.status === 'done' && row.completed_at) {
    const d = new Date(row.completed_at);
    if (Number.isFinite(d.getTime())) return dateKey(d);
  }
  return x.date;
}
export function matchSessions(sessions: Session[], done: Done[], activities: Activity[]) {
  activities = Array.from(
    new Map(
      activities.map((a, i) => [a.strava_id != null ? 's' + a.strava_id : 'i' + (a.id ?? i), a]),
    ).values(),
  );
  const byId = new Map<string, Activity>(),
    byDay = new Map<string, Activity[]>(),
    used = new Set<Activity>(),
    links = new Map<string, Activity>();
  for (const a of activities) {
    if (a.strava_id != null) byId.set(String(a.strava_id), a);
    const key = activityDay(a) + sportOf(a);
    if (!byDay.has(key)) byDay.set(key, []);
    byDay.get(key)!.push(a);
  }
  function link(x: Session, a: Activity) {
    links.set(x.id, a);
    used.add(a);
  }
  for (const x of sessions) {
    const a = x.strava_id ? byId.get(String(x.strava_id)) : undefined;
    if (a && !used.has(a)) link(x, a);
  }
  const pairs: { x: Session; a: Activity; diff: number; confirmed: boolean }[] = [];
  for (const x of sessions) {
    const sport = normalizeSport(x.sport);
    if (
      x.strava_id ||
      x.training_paused ||
      sport === 'Rest' ||
      sport === 'Session' ||
      findCompletion(done, x)?.status === 'skipped'
    )
      continue;
    const key = completedDate(x, done) + sport;
    for (const a of byDay.get(key) || []) {
      if (used.has(a) || !a.moving_time) continue;
      const diff = x.duration ? Math.abs(a.moving_time / 60 - x.duration) / x.duration : 0.6;
      if (diff <= 0.6) pairs.push({ x, a, diff, confirmed: sessionIsComplete(x, done) });
    }
  }
  pairs.sort((a, b) => Number(b.confirmed) - Number(a.confirmed) || a.diff - b.diff);
  for (const { x, a } of pairs) if (!links.has(x.id) && !used.has(a)) link(x, a);
  return {
    sessions: sessions.map((x) => ({ ...x, stravaActivity: links.get(x.id) })),
    unmatched: activities.filter((a) => !used.has(a)),
  };
}
export type Entry = {
  date: string;
  sport: string;
  seconds: number;
  meters: number | null;
  session?: Session;
  activity?: Activity;
  estimated?: boolean;
};
export function trainingLog(sessions: Session[], done: Done[], unmatched: Activity[]) {
  const rows: Entry[] = [];
  function add(a: Activity, x?: Session) {
    if (!activityDay(a)) return;
    rows.push({
      activity: a,
      session: x,
      sport: sportOf(a),
      date: activityDay(a),
      seconds: Math.max(0, a.moving_time || 0),
      meters: a.distance ?? null,
    });
  }
  for (const x of sessions) {
    if (x.stravaActivity) add(x.stravaActivity, x);
    else if (sessionIsComplete(x, done) && normalizeSport(x.sport) !== 'Rest' && !x.training_paused)
      rows.push({
        session: x,
        date: completedDate(x, done),
        sport: normalizeSport(x.sport),
        seconds: (x.duration || 0) * 60,
        meters: null,
        estimated: true,
      });
  }
  unmatched.forEach((a) => add(a));
  return rows.sort((a, b) => b.date.localeCompare(a.date));
}
export const ranges = ['7 days', '4 weeks', '12 weeks', '1 year'];
export function period(today: string, range: number, offset: number) {
  const end = shift(today, 1),
    count = [7, 4, 12, 12][range];
  function boundary(index: number) {
    if (range !== 3)
      return shift(end, -offset * [7, 28, 84][range] + (index - count) * (range === 0 ? 1 : 7));
    const d = parseDate(end),
      day = d.getDate();
    d.setDate(1);
    d.setMonth(d.getMonth() - 12 * (offset + 1) + index);
    const last = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
    d.setDate(Math.min(day, last));
    return dateKey(d);
  }
  return Array.from({ length: count + 1 }, (_, i) => boundary(i));
}
export const sum = (entries: Entry[], metric = 0) =>
  entries.reduce((acc, x) => acc + (metric === 0 ? x.seconds : metric === 1 ? x.meters || 0 : 1), 0);
export function value(n: number, k = 0) {
  if (k === 2) return n + ' session' + (n === 1 ? '' : 's');
  if (k === 1) return (n / 1609.344).toFixed(1) + ' mi';
  const m = Math.round(n / 60);
  return m < 60 ? m + ' min' : Math.floor(m / 60) + 'h ' + String(m % 60).padStart(2, '0') + 'm';
}
export function measure(entries: Entry[], metric: number) {
  return metric === 1 && entries.length && !entries.some((x) => x.meters != null)
    ? '—'
    : value(sum(entries, metric), metric);
}
export function workBlocks(text: string, duration: number) {
  const match = text.match(/\b(\d{1,2})\s*[x×]\s*(\d+(?:\.\d+)?)\s*(?:min\b|mins\b|minutes?\b|['′])/i);
  if (!match) return [];
  const count = Number(match[1]),
    work = Number(match[2]);
  if (count < 2 || count > 24 || work <= 0 || count * work > duration) return [];
  return Array.from({ length: count }, () => work);
}
