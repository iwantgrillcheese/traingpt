import { evidence } from '../utils/athleteEvidence';
import { runPaces } from '../utils/pace';
import type { Entry } from '../utils/history';
import { useState, useMemo } from 'react';
import { Modal, Pressable, ScrollView, Text, View, TextInput, Alert } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAuth } from '../auth/AuthProvider';
import { supabase } from '../lib/supabase';
import { ui, C } from './TrainingUI';
import { useMetricPace } from './RunPace';
import {
  calculate,
  history,
  displayTest,
  current,
  clock,
  raceGoal,
  scenario,
  type TestKind,
} from '../utils/fitness';
import type { PlanRow, SessionRow } from '../types';

const options: Record<TestKind, string> = {
  bike: 'FTP',
  power20: '20 min test',
  run: 'Run threshold',
  swim: 'CSS',
  cssPair: '400 / 200 m',
};
function field(label: string, value: string, set: (x: string) => void) {
  return (
    <View key={label} style={{ gap: 5 }}>
      <Text style={ui.label}>{label}</Text>
      <TextInput
        accessibilityLabel={label}
        placeholder="—"
        keyboardType="numbers-and-punctuation"
        value={value}
        onChangeText={set}
        style={[ui.box, { color: C.ink, fontSize: 18 }]}
        maxLength={10}
      />
    </View>
  );
}
export function Benchmarks({
  today,
  plan,
  sessions,
  log,
}: {
  today: string;
  plan: PlanRow | null;
  sessions: SessionRow[];
  log: Entry[];
}) {
  const { user } = useAuth(),
    km = useMetricPace(),
    safe = useSafeAreaInsets();
  const [open, show] = useState(false),
    [kind, choose] = useState<TestKind>('bike'),
    [a, A] = useState(''),
    [b, B] = useState(''),
    [busy, lock] = useState(false),
    [date, setDate] = useState(today);
  const [inputs, setInputs] = useState(['', '', '', '', plan?.finish_goal || '']);
  const signals = useMemo(
    () =>
      evidence(
        log.flatMap((e) => (e.activity ? [e.activity] : [])),
        Date.now(),
      ),
    [log, today],
  );
  const trend = signals.comparableRunPaces;
  const rows = history(user?.user_metadata?.fitness_tests_v1, today);
  const next = sessions
    .filter((s) => s.date >= today && !s.stravaActivity && /benchmark|calibration/i.test(s.title || ''))
    .sort((a, b) => a.date.localeCompare(b.date))[0];
  const result = calculate(kind, a, b, km ? 'km' : 'mi', date);
  const valid =
    result &&
    current(history([result], today), result.sport, today) &&
    new Date(date).toISOString().slice(0, 10) === date;
  const goal = raceGoal(inputs[4]),
    race = scenario(plan?.race_type || '', inputs[0], inputs[1], inputs[2], inputs[3], km);
  async function save() {
    if (!result || !valid || busy) return;
    lock(true);
    try {
      const updated = history(
        [result, ...rows.filter((r) => r.date !== date || r.sport !== result.sport)],
        today,
      );
      const { error } = await supabase.auth.updateUser({ data: { fitness_tests_v1: updated } });
      if (error) throw error;
      A('');
      B('');
      Alert.alert('Benchmark saved', displayTest(result, km) + ' · ' + date);
    } catch {
      Alert.alert('Could not save', 'Check your connection and try again.');
    } finally {
      lock(false);
    }
  }
  return (
    <>
      <Pressable
        accessibilityRole="button"
        style={[ui.box, { gap: 6 }]}
        onPress={() => {
          setInputs((old) => [...old.slice(0, 4), old[4] || plan?.finish_goal || '']);
          show(true);
        }}
      >
        <View style={ui.spread}>
          <Text style={ui.title}>Benchmarks</Text>
          <Text style={ui.tag}>Review →</Text>
        </View>
        <Text style={ui.meta}>
          {next ? next.title + ' · ' + next.date : 'Log a test or check your race splits'}
        </Text>
      </Pressable>
      <Modal visible={open} animationType="slide" onRequestClose={() => show(false)}>
        <View style={{ flex: 1, backgroundColor: C.paper, paddingTop: safe.top + 12 }}>
          <View style={[ui.spread, { paddingHorizontal: 20 }]}>
            <Text style={ui.head}>Benchmarks</Text>
            <Pressable hitSlop={14} onPress={() => show(false)}>
              <Text style={ui.label}>Done</Text>
            </Pressable>
          </View>
          <ScrollView
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={{ padding: 20, gap: 14, paddingBottom: 100 }}
          >
            <Text style={ui.meta}>
              The latest confirmed result in the past eight weeks guides upcoming targets. Only log a
              dedicated test or known threshold.
            </Text>
            {(['bike', 'run', 'swim'] as const).map((s) => {
              const latest = current(rows, s, today),
                previous = rows.filter((r) => r.sport === s && r !== latest)[0];
              return (
                <View key={s}>
                  <View style={ui.spread}>
                    <Text style={ui.label}>{options[s]}</Text>
                    <Text style={ui.label}>
                      {latest ? displayTest(latest, km) + ' · ' + latest.date : 'Unconfirmed'}
                    </Text>
                  </View>
                  {previous && (
                    <Text style={ui.meta}>
                      Earlier · {displayTest(previous, km)} · {previous.date}
                    </Text>
                  )}
                </View>
              );
            })}
            {!!signals.bestRecordedRuns.length && (
              <>
                <Text style={ui.title}>Strava · best recorded runs</Text>
                <Text style={ui.meta}>
                  Whole activities near each distance in the last year. Moving times can exclude stops.
                </Text>
                {signals.bestRecordedRuns.map((r) => (
                  <Text key={r.km} style={ui.label}>
                    {Number(r.km.toFixed(1))} km · {r.movingTime} · {r.date}
                  </Text>
                ))}
              </>
            )}
            {trend?.last28DaysPerKm && trend.prior28DaysPerKm && (
              <Text style={ui.meta}>
                At about {trend.bpm} bpm your median pace went from{' '}
                {runPaces(trend.prior28DaysPerKm + '/km', km)} to{' '}
                {runPaces(trend.last28DaysPerKm + '/km', km)} in the last four weeks versus the previous four.
                Terrain and conditions may differ.
              </Text>
            )}
            <Text style={ui.title}>Log a result</Text>
            <View style={[ui.row, { flexWrap: 'wrap' }]}>
              {(Object.keys(options) as TestKind[]).map((k) => (
                <Pressable
                  key={k}
                  onPress={() => {
                    choose(k);
                    A('');
                    B('');
                  }}
                >
                  <Text style={[ui.tag, k === kind && { backgroundColor: C.ink, color: 'white' }]}>
                    {options[k]}
                  </Text>
                </Pressable>
              ))}
            </View>
            {field('Test date · YYYY-MM-DD', date, setDate)}
            {field(
              kind === 'bike'
                ? 'FTP · watts'
                : kind === 'power20'
                  ? '20 min average · watts'
                  : kind === 'run'
                    ? 'Threshold pace · M:SS/' + (km ? 'km' : 'mi')
                    : kind === 'swim'
                      ? 'CSS · M:SS/100 m'
                      : '400 m time · M:SS',
              a,
              A,
            )}
            {kind === 'cssPair' && field('200 m time · M:SS', b, B)}
            <Pressable
              disabled={!valid || busy}
              onPress={save}
              style={[ui.box, { backgroundColor: valid ? C.ink : C.soft }]}
            >
              <Text style={[ui.label, { color: valid ? 'white' : C.accent, textAlign: 'center' }]}>
                {busy
                  ? 'Saving…'
                  : valid && result
                    ? 'Confirm ' + options[result.sport] + ' · ' + displayTest(result, km)
                    : 'Enter a valid recent test'}
              </Text>
            </Pressable>
            {plan && /ironman|sprint|olympic|70\.3|140\.6/i.test(plan.race_type || '') && (
              <>
                <Text style={ui.title}>{plan.race_type} · race rehearsal</Text>
                <Text style={ui.meta}>
                  Try sustainable race efforts including the run off the bike. This is a standard-distance
                  calculation. Terrain, weather and fatigue can change the outcome. Edits here are temporary.
                </Text>
                {[
                  'Swim · M:SS/100 m',
                  'Bike · ' + (km ? 'km/h' : 'mph'),
                  'Run · M:SS/' + (km ? 'km' : 'mi'),
                  'Transitions combined · minutes',
                  'Finish goal · H:MM:SS',
                ].map((label, i) =>
                  field(label, inputs[i], (v) => setInputs((old) => old.map((x, j) => (i === j ? v : x)))),
                )}
                {race && (
                  <View style={[ui.box, { gap: 8 }]}>
                    <Text style={ui.title}>{clock(race.total)} projected from splits</Text>
                    <Text style={ui.meta}>
                      {race.splits
                        .map((s, i) => ['Swim', 'Bike', 'Run', 'Transitions'][i] + ' ' + clock(s))
                        .join(' · ')}
                    </Text>
                    {!!goal && (
                      <Text style={ui.label}>
                        {goal === race.total
                          ? 'On target'
                          : clock(Math.abs(goal - race.total)) +
                            (goal > race.total ? ' under goal' : ' over goal')}
                      </Text>
                    )}
                  </View>
                )}
              </>
            )}
          </ScrollView>
        </View>
      </Modal>
    </>
  );
}
