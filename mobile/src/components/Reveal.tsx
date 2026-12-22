import { Coach } from './Coach';
import { useState } from 'react';
import { View, Text, ScrollView, Pressable, ActivityIndicator } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTraining } from '../lib/useTraining';
import { useAuth } from '../auth/AuthProvider';
import { ui, Gradient } from './TrainingUI';
import { Button } from './Coast';
import { monday, shift, value } from '../utils/history';
import { formatDay, normalizeSport } from '../utils/training';
import { WorkoutRow } from '../screens/ScheduleScreen';
import { SessionDetailSheet } from './SessionDetailSheet';
export function Reveal({ finish, id }: { finish: () => void; id: string }) {
  const m = useTraining(),
    safe = useSafeAreaInsets(),
    [chosen, pick] = useState<string | null>(null),
    name = useAuth().user?.user_metadata?.full_name?.split(' ')[0];
  const sessions = m.sessions.filter(
    (x) => x.plan_id === (id || m.plan?.id) && normalizeSport(x.sport) !== 'Rest',
  );
  const starts = Array.from(new Set(sessions.map((s) => monday(s.date))));
  const groups = starts.map((d) => sessions.filter((x) => monday(x.date) === d));
  const minutes = groups.map((group) => group.reduce((n, x) => n + (x.duration || 0), 0)),
    total = minutes.reduce((n, v) => n + v, 0),
    max = Math.max(1, ...minutes);
  const i = Math.max(0, starts.indexOf(chosen || '')),
    w = starts[i];
  return (
    <View
      style={[
        ui.screen,
        { paddingTop: safe.top + 15, paddingBottom: safe.bottom + 12, paddingHorizontal: 24, gap: 16 },
      ]}
    >
      <Text style={ui.title}>TrainGPT</Text>
      {m.loading ? (
        <ActivityIndicator style={{ flex: 1 }} />
      ) : !w ? (
        <View style={{ flex: 1, gap: 18 }}>
          <Text style={ui.title}>Plan saved</Text>
          <Text style={ui.meta}>We couldn’t load the preview. You can retry or open your schedule.</Text>
          <Button label="Reload" press={m.refresh} />
        </View>
      ) : (
        <ScrollView contentContainerStyle={{ gap: 19, paddingVertical: 14 }}>
          <Text style={{ color: '#417761' }}>✓ Plan saved</Text>
          <Text style={ui.head}>Your plan is ready{name ? ', ' + name : ''}.</Text>
          <Gradient>
            <Text style={ui.hint}>{m.plan?.race_date ? formatDay(m.plan.race_date) : 'Your race'}</Text>
            <Text style={[ui.num, ui.white]}>{m.plan?.race_type}</Text>
          </Gradient>
          {m.plan?.coaching ? (
            <>
              <Coach
                title="Your race strategy"
                message={
                  m.plan.coaching.strategy ||
                  'AI review was unavailable. Your timed workouts are ready, and scheduled reviews will try again.'
                }
              />
              {m.plan.coaching.strategy && m.plan.coaching.personalized < m.plan.coaching.requested ? (
                <Text style={ui.meta}>
                  AI personalized {m.plan.coaching.personalized} of {m.plan.coaching.requested} upcoming
                  workouts. The others keep their original timed steps.
                </Text>
              ) : null}
            </>
          ) : null}
          <View style={ui.spread}>
            {[
              [starts.length, 'Training weeks'],
              [value((total * 60) / starts.length), 'Weekly avg.'],
              [value(total * 60), 'Total time'],
            ].map(([n, k]) => (
              <View key={k}>
                <Text style={ui.num}>{n}</Text>
                <Text style={ui.meta}>{k}</Text>
              </View>
            ))}
          </View>
          <Text style={ui.title}>Your progression</Text>
          <ScrollView horizontal contentContainerStyle={{ gap: 4, flexGrow: 1 }}>
            {minutes.map((n, j) => (
              <Pressable
                accessibilityLabel={'Week ' + (j + 1) + ' ' + value(n * 60)}
                key={j}
                style={{ flex: 1, minWidth: 10, height: 115, justifyContent: 'flex-end' }}
                onPress={() => pick(starts[j])}
              >
                <View
                  style={{
                    height: (n / max) * 110,
                    borderRadius: 4,
                    backgroundColor: j === i ? '#274761' : '#9eb6c9',
                  }}
                />
              </Pressable>
            ))}
          </ScrollView>
          <View style={ui.spread}>
            <Text style={ui.title}>
              Week {i + 1} · {formatDay(w).slice(5)}
            </Text>
            <Text style={ui.label}>{value(minutes[i] * 60)}</Text>
          </View>
          <View>
            {Array.from({ length: 7 }, (_, j) => shift(w, j)).map((d) => {
              const rows = groups[i].filter((s) => s.date === d);
              return (
                <View key={d}>
                  <Text style={ui.meta}>
                    {formatDay(d)}
                    {rows.length ? '' : ' · Rest day'}
                  </Text>
                  {rows.map((x) => (
                    <WorkoutRow key={x.id} x={x} m={m} />
                  ))}
                </View>
              );
            })}
          </View>
        </ScrollView>
      )}
      <Button label="Open my plan  →" press={finish} />
      <SessionDetailSheet {...m.sheet} />
    </View>
  );
}
