// node --test scripts/adapt-week-reliability.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { load } from './helpers/load-ts.mjs';

const CRON = 'test-cron-secret';
const USER = '00000000-0000-4000-8000-000000000001';
const PLAN = '00000000-0000-4000-8000-0000000000aa';

function referenceWeekStart(now = new Date()) {
  const tz = 'America/Los_Angeles';
  const todayISO = new Intl.DateTimeFormat('en-CA', {
    timeZone: tz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
  const anchor = new Date(`${todayISO}T12:00:00Z`);
  const jsDay = anchor.getUTCDay();
  const offset = jsDay === 0 ? -6 : 1 - jsDay;
  anchor.setUTCDate(anchor.getUTCDate() + offset);
  return anchor.toISOString().slice(0, 10);
}

function addDaysISO(iso, days) {
  const date = new Date(`${iso}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function buildWeek(startDate, sessionsByOffset) {
  const days = {};
  for (const [offset, items] of Object.entries(sessionsByOffset)) {
    days[addDaysISO(startDate, Number(offset))] = items;
  }
  return { startDate, days, deload: false };
}

function buildPlan(endedStart, nextStart) {
  return {
    planType: 'triathlon',
    params: { raceDate: addDaysISO(nextStart, 40) },
    metadata: { coachRevision: 'rev-1' },
    weeks: [
      buildWeek(endedStart, {
        0: [{ sport: 'run', title: 'Run Easy', durationMinutes: 40, type: 'run_easy' }],
        1: [{ sport: 'bike', title: 'Bike Endurance', durationMinutes: 60, type: 'bike_endurance' }],
        2: [{ sport: 'swim', title: 'Swim Endurance', durationMinutes: 45, type: 'swim_endurance' }],
        5: [{ sport: 'bike', title: 'Long Ride', durationMinutes: 120, priority: 'anchor', type: 'bike_long' }],
      }),
      buildWeek(nextStart, {
        1: [{ sport: 'run', title: 'Run Threshold', durationMinutes: 50, type: 'quality' }],
        3: [{ sport: 'bike', title: 'Bike Endurance', durationMinutes: 70, type: 'bike_endurance' }],
        5: [{ sport: 'bike', title: 'Long Ride', durationMinutes: 150, priority: 'anchor', type: 'bike_long' }],
      }),
    ],
  };
}

function makeDb(state) {
  const api = {
    from(table) {
      const filters = [];
      let mutation = null;
      let insertRow = null;
      let wantSingle = false;
      let op = 'select';

      const match = (row) => filters.every((fn) => fn(row));

      const query = {
        select() {
          op = op === 'insert' || op === 'update' || op === 'delete' ? op : 'select';
          return query;
        },
        insert(row) {
          op = 'insert';
          insertRow = row;
          return query;
        },
        update(value) {
          op = 'update';
          mutation = value;
          return query;
        },
        delete() {
          op = 'delete';
          return query;
        },
        upsert(row) {
          op = 'upsert';
          insertRow = row;
          return query;
        },
        eq(key, value) {
          if (key === 'plan->metadata->>coachRevision') {
            filters.push((row) => row.plan?.metadata?.coachRevision === value);
            return query;
          }
          filters.push((row) => row[key] === value);
          return query;
        },
        is(key, value) {
          if (key === 'plan->metadata->>coachRevision') {
            filters.push((row) => {
              const rev = row.plan?.metadata?.coachRevision;
              return value === null ? rev == null : rev === value;
            });
            return query;
          }
          filters.push((row) => (value === null ? row[key] == null : row[key] === value));
          return query;
        },
        gte(key, value) {
          filters.push((row) => String(row[key] ?? '') >= String(value));
          return query;
        },
        lte(key, value) {
          filters.push((row) => String(row[key] ?? '') <= String(value));
          return query;
        },
        in(key, values) {
          const set = new Set(values);
          filters.push((row) => set.has(row[key]));
          return query;
        },
        or() {
          return query;
        },
        order() {
          return query;
        },
        maybeSingle() {
          wantSingle = true;
          return Promise.resolve(execute());
        },
        then(resolve, reject) {
          return Promise.resolve(execute()).then(resolve, reject);
        },
      };

      function execute() {
        if (state.failTables?.[table]) {
          return { data: null, error: { message: `${table} unavailable`, code: state.failTables[table] } };
        }

        if (table === 'plans') {
          let rows = state.plans.filter(match);
          if (op === 'update' && mutation) {
            if (state.failPlanUpdate) {
              return { data: null, error: { message: 'plan update failed' } };
            }
            if (state.planUpdateConflict) {
              return { data: wantSingle ? null : [], error: null };
            }
            rows.forEach((row) => {
              Object.assign(row, mutation);
              state.planUpdates.push({ id: row.id, plan: structuredClone(mutation.plan) });
            });
            return { data: wantSingle ? rows[0] ?? null : rows, error: null };
          }
          return { data: wantSingle ? rows[0] ?? null : rows, error: null };
        }

        if (table === 'training_pauses') {
          return { data: state.pauses.filter(match), error: null };
        }

        if (table === 'sessions') {
          let rows = state.sessions.filter(match);
          if (op === 'update' && mutation) {
            state.sessionUpdateAttempts += 1;
            if (state.failSessionUpdateOn === state.sessionUpdateAttempts) {
              return { data: null, error: { message: 'session update failed' } };
            }
            rows.forEach((row) => Object.assign(row, mutation));
            state.sessionUpdates.push({ ids: rows.map((r) => r.id), mutation: structuredClone(mutation) });
            return { data: rows, error: null };
          }
          return { data: wantSingle ? rows[0] ?? null : rows, error: null };
        }

        if (table === 'completed_sessions') {
          return { data: state.completed.filter(match), error: null };
        }

        if (table === 'strava_activities') {
          return { data: state.strava.filter(match), error: null };
        }

        if (table === 'plan_adaptations') {
          if (op === 'insert') {
            state.adaptationInsertAttempts += 1;
            if (state.failAdaptationInsertOn === state.adaptationInsertAttempts) {
              return { data: null, error: { message: 'adaptation insert failed' } };
            }
            const exists = state.adaptations.some(
              (row) => row.plan_id === insertRow.plan_id && row.week_index === insertRow.week_index
            );
            if (exists) {
              return { data: null, error: { code: '23505', message: 'duplicate key value violates unique constraint' } };
            }
            const row = { ...insertRow };
            state.adaptations.push(row);
            state.adaptationInserts.push(structuredClone(row));
            return { data: wantSingle ? row : [row], error: null };
          }
          if (op === 'delete') {
            const before = state.adaptations.length;
            state.adaptations = state.adaptations.filter((row) => !match(row));
            state.adaptationDeletes += before - state.adaptations.length;
            return { data: null, error: null };
          }
          const rows = state.adaptations.filter(match);
          return { data: wantSingle ? rows[0] ?? null : rows, error: null };
        }

        return { data: wantSingle ? null : [], error: null };
      }

      return query;
    },
  };
  return api;
}

async function loadRoute(env, db) {
  return load(
    'app/api/adapt-week/route.ts',
    {
      'next/server': {
        NextResponse: { json: (data, init) => Response.json(data, init) },
        NextRequest: Request,
      },
      '@supabase/supabase-js': { createClient: () => db },
      '@/utils/mergeSessionWithStrava': {
        default: (planned) => ({ merged: planned.map((s) => ({ ...s })) }),
      },
      '@/utils/scheduleAthleteContext': {
        assertAthleteContextHonored() {},
      },
    },
    env
  );
}

function baseState(endedStart, nextStart) {
  const plan = buildPlan(endedStart, nextStart);
  return {
    plans: [
      {
        id: PLAN,
        user_id: USER,
        race_date: plan.params.raceDate,
        plan,
        created_at: '2026-01-01',
      },
    ],
    pauses: [],
    sessions: [
      {
        id: 's-ended-run',
        user_id: USER,
        plan_id: PLAN,
        date: endedStart,
        sport: 'run',
        title: 'Run Easy',
        duration: 40,
        // One completion only → low compliance with 4 planned sessions.
        status: 'done',
        raw: { durationMinutes: 40 },
      },
      {
        id: 's-ended-bike',
        user_id: USER,
        plan_id: PLAN,
        date: addDaysISO(endedStart, 1),
        sport: 'bike',
        title: 'Bike Endurance',
        duration: 60,
        status: 'planned',
        raw: { durationMinutes: 60 },
      },
      {
        id: 's-ended-swim',
        user_id: USER,
        plan_id: PLAN,
        date: addDaysISO(endedStart, 2),
        sport: 'swim',
        title: 'Swim Endurance',
        duration: 45,
        status: 'planned',
        raw: { durationMinutes: 45 },
      },
      {
        id: 's-ended-ride',
        user_id: USER,
        plan_id: PLAN,
        date: addDaysISO(endedStart, 5),
        sport: 'bike',
        title: 'Long Ride',
        duration: 120,
        status: 'planned',
        raw: { priority: 'anchor', durationMinutes: 120 },
      },
      {
        id: 's-next-threshold',
        user_id: USER,
        plan_id: PLAN,
        date: addDaysISO(nextStart, 1),
        sport: 'run',
        title: 'Run Threshold',
        duration: 50,
        status: 'planned',
        raw: { durationMinutes: 50, type: 'quality' },
      },
      {
        id: 's-next-bike',
        user_id: USER,
        plan_id: PLAN,
        date: addDaysISO(nextStart, 3),
        sport: 'bike',
        title: 'Bike Endurance',
        duration: 70,
        status: 'planned',
        raw: { durationMinutes: 70 },
      },
      {
        id: 's-next-ride',
        user_id: USER,
        plan_id: PLAN,
        date: addDaysISO(nextStart, 5),
        sport: 'bike',
        title: 'Long Ride',
        duration: 150,
        status: 'planned',
        raw: { priority: 'anchor', durationMinutes: 150 },
      },
    ],
    completed: [],
    strava: [],
    adaptations: [],
    planUpdates: [],
    sessionUpdates: [],
    adaptationInserts: [],
    adaptationDeletes: 0,
    sessionUpdateAttempts: 0,
    adaptationInsertAttempts: 0,
  };
}

function request(path, headers = {}) {
  return {
    nextUrl: new URL(`https://traingpt.co${path}`),
    headers: new Headers(headers),
  };
}

test('missing CRON_SECRET fails closed with 503 (no plan work)', async () => {
  const endedStart = referenceWeekStart();
  const nextStart = addDaysISO(endedStart, 7);
  const state = baseState(endedStart, nextStart);
  const route = await loadRoute(
    {
      SUPABASE_URL: 'https://example.supabase.co',
      SUPABASE_SERVICE_ROLE_KEY: 'service',
    },
    makeDb(state)
  );

  const response = await route.GET(request('/api/adapt-week'));
  assert.equal(response.status, 503);
  const body = await response.json();
  assert.equal(body.success, false);
  assert.match(body.error, /CRON_SECRET/);
  assert.equal(state.adaptationInserts.length, 0);
  assert.equal(state.planUpdates.length, 0);
});

test('invalid cron credentials return 401 and do not mutate data', async () => {
  const endedStart = referenceWeekStart();
  const nextStart = addDaysISO(endedStart, 7);
  const state = baseState(endedStart, nextStart);
  const route = await loadRoute(
    {
      CRON_SECRET: CRON,
      SUPABASE_URL: 'https://example.supabase.co',
      SUPABASE_SERVICE_ROLE_KEY: 'service',
    },
    makeDb(state)
  );

  const response = await route.GET(request('/api/adapt-week', { authorization: 'Bearer wrong' }));
  assert.equal(response.status, 401);
  assert.equal(state.adaptationInserts.length, 0);
  assert.equal(state.planUpdates.length, 0);
  assert.equal(state.sessionUpdates.length, 0);
});

test('authorized run claims adaptation before mutating and applies session mirrors', async () => {
  const endedStart = referenceWeekStart();
  const nextStart = addDaysISO(endedStart, 7);
  const state = baseState(endedStart, nextStart);
  // Missed all sessions → rules engine should change next week.
  const route = await loadRoute(
    {
      CRON_SECRET: CRON,
      SUPABASE_URL: 'https://example.supabase.co',
      SUPABASE_SERVICE_ROLE_KEY: 'service',
      DAILY_EMAIL_TIMEZONE: 'America/Los_Angeles',
    },
    makeDb(state)
  );

  const response = await route.GET(
    request('/api/adapt-week?user=' + USER, { authorization: `Bearer ${CRON}` })
  );
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.success, true);
  assert.equal(body.errors?.length ?? 0, 0, JSON.stringify(body.errors));
  assert.equal(state.adaptationInserts.length, 1, 'claim/insert must happen');
  assert.equal(state.adaptations.length, 1);
  assert.ok(state.planUpdates.length >= 1, 'plan must be saved when changes exist');
  assert.ok(state.sessionUpdates.length >= 1, 'session mirrors must run');
  assert.ok((state.adaptations[0].changes?.length ?? 0) >= 1);

  // Retry must not insert a second adaptation claim for the same week.
  const retry = await route.GET(
    request('/api/adapt-week?user=' + USER, { authorization: `Bearer ${CRON}` })
  );
  assert.equal(retry.status, 200);
  assert.equal(state.adaptationInserts.length, 1, 'retry must not double-claim');
  assert.equal(state.adaptations.length, 1);
});

test('failed plan save releases claim so a later retry can recover', async () => {
  const endedStart = referenceWeekStart();
  const nextStart = addDaysISO(endedStart, 7);
  const state = baseState(endedStart, nextStart);
  state.failPlanUpdate = true;
  const route = await loadRoute(
    {
      CRON_SECRET: CRON,
      SUPABASE_URL: 'https://example.supabase.co',
      SUPABASE_SERVICE_ROLE_KEY: 'service',
    },
    makeDb(state)
  );

  const response = await route.GET(
    request('/api/adapt-week?user=' + USER, { authorization: `Bearer ${CRON}` })
  );
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.ok((body.errors?.length ?? 0) >= 1, 'plan save failure must be reported');
  assert.equal(state.adaptations.length, 0, 'claim must be released when plan is not saved');
  assert.ok(state.adaptationDeletes >= 1);
  assert.equal(state.planUpdates.length, 0);
});

test('session update failure after plan save keeps claim to prevent double adaptation', async () => {
  const endedStart = referenceWeekStart();
  const nextStart = addDaysISO(endedStart, 7);
  const state = baseState(endedStart, nextStart);
  state.failSessionUpdateOn = 1;
  const route = await loadRoute(
    {
      CRON_SECRET: CRON,
      SUPABASE_URL: 'https://example.supabase.co',
      SUPABASE_SERVICE_ROLE_KEY: 'service',
    },
    makeDb(state)
  );

  const first = await route.GET(
    request('/api/adapt-week?user=' + USER, { authorization: `Bearer ${CRON}` })
  );
  assert.equal(first.status, 200);
  const firstBody = await first.json();
  assert.ok((firstBody.errors?.length ?? 0) >= 1, 'session failure must surface');
  assert.equal(state.adaptations.length, 1, 'claim retained after partial failure');
  assert.equal(state.planUpdates.length, 1, 'plan already saved');
  assert.equal(state.adaptationDeletes, 0);

  // Clear session failure and retry: must not insert a second claim; may resume mirrors.
  state.failSessionUpdateOn = null;
  const insertsBefore = state.adaptationInserts.length;
  const sessionUpdatesBefore = state.sessionUpdates.length;
  const second = await route.GET(
    request('/api/adapt-week?user=' + USER, { authorization: `Bearer ${CRON}` })
  );
  assert.equal(second.status, 200);
  assert.equal(state.adaptationInserts.length, insertsBefore, 'no second claim on retry');
  assert.ok(state.sessionUpdates.length > sessionUpdatesBefore, 'retry resumes session mirror');
});
