import {useAuth} from '../auth/AuthProvider';
import {history,liveTarget} from '../utils/fitness';
import { runPaces } from '../utils/pace';
import { useMetricPace } from '../components/RunPace';
import { RunPace } from './RunPace';
import { ActivityReview } from './ActivityReview';
import { ui } from './TrainingUI';
import { useState } from 'react';
import { Linking, Modal, Pressable, ScrollView, Text, View } from 'react-native';
import type { CompletedSessionRow, SessionRow } from '../types';
import { apiFetch } from '../lib/api';
import { cleanTitle, formatDay, formatMinutes, getCompletionStatus, normalizeSport } from '../utils/training';
import { getSessionPoints, getSessionPriority } from '../utils/sessionPoints';
import { Alert } from 'react-native';
import { Art, Button, sportColor } from './Coast';
import { focus, breakdown } from '../utils/workout';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Feather from '@expo/vector-icons/Feather';
import { dateKey } from '../utils/history';

type Props = {
  session: SessionRow | null;
  completed: CompletedSessionRow[];
  open: boolean;
  onClose: () => void;
  onMarkDone: (session: SessionRow) => Promise<void> | void;
  onSkip?: (session: SessionRow) => Promise<void> | void;
  onSessionUpdated?: (session: SessionRow) => void;
};
export function SessionDetailSheet(props: Props) {
  return props.open && props.session ? (
    <Workout key={props.session.id} {...props} session={props.session} />
  ) : null;
}
function Workout({
  session,
  completed,
  onClose,
  onSkip,
  onSessionUpdated,
  onMarkDone,
}: Props & { session: SessionRow }) {
  const [structuredWorkout, setStructuredWorkout] = useState(session.structured_workout),
    [error, setError] = useState<string | null>(null),
    [plus, setPlusRequired] = useState(false),
    [generating, setGenerating] = useState(false),
    [busy, lock] = useState(false),
    [expanded, set] = useState<number[]>([]);
  const safe = useSafeAreaInsets(),
    sport = normalizeSport(session.sport),
    a = session.stravaActivity,
    status = getCompletionStatus(session, completed),
    done = status === 'done';
  const km = useMetricPace();
  const today=dateKey(new Date());
  const tests=history(useAuth().user?.user_metadata?.fitness_tests_v1,today);
  const target=!status&&!a&&!session.strava_id&&!session.training_paused&&session.date>=today&&!/taper|deload|recovery week|reduced long/i.test(session.details||'')?liveTarget(session.title||'',tests,today,km):null;
  const benchmark=/benchmark|calibration/i.test(session.title||'');
  const display = (text: string) => (sport === 'Run' ? runPaces(text, km) : text);
  const workout = { ...session, structured_workout: structuredWorkout };
  const parts = breakdown(workout).map((p) => ({ ...p, body: display(p.body), amount: display(p.amount) }));
  const toggle = (i: number) => set((old) => (old.includes(i) ? old.filter((j) => j !== i) : [...old, i]));
  const primary = async () => {
    if (busy) return;
    lock(true);
    try {
      await onMarkDone(session);
      onClose();
    } catch {
      Alert.alert('Could not save workout', 'Please try again.');
    } finally {
      lock(false);
    }
  };

  const generateDetails = async () => {
    setGenerating(true);
    setError(null);
    setPlusRequired(false);

    try {
      const response = await apiFetch('/api/generate-detailed-session', {
        method: 'POST',
        body: JSON.stringify({
          sessionId: session.id,
          title: session.title,
          sport: session.sport,
          date: session.date,
          details: session.details ?? '',
          fueling: { enabled: false },
        }),
      });

      const payload = await response.json().catch(() => ({}));

      if (!response.ok || !payload?.structured_workout) {
        if (payload?.code === 'PLUS_REQUIRED') {
          setPlusRequired(true);
          setError('Detailed workouts are included with TrainGPT Plus.');
          return;
        }

        setError(payload?.error || 'Could not generate details. Please try again.');
        return;
      }

      const nextWorkout = String(payload.structured_workout).trim();
      setStructuredWorkout(nextWorkout);
      onSessionUpdated?.({ ...session, structured_workout: nextWorkout });
    } catch (err) {
      console.error('[SessionDetailSheet] generate details failed', err);
      setError('Could not reach TrainGPT. Please try again.');
    } finally {
      setGenerating(false);
    }
  };
  const profile = parts
    .map((p, i) => ({ p, i }))
    .filter(({ p }) => p.amount || /main set|warm|cool|drill/i.test(p.name));
  const accent = sportColor[sport] || '#65849e';
  return (
    <Modal visible presentationStyle="pageSheet" animationType="slide" onRequestClose={onClose}>
      <ScrollView style={ui.screen} contentContainerStyle={{ paddingBottom: 26 }}>
        <View
          style={{
            padding: 23,
            minHeight: a ? 114 : 222,
            justifyContent: 'space-between',
            backgroundColor: '#172638',
          }}
        >
          <Art sport={sport} />
          <View style={ui.spread}>
            <Text style={ui.hint}>{formatDay(session.date)}</Text>
            <Pressable
              accessibilityLabel="Close workout"
              onPress={onClose}
              hitSlop={12}
              style={{ padding: 8, borderRadius: 22, backgroundColor: '#ffffff29' }}
            >
              <Feather name="x" color="white" size={19} />
            </Pressable>
          </View>
          {!a ? (
            <View style={{ gap: 7 }}>
              <Text style={ui.hint}>
                {sport}
                {status ? ' · ' + status : ''}
              </Text>
              <Text style={[ui.head, ui.white]}>{display(cleanTitle(session.title))}</Text>
              <Text style={[ui.label, ui.white]}>
                {[formatMinutes(session.duration), getSessionPriority(session) + ' session']
                  .filter(Boolean)
                  .join('  ·  ')}
              </Text>
            </View>
          ) : null}
        </View>
        <View style={{ paddingHorizontal: 22, gap: 16, paddingTop: 15 }}>
          {sport === 'Run' ? <RunPace /> : null}
          {target&&<View style={[ui.box,{gap:6}]}><Text style={ui.tag}>Current benchmark</Text><Text style={ui.title}>{target}</Text><Text style={ui.meta}>Use this guide in place of older numbers below. Keep easier recovery and warm-up targets.</Text></View>}
          {benchmark&&<Text style={ui.label}>{/benchmark/i.test(session.title||'')?'After the test, log your result in Readiness → Benchmarks.':'Easy comparison only. Do not log this as a threshold.'}</Text>}
          {a ? <ActivityReview activity={a} session={session} /> : null}
          <View style={[ui.line, { gap: 8 }]}>
            <Text style={ui.title}>{a ? 'Original session focus' : 'Session focus'}</Text>
            <Text style={[ui.meta, { fontSize: 15, lineHeight: 23 }]}>{display(focus(workout))}</Text>
          </View>
          {profile.length > 1 ? (
            <View style={{ gap: 12 }}>
              <Text style={ui.title}>Workout profile</Text>
              <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 5 }}>
                {profile.map(({ p, i }) => {
                  const reps = Math.max(1, Math.min(16, Number(p.amount.match(/^(\d+)\s*[x×]/i)?.[1]) || 1));
                  return (
                    <Pressable
                      accessibilityLabel={p.name}
                      key={i}
                      onPress={() => toggle(i)}
                      style={{ flex: Math.min(5, reps + 1), gap: 6 }}
                    >
                      <View
                        style={{
                          height: 68,
                          flexDirection: 'row',
                          alignItems: 'flex-end',
                          gap: 2,
                          opacity: expanded.length && !expanded.includes(i) ? 0.45 : 1,
                        }}
                      >
                        {Array.from({ length: reps }, (_, j) => (
                          <View
                            key={j}
                            style={{
                              flex: 1,
                              height: /warm|cool|recover/i.test(p.name) ? 26 : reps > 1 ? 66 : 46,
                              backgroundColor: accent,
                              borderRadius: 3,
                            }}
                          />
                        ))}
                      </View>
                      <Text numberOfLines={1} style={[ui.meta, { fontSize: 11 }]}>
                        {p.amount || p.name}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
              <Text style={ui.meta}>Tap a block to see its steps.</Text>
            </View>
          ) : null}
          {parts.length ? (
            <>
              <View style={ui.spread}>
                <Text style={ui.title}>Workout breakdown</Text>
                <Pressable
                  hitSlop={10}
                  onPress={() => set(expanded.length === parts.length ? [] : parts.map((_, i) => i))}
                >
                  <Text style={ui.meta}>
                    {expanded.length === parts.length ? 'Collapse all' : 'Expand all'}
                  </Text>
                </Pressable>
              </View>
              {parts.map((p, i) => (
                <Pressable
                  key={i}
                  onPress={() => toggle(i)}
                  style={[ui.row, ui.line, { alignItems: 'flex-start' }]}
                >
                  <View
                    style={{ height: 9, width: 9, borderRadius: 9, backgroundColor: accent, marginTop: 5 }}
                  />
                  <View style={{ flex: 1, gap: 6 }}>
                    <View style={ui.spread}>
                      <Text style={[ui.label, { flex: 1 }]}>{p.name}</Text>
                      <Text style={ui.label}>{p.amount}</Text>
                      <Feather name={expanded.includes(i) ? 'chevron-up' : 'chevron-down'} size={16} />
                    </View>
                    {p.body ? (
                      <Text
                        numberOfLines={expanded.includes(i) ? undefined : 2}
                        style={[ui.meta, { fontSize: 14, lineHeight: 21 }]}
                      >
                        {p.body}
                      </Text>
                    ) : null}
                  </View>
                </Pressable>
              ))}
            </>
          ) : null}
          <View style={ui.spread}>
            <Text style={ui.meta}>Training value</Text>
            <Text style={ui.label}>{getSessionPoints(session)} pts</Text>
          </View>
          {error ? <Text style={{ color: '#a13d37' }}>{error}</Text> : null}
          {!a && !benchmark ? (
            <Pressable
              disabled={generating}
              style={ui.line}
              onPress={() =>
                plus
                  ? Linking.openURL('https://traingpt.co/plan-preview?feature=detailed-workouts')
                  : generateDetails()
              }
            >
              <Text style={ui.meta}>
                {generating
                  ? 'Generating…'
                  : plus
                    ? 'View Plus'
                    : structuredWorkout
                      ? 'Regenerate workout details'
                      : 'Generate workout details'}
              </Text>
            </Pressable>
          ) : null}
        </View>
      </ScrollView>
      <View
        style={[ui.row, { padding: 16, paddingBottom: Math.max(16, safe.bottom), backgroundColor: 'white' }]}
      >
        <View style={{ flex: 1 }}>
          <Button
            disabled={busy || generating}
            label={
              a || session.strava_id
                ? 'Synced with Strava · Close'
                : session.training_paused
                  ? 'Close'
                  : busy
                    ? 'Saving…'
                    : done
                      ? 'Completed · Undo'
                      : session.date > dateKey(new Date())
                        ? 'Mark complete early'
                        : 'Mark complete'
            }
            press={a || session.strava_id || session.training_paused ? onClose : primary}
          />
        </View>
        {!a && !session.strava_id && !session.training_paused && !done && !status && onSkip ? (
          <Pressable
            disabled={busy}
            accessibilityLabel="Workout options"
            style={[ui.box, { borderRadius: 28 }]}
            onPress={() =>
              Alert.alert('Workout options', display(cleanTitle(session.title)), [
                { text: 'Cancel', style: 'cancel' },
                { text: 'Skip workout', style: 'destructive', onPress: () => onSkip(session) },
              ])
            }
          >
            <Feather name="more-horizontal" size={20} />
          </Pressable>
        ) : null}
      </View>
    </Modal>
  );
}
