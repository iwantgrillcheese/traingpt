import { PGlite } from '@electric-sql/pglite';
import { readFileSync as read } from 'node:fs';
import assert from 'node:assert/strict';
const db = new PGlite();
const user = '10000000-0000-0000-0000-000000000001';
const pid = '20000000-0000-0000-0000-000000000001';
const sid = '30000000-0000-0000-0000-000000000001';
await db.exec(`create role anon;create role authenticated;create schema auth;
create function auth.uid() returns uuid language sql as $$select '${user}'::uuid$$;
create table public.sessions(id uuid,user_id uuid,plan_id uuid,date date,sport text,title text,duration int,status text,strava_id text,details text,raw jsonb,structured_workout text);
create table public.plans(id uuid,user_id uuid,plan jsonb);
create table public.completed_sessions(id uuid,session_id uuid,user_id uuid,date date,session_title text,status text,created_at timestamptz,plan_id uuid,sport text);
create table public.training_pauses(plan_id uuid,user_id uuid,status text);`);
const old = read('supabase/migrations/20261001032546_preserve_completion_history_and_moves.sql', 'utf8');
await db.exec(old.slice(old.indexOf('create or replace function public.move_training_session')));
await db.exec(read('supabase/migrations/20261226211500_coach_change.sql', 'utf8'));
const {
  rows: [{ tue, wed, mon }],
} = await db.query(
  "select (date_trunc('week',current_date)::date+8)::text tue,(date_trunc('week',current_date)::date+9)::text wed,(date_trunc('week',current_date)::date+7)::text mon",
);
const item = { title: 'Run Easy', sport: 'run', durationMinutes: 50, type: 'run_easy' };
const days = { [tue]: [item] };
await db.query('insert into plans values($1,$2,$3)', [
  pid,
  user,
  JSON.stringify({
    days,
    weeks: [{ phase: 'Base', days }],
    params: { restDay: 'Monday', raceDate: '2099-10-01' },
  }),
]);
await db.query("insert into sessions values($1,$2,$3,$4,'run','Run Easy',50,'planned')", [
  sid,
  user,
  pid,
  tue,
]);
const apply = (from, to, n = 50) =>
  db.query("select public.apply_coach_change($1,$2,50,$3,$4,'UTC')", [sid, from, to, n]);
await assert.rejects(apply(tue, mon), /availability/);
await assert.rejects(apply(tue, tue, 60), /Invalid change/);
await apply(tue, wed);
await assert.rejects(apply(tue, tue, 30), /Session changed/);
await db.exec("update sessions set status='done'");
await assert.rejects(apply(wed, wed, 35), /Session changed/);
await db.exec("update sessions set status='planned'");
await apply(wed, wed, 35);
const {
  rows: [{ plan, date, duration }],
} = await db.query('select plan,date::text,duration from sessions,plans');
assert.equal(date, wed);
assert.equal(duration, 35);
assert.equal(plan.days[wed][0].durationMinutes, 35);
assert.deepEqual(plan.days, plan.weeks[0].days);
assert.deepEqual(plan.days[tue], []);
console.log('SQL passed: move, shorten, rest day, stale, done, no increases, both plan mirrors');
await db.close();
