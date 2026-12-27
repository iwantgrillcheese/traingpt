import { WeekCoach } from './WeekCoach';
import { planTour, type TourPlan } from '../utils/planTour';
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
export function Reveal({ finish, id, plan }: { plan: TourPlan; finish: () => void; id: string }) {
  const m = useTraining(),
    safe = useSafeAreaInsets(),
    [chosen, pick] = useState<string | null>(null),
    meta = useAuth().user?.user_metadata,
    name = meta?.full_name?.split(' ')[0];
  const sessions = m.sessions.filter(
    (x) => x.plan_id === (id || m.plan?.id) && normalizeSport(x.sport) !== 'Rest',
  );
  const tour = plan?.weeks?.length
    ? planTour(plan, chosen || '', meta?.training_defaults?.['Run threshold'], sessions)
    : null;
  const starts = tour?.weeks.map((x) => x.start) || Array.from(new Set(sessions.map((s) => monday(s.date))));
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
      ) : !w || !sessions.length ? (
        <View style={{ flex: 1, gap: 18 }}>
          <Text style={ui.title}>Plan saved</Text>
          <Text style={ui.meta}>We couldn’t load the preview. You can retry or open your schedule.</Text>
          <Button label="Reload" press={m.refresh} />
        </View>
      ) : (
        <ScrollView contentContainerStyle={{ gap: 19, paddingVertical: 14 }}>
          <Text style={{ color: '#417761' }}>✓ Plan saved</Text>
          <Text style={ui.head}>Your plan is ready{name ? ', ' + name : ''}.</Text>
          {tour && (
            <>
              <Text style={ui.label}>
                Week {i + 1} · {tour.weeks[i].focus}
              </Text>
              {m.plan?.id === id && <WeekCoach m={m} tourWeek={w} />}
            </>
          )}
          <Gradient>
            <Text style={ui.hint}>{m.plan?.race_date ? formatDay(m.plan.race_date) : 'Your race'}</Text>
            <Text style={[ui.num, ui.white]}>{m.plan?.race_type}</Text>
          </Gradient>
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
          {tour && (
            <>
              {!!tour.goal && <Text style={ui.label}>{tour.goal}</Text>}
              <Text style={ui.title}>How we’ll get there</Text>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={{ gap: 8 }}
              >
                {tour.blocks.map((b) => (
                  <Pressable
                    accessibilityRole="button"
                    key={b.first}
                    onPress={() => pick(starts[b.first - 1])}
                    style={[
                      ui.box,
                      {
                        gap: 5,
                        borderWidth: 1,
                        borderColor: i + 1 >= b.first && i + 1 <= b.last ? '#274761' : 'transparent',
                      },
                    ]}
                  >
                    <Text style={ui.meta}>
                      {b.first === b.last ? 'Week ' + b.first : 'Weeks ' + b.first + '–' + b.last}
                    </Text>
                    <Text style={ui.label}>{b.phase}</Text>
                  </Pressable>
                ))}
              </ScrollView>
              {!!tour.checkpoint && <Text style={ui.meta}>{tour.checkpoint}</Text>}
            </>
          )}
          <Text style={ui.meta}>Tap a week to see what matters most.</Text>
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
          {tour && (
            <View style={[ui.box, { gap: 9 }]}>
              <View style={ui.spread}>
                <Pressable
                  disabled={!i}
                  accessibilityLabel="Previous week"
                  onPress={() => pick(starts[i - 1])}
                  hitSlop={10}
                >
                  <Text style={[ui.title, { opacity: i ? 1 : 0.2 }]}>←</Text>
                </Pressable>
                <Text style={ui.title}>{tour.weeks[i].phase}</Text>
                <Pressable
                  disabled={i === starts.length - 1}
                  accessibilityLabel="Next week"
                  onPress={() => pick(starts[i + 1])}
                  hitSlop={10}
                >
                  <Text style={[ui.title, { opacity: i === starts.length - 1 ? 0.2 : 1 }]}>→</Text>
                </Pressable>
              </View>
              <Text style={ui.label}>{tour.weeks[i].focus}</Text>
              <Text style={ui.tag}>
                {tour.weeks[i].keys.length
                  ? 'Key sessions · ' + tour.weeks[i].keys.length
                  : 'No priority sessions marked'}
              </Text>
              {tour.weeks[i].keys.map((k, j) => (
                <Text key={j} style={ui.label}>
                  {formatDay(k.slice(0, 10))}
                  {k.slice(10)}
                </Text>
              ))}
            </View>
          )}
          {tour && (
            <View style={[ui.box, { gap: 9 }]}>
              <Text style={ui.title}>Your training numbers</Text>
              {tour.targets.map((t) => (
                <View key={t.label} style={ui.spread}>
                  <Text style={ui.meta}>{t.label}</Text>
                  <Text style={ui.label}>{t.value}</Text>
                </View>
              ))}
              {tour.zones ? (
                <>
                  <Text style={ui.label}>Run threshold · {tour.zones.threshold} bpm</Text>
                  <Text style={ui.meta}>Estimated running zones · Friel method, Z5 combined</Text>
                  <Text style={ui.label}>
                    {tour.zones.bpm.map((v, n) => 'Z' + (n + 1) + '  ' + v).join('   ·   ')} bpm
                  </Text>
                </>
              ) : (
                <Text style={ui.meta}>
                  Add your run threshold heart rate in Settings → Training zones to estimate running zones.
                </Text>
              )}
            </View>
          )}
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
