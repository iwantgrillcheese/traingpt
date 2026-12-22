import { preference, updateReminders } from '../lib/reminders';
import { useTraining } from '../lib/useTraining';
import { Button, Art } from '../components/Coast';
import { ui, C, Panel, Gradient } from '../components/TrainingUI';
import { DeviceEventEmitter, TextInput, Switch, Linking, Share } from 'react-native';
import Feather from '@expo/vector-icons/Feather';
import { Highlights } from '../components/PlanGenerationExperience';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useCallback, useEffect, useState } from 'react';
import * as ExpoLinking from 'expo-linking';
import * as WebBrowser from 'expo-web-browser';
import { ActivityIndicator, Alert, Pressable, RefreshControl, ScrollView, Text, View } from 'react-native';
import { RunPace } from '../components/RunPace';
import { metricPace } from '../utils/pace';
import { useAuth } from '../auth/AuthProvider';
import { supabase } from '../lib/supabase';
import { apiFetch } from '../lib/api';

type StravaState = {
  connected: boolean;
  athleteId: string | null;
  activityCount: number;
  recentCount: number;
  totalHours: number;
  runCount: number;
  bikeCount: number;
  swimCount: number;
  latestActivityDate: string | null;
};

const emptyStravaState: StravaState = {
  connected: false,
  athleteId: null,
  activityCount: 0,
  recentCount: 0,
  totalHours: 0,
  runCount: 0,
  bikeCount: 0,
  swimCount: 0,
  latestActivityDate: null,
};

function formatLatestActivity(value: string | null) {
  if (!value) return 'No activities synced yet';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Recently synced';
  return `Latest activity ${new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' }).format(date)}`;
}

function getQueryParam(url: string, key: string) {
  const queryStart = url.indexOf('?');
  const hashStart = url.indexOf('#');
  const query = queryStart >= 0 ? url.slice(queryStart + 1, hashStart >= 0 ? hashStart : undefined) : '';
  const hash = hashStart >= 0 ? url.slice(hashStart + 1) : '';
  const params = new URLSearchParams(`${query}${query && hash ? '&' : ''}${hash}`);
  return params.get(key);
}

export function GearScreen() {
  const insets = useSafeAreaInsets();
  const { user, signOut } = useAuth();
  const [resettingPlan, setResettingPlan] = useState(false);
  const [resettingAllData, setResettingAllData] = useState(false);
  const [disconnectingStrava, setDisconnectingStrava] = useState(false);
  const [loadingStrava, setLoadingStrava] = useState(true);
  const [connectingStrava, setConnectingStrava] = useState(false);
  const [syncingStrava, setSyncingStrava] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [strava, setStrava] = useState<StravaState>(emptyStravaState);

  const [unavailable, fail] = useState(false),
    [highlights, stats] = useState<{ label: string; value: string; detail: string }[]>([]),
    [play, animate] = useState(false);
  const isOwner = user?.email?.toLowerCase() === 'me@cameronmcdiarmid.com';
  const stravaReady = strava.connected;

  const loadStrava = useCallback(async () => {
    if (!user?.id) return;
    setLoadingStrava(true);

    try {
      const response = await apiFetch('/api/strava/mobile-status', { method: 'GET' });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload?.error || 'Could not load Strava status.');

      const activityCount = Number(payload.activityCount ?? payload.recentActivityCount ?? 0);

      fail(false);
      stats(Array.isArray(payload.highlights) ? payload.highlights.slice(0, 5) : []);
      setStrava({
        connected: Boolean(payload.connected),
        athleteId: payload.athleteId ? String(payload.athleteId) : null,
        activityCount,
        recentCount: Number(payload.recentActivityCount ?? Math.min(payload.activityCount || 0, 180)),
        totalHours: Number(payload.totalHours ?? 0),
        runCount: Number(payload.runCount ?? 0),
        bikeCount: Number(payload.bikeCount ?? 0),
        swimCount: Number(payload.swimCount ?? 0),
        latestActivityDate: payload.latestActivityDate ?? null,
      });
    } catch (error) {
      console.error('[Settings] load Strava status failed', error);
      fail(true);
      setStrava(emptyStravaState);
    } finally {
      setLoadingStrava(false);
    }
  }, [user?.id]);

  useEffect(() => {
    loadStrava();
  }, [loadStrava]);

  const refresh = async () => {
    setRefreshing(true);
    await loadStrava();
    setRefreshing(false);
  };

  const clearPlanData = async () => {
    if (!user?.id) throw new Error('No signed-in user.');

    const { error: completedError } = await supabase
      .from('completed_sessions')
      .delete()
      .eq('user_id', user.id);
    if (completedError) throw completedError;

    const { error: sessionsError } = await supabase.from('sessions').delete().eq('user_id', user.id);
    if (sessionsError) throw sessionsError;

    const { error: plansError } = await supabase.from('plans').delete().eq('user_id', user.id);
    if (plansError) throw plansError;
  };

  const clearStravaData = async () => {
    if (!user?.id) throw new Error('No signed-in user.');

    const { error: activitiesError } = await supabase
      .from('strava_activities')
      .delete()
      .eq('user_id', user.id);
    if (activitiesError) throw activitiesError;

    const { error: profileError } = await supabase
      .from('profiles')
      .update({
        strava_access_token: null,
        strava_refresh_token: null,
        strava_expires_at: null,
        strava_athlete_id: null,
      })
      .eq('id', user.id);

    if (profileError) throw profileError;
  };

  const connectStrava = async () => {
    if (connectingStrava) return;
    setConnectingStrava(true);

    try {
      const appRedirect = ExpoLinking.createURL('strava/callback');
      const response = await apiFetch('/api/strava/mobile-connect', {
        method: 'POST',
        body: JSON.stringify({ appRedirect }),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok || !payload?.url)
        throw new Error(payload?.error || 'Could not start Strava connection.');

      const result = await WebBrowser.openAuthSessionAsync(payload.url, appRedirect);
      if (result.type === 'success') {
        const success = getQueryParam(result.url, 'success');
        const error = getQueryParam(result.url, 'error');
        if (error) throw new Error(error);
        if (success === 'strava_connected') {
          await loadStrava();
          Alert.alert('Strava connected', 'Your account is connected. Sync now to import recent activities.');
        }
      }
    } catch (error) {
      console.error('[Settings] Strava connect failed', error);
      Alert.alert(
        'Strava connection failed',
        error instanceof Error ? error.message : 'Could not connect Strava right now.',
      );
    } finally {
      setConnectingStrava(false);
    }
  };

  const syncStrava = async () => {
    if ((!stravaReady && !strava.connected) || syncingStrava) return;
    setSyncingStrava(true);
    try {
      const response = await apiFetch('/api/strava_sync', { method: 'POST' });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload?.error || 'Strava sync failed.');
      await loadStrava();
      animate(true);
    } catch (error) {
      console.error('[Settings] Strava sync failed', error);
      Alert.alert('Sync failed', error instanceof Error ? error.message : 'Could not sync Strava right now.');
    } finally {
      setSyncingStrava(false);
    }
  };

  const disconnectStrava = async () => {
    if (!user?.id || disconnectingStrava) return;

    Alert.alert(
      'Disconnect Strava?',
      'This removes your Strava connection and synced activity history from TrainGPT. Your Strava account is not changed.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Disconnect',
          style: 'destructive',
          onPress: async () => {
            setDisconnectingStrava(true);
            try {
              await clearStravaData();
              await loadStrava();
              Alert.alert('Strava disconnected', 'Your Strava data has been removed from this account.');
            } catch (error) {
              console.error('[Settings] disconnect Strava failed', error);
              Alert.alert('Disconnect failed', 'Could not disconnect Strava right now.');
            } finally {
              setDisconnectingStrava(false);
            }
          },
        },
      ],
    );
  };

  const resetTrainingPlan = async () => {
    if (!user?.id || resettingPlan) return;

    Alert.alert(
      'Reset training plan?',
      'This removes your current plan, sessions, and completed session history. Your Strava connection and synced activities stay connected.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Reset plan',
          style: 'destructive',
          onPress: async () => {
            setResettingPlan(true);
            try {
              await clearPlanData();
              await updateReminders(user.id, [], []).catch(() => {});
              DeviceEventEmitter.emit('trainingPlanCleared');
            } catch (error) {
              console.error('[Settings] reset plan failed', error);
              Alert.alert('Reset failed', 'Could not reset your plan yet. Try again in a moment.');
            } finally {
              setResettingPlan(false);
            }
          },
        },
      ],
    );
  };

  const resetAllAppData = async () => {
    if (!user?.id || resettingAllData || !isOwner) return;

    Alert.alert(
      'Reset all app data?',
      'This gives this account a clean slate by clearing your plan, sessions, completed sessions, synced Strava activities, and Strava connection.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Reset all',
          style: 'destructive',
          onPress: async () => {
            setResettingAllData(true);
            try {
              await clearPlanData();
              await clearStravaData();
              await loadStrava();
              await updateReminders(user.id, [], []).catch(() => {});
              DeviceEventEmitter.emit('trainingPlanCleared');
            } catch (error) {
              console.error('[Settings] reset all data failed', error);
              Alert.alert('Reset failed', 'Could not reset all app data yet. Try again in a moment.');
            } finally {
              setResettingAllData(false);
            }
          },
        },
      ],
    );
  };

  const m = useTraining(),
    meta = user?.user_metadata || {},
    km = meta.distance_unit === 'km';
  const [screen, open] = useState(''),
    [saving, save] = useState(false),
    [name, setName] = useState(String(meta.full_name || '')),
    [password, pass] = useState(''),
    [remind, time] = useState('');
  const [prefs, change] = useState<Record<string, string>>(meta.training_defaults || {});
  useEffect(() => {
    if (user?.id)
      preference(user.id)
        .then(time)
        .catch(() => {});
  }, [user?.id]);
  const close = () => {
    open('');
    pass('');
    animate(false);
  };
  const update = async (data: Record<string, unknown>, pwd?: string) => {
    save(true);
    try {
      const { error } = await supabase.auth.updateUser(pwd ? { password: pwd } : { data });
      if (error) throw error;
      close();
    } catch (e) {
      Alert.alert('Could not save', e instanceof Error ? e.message : 'Please try again.');
    } finally {
      save(false);
    }
  };
  const schedule = async (t: string) => {
    if (!user || saving) return;
    save(true);
    try {
      await updateReminders(user.id, m.sessions, m.completed, t);
      time(t);
    } catch (e) {
      Alert.alert('Unable to schedule reminders', e instanceof Error ? e.message : 'Please try again.');
    } finally {
      save(false);
    }
  };
  const row = (
    icon: keyof typeof Feather.glyphMap,
    label: string,
    action: () => void = () => open(label),
    value = '',
    danger = false,
  ) => (
    <Pressable key={label} style={[ui.row, { minHeight: 54, gap: 13 }]} onPress={action}>
      <Feather name={icon} size={19} color={danger ? '#ab4141' : '#494f58'} />
      <View style={[ui.line, ui.row, { flex: 1, minHeight: 54 }]}>
        <Text style={[ui.label, { flex: 1, fontWeight: '400', color: danger ? '#ab4141' : C.ink }]}>
          {label}
        </Text>
        <Text style={[ui.meta, { color: value === 'Connected' ? '#41755f' : C.gray }]}>{value}</Text>
        <Feather name="chevron-right" size={15} color="#abb0b7" />
      </View>
    </Pressable>
  );
  const group = (title: string, items: React.ReactNode) => (
    <View style={{ gap: 8 }}>
      <Text style={ui.meta}>{title}</Text>
      <View style={[ui.box, { paddingVertical: 0, gap: 0, overflow: 'hidden' }]}>{items}</View>
    </View>
  );
  const full = String(meta.full_name || meta.name || 'Athlete profile');
  const active = syncingStrava || connectingStrava || disconnectingStrava || loadingStrava;
  const field = (key: string, placeholder: string) => (
    <View key={key} style={{ gap: 6 }}>
      <Text style={ui.meta}>{key}</Text>
      <TextInput
        placeholder={placeholder}
        style={ui.box}
        value={String(prefs[key] || '')}
        onChangeText={(v) => change({ ...prefs, [key]: v })}
      />
    </View>
  );
  const highlightsList = highlights.length
    ? highlights
    : strava.activityCount
      ? [
          {
            label: 'Activities imported',
            value: String(strava.activityCount),
            detail: strava.totalHours + ' hours in the latest ' + strava.recentCount + ' activities',
          },
        ]
      : [];
  if (play && highlightsList.length)
    return <Highlights count={strava.recentCount} items={highlightsList} finish={() => animate(false)} />;
  return (
    <ScrollView
      style={{ backgroundColor: '#f7f7f6' }}
      contentContainerStyle={{ padding: 20, paddingTop: insets.top + 16, paddingBottom: 50, gap: 21 }}
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          onRefresh={() => {
            refresh();
            m.refresh();
          }}
        />
      }
    >
      <Text style={[ui.title, { fontSize: 21, fontWeight: '700', letterSpacing: -1.1 }]}>TrainGPT</Text>
      <Text style={ui.head}>Settings</Text>
      <Pressable style={[ui.row, { gap: 15 }]} onPress={() => open('Profile')}>
        <View
          style={{
            width: 61,
            height: 61,
            borderRadius: 32,
            alignItems: 'center',
            justifyContent: 'center',
            overflow: 'hidden',
          }}
        >
          <Art small />
          <Text style={[ui.num, ui.white]}>
            {full
              .split(' ')
              .slice(0, 2)
              .map((s) => s[0])
              .join('')
              .toUpperCase()}
          </Text>
        </View>
        <View style={{ flex: 1, gap: 5 }}>
          <Text style={ui.title}>{full}</Text>
          <Text style={ui.meta}>View and edit profile</Text>
        </View>
        <Feather name="chevron-right" size={17} />
      </Pressable>
      <Pressable onPress={() => open('Training plan')}>
        <Gradient>
          <Text style={ui.hint}>{m.paused ? 'Training paused' : 'Current training plan'}</Text>
          <Text style={[ui.num, ui.white]}>{m.plan?.race_type || 'Training plan'} ›</Text>
          {m.plan?.race_date ? <Text style={ui.hint}>{m.plan.race_date}</Text> : null}
        </Gradient>
      </Pressable>
      {group('Training', [
        row('sliders', 'Training preferences'),
        row('activity', 'Training zones'),
        row('compass', 'Units of measurement', undefined, km ? 'Kilometers' : 'Miles'),
      ])}
      {group(
        'Connections',
        row(
          'link',
          'Strava',
          undefined,
          loadingStrava ? 'Checking…' : unavailable ? 'Retry' : stravaReady ? 'Connected' : 'Connect',
        ),
      )}
      {group('Preferences', [
        row('bell', 'Notifications', undefined, remind || 'Off'),
        row('lock', 'Privacy & data'),
      ])}
      {group('Account', [
        row('user', 'Account details', () => open('Profile')),
        row('help-circle', 'Help & support'),
      ])}
      <Button
        white
        label="Sign out"
        press={() =>
          Alert.alert('Sign out?', 'Your account and training history will stay saved.', [
            { text: 'Cancel' },
            { text: 'Sign out', onPress: signOut },
          ])
        }
      />
      {screen ? (
        <Panel title={screen} close={close}>
          {screen === 'Profile' ? (
            <>
              <Text style={ui.meta}>{user?.email}</Text>
              <TextInput style={ui.box} value={name} onChangeText={setName} placeholder="Name" />
              <Button
                label="Save name"
                disabled={!name.trim() || saving}
                press={() => update({ full_name: name.trim() })}
              />
              <TextInput
                style={ui.box}
                secureTextEntry
                value={password}
                onChangeText={pass}
                placeholder="New password"
                textContentType="newPassword"
              />
              <Button
                label="Update password"
                disabled={!password || saving}
                press={() => update({}, password)}
              />
            </>
          ) : null}
          {screen === 'Training plan' ? (
            <>
              <Gradient>
                <Text style={[ui.title, ui.white]}>{m.plan?.race_type}</Text>
                <Text style={ui.hint}>{m.plan?.race_date}</Text>
              </Gradient>
              {row('sliders', 'Training preferences')}
              {m.plan?.coaching ? (
                <View style={{ gap: 8 }}>
                  <View style={ui.spread}>
                    <Text style={ui.label}>AI coaching reviews</Text>
                    <Switch
                      accessibilityLabel="AI coaching reviews"
                      value={m.plan.coaching.enabled}
                      onValueChange={async (enabled) => {
                        const { error } = await supabase.rpc('set_plan_coaching', {
                          p_id: m.plan?.id,
                          p_enabled: enabled,
                        });
                        if (error) Alert.alert('Could not update coaching', 'Please try again.');
                        else await m.refresh();
                      }}
                    />
                  </View>
                  <Text style={ui.meta}>
                    {m.plan.coaching.strategy ||
                      'Your timed workouts stay available when AI reviews are off.'}
                  </Text>
                </View>
              ) : null}
              {row('calendar', 'Manage training on the web', () =>
                Linking.openURL('https://traingpt.co/schedule'),
              )}
              {row('refresh-ccw', 'Reset training plan', resetTrainingPlan, '', true)}
            </>
          ) : null}
          {screen === 'Strava' ? (
            <>
              <Text style={[ui.head, { color: '#df480a' }]}>Strava</Text>
              {active ? (
                <ActivityIndicator />
              ) : unavailable ? (
                <Button label="Check connection again" press={loadStrava} />
              ) : stravaReady ? (
                <>
                  <Text style={ui.title}>
                    {strava.activityCount} synced · {strava.totalHours}h in the latest {strava.recentCount}
                  </Text>
                  <Text style={ui.meta}>{formatLatestActivity(strava.latestActivityDate)}</Text>
                  <Button label="Sync now" press={syncStrava} />
                  {highlightsList.length ? (
                    <Button white label="Replay highlights" press={() => animate(true)} />
                  ) : (
                    <Text style={ui.meta}>No recent activities to show.</Text>
                  )}
                  {row('link-2', 'Disconnect Strava', disconnectStrava, '', true)}
                </>
              ) : (
                <Button label="Connect with Strava" color="#cc4104" press={connectStrava} />
              )}
            </>
          ) : null}
          {screen === 'Units of measurement' ? (
            <>
              <Text style={ui.meta}>Distance for runs, rides and volume. Swimming stays in meters.</Text>
              {['Miles', 'Kilometers'].map((v, i) =>
                row(km === Boolean(i) ? 'check-circle' : 'circle', v, () =>
                  update({ run_pace_unit: metricPace(meta) ? 'km' : 'mi', distance_unit: i ? 'km' : 'mi' }),
                ),
              )}
              <RunPace />
            </>
          ) : null}
          {screen === 'Notifications' ? (
            <>
              <View style={ui.spread}>
                <Text style={ui.label}>Workout reminders</Text>
                <Switch
                  disabled={saving || m.loading || !!m.error}
                  value={!!remind}
                  onValueChange={(v) => schedule(v ? '06:30' : '')}
                />
              </View>
              <Text style={ui.meta}>
                One local reminder per training day. The next 50 reminders refresh when you open the app.
              </Text>
              {remind
                ? ['05:00', '06:00', '06:30', '07:00', '08:00', '09:00', '12:00', '17:00'].map((t) =>
                    row(t === remind ? 'check-circle' : 'clock', t, () => schedule(t)),
                  )
                : null}
            </>
          ) : null}
          {screen === 'Training preferences' || screen === 'Training zones' ? (
            <>
              <Text style={ui.meta}>
                Saved as suggestions for your next plan. Your current schedule stays unchanged.
              </Text>
              {screen === 'Training zones'
                ? [
                    field('Bike FTP', 'Watts'),
                    field('Run threshold', 'BPM'),
                    field('Swim CSS', 'Min / 100 m'),
                  ]
                : [
                    field('Preferred days', 'Training days'),
                    field('Long ride', 'Preferred day'),
                    field('Long run', 'Preferred day'),
                    field('Race goal', 'Target time or finish goal'),
                  ]}
              <Button
                label="Save preferences"
                disabled={saving}
                press={() => update({ training_defaults: prefs })}
              />
            </>
          ) : null}
          {screen === 'Privacy & data' ? (
            <>
              {row('download', 'Export training summary', () =>
                Share.share({
                  message: [
                    'Date, Sport, Seconds, Meters',
                    ...m.log.map((e) => [e.date, e.sport, e.seconds, e.meters].join(', ')),
                  ].join('\n'),
                }),
              )}
              {row('refresh-ccw', 'Reset training plan', resetTrainingPlan, '', true)}
              {isOwner ? row('trash-2', 'Reset all app data', resetAllAppData, '', true) : null}
            </>
          ) : null}
          {screen === 'Help & support' ? (
            <>
              <Text style={ui.title}>Matching a workout</Text>
              <Text style={ui.meta}>
                Connect Strava and tap Sync now to import your activities. Open a completed workout in
                Schedule to compare your results with your plan.
              </Text>
              <Text style={ui.title}>Finding a route</Text>
              <Text style={ui.meta}>
                Outdoor rides and runs with recorded GPS data show a map. Indoor sessions and manual entries
                may have no route.
              </Text>
              {row('external-link', 'Open TrainGPT', () => Linking.openURL('https://traingpt.co'))}
            </>
          ) : null}
        </Panel>
      ) : null}
    </ScrollView>
  );
}
