import { useEffect, useState, useRef } from 'react';
import {
  Animated,
  View,
  Text,
  Pressable,
  ScrollView,
  ActivityIndicator,
  AccessibilityInfo,
} from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ui } from './TrainingUI';
import { Art, Button } from './Coast';
import { runPaces } from '../utils/pace';
import { useMetricPace } from '../components/RunPace';
type Highlight = { label: string; value: string; detail: string };
function Bar({ i, n }: { i: number; n: number }) {
  const v = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const a = Animated.timing(v, {
      toValue: 1,
      duration: 550,
      delay: Math.round((3500 * i) / n),
      useNativeDriver: false,
    });
    a.start();
    return () => a.stop();
  }, [v, i, n]);
  return (
    <Animated.View
      style={{
        flex: 1,
        height: v.interpolate({
          inputRange: [0, 1],
          outputRange: [0, (i / n > 0.86 ? 47 : 55 + (62 * i) / n) * (i % 4 === 3 ? 0.7 : 1)],
        }),
        backgroundColor: '#bfd8e9',
        borderRadius: 4,
      }}
    />
  );
}
export function PlanGenerationExperience({
  currentStep,
  steps,
  complete,
  race,
  weeks,
}: {
  currentStep: number;
  steps: string[];
  complete: boolean;
  race: string;
  weeks: number;
}) {
  const safe = useSafeAreaInsets(),
    n = Math.min(28, weeks || 1);
  return (
    <View style={{ flex: 1, backgroundColor: '#122436' }}>
      <StatusBar style="light" />
      <Art motion />
      <ScrollView
        contentContainerStyle={{
          padding: 26,
          paddingTop: safe.top + 20,
          paddingBottom: safe.bottom + 25,
          flexGrow: 1,
          justifyContent: 'space-between',
          gap: 35,
        }}
      >
        <Text style={[ui.title, ui.white]}>TrainGPT</Text>
        <View style={{ gap: 15 }}>
          <Text style={[ui.head, ui.white]}>
            {complete ? 'Your plan is ready.' : 'Building your\ntraining plan.'}
          </Text>
          <Text style={ui.hint}>
            {weeks} weeks · {race}
          </Text>
          <View style={{ height: 130, flexDirection: 'row', alignItems: 'flex-end', gap: 4 }}>
            {Array.from({ length: n }, (_, i) => (
              <Bar key={i} i={i} n={n} />
            ))}
          </View>
          <View style={ui.spread}>
            {['Base', 'Build', 'Peak', 'Taper'].map((k) => (
              <Text key={k} style={ui.hint}>
                {k}
              </Text>
            ))}
          </View>
        </View>
        <View style={{ gap: 18 }}>
          {steps.map((k, i) => (
            <View key={k} style={ui.row}>
              {i === currentStep && !complete ? (
                <ActivityIndicator color="white" />
              ) : (
                <Text style={ui.hint}>{complete || i < currentStep ? '✓' : '○'}</Text>
              )}
              <Text style={[ui.label, ui.white, { opacity: complete || i <= currentStep ? 1 : 0.55 }]}>
                {k}
              </Text>
            </View>
          ))}
        </View>
      </ScrollView>
    </View>
  );
}
function Count({ value }: { value: string }) {
  const [f, set] = useState(0);
  useEffect(() => {
    let t = Date.now();
    const id = setInterval(() => {
      let n = Math.min(1, (Date.now() - t) / 1000);
      set(1 - (1 - n) ** 3);
      if (n >= 1) clearInterval(id);
    }, 40);
    return () => clearInterval(id);
  }, []);
  return (
    <Text
      adjustsFontSizeToFit
      numberOfLines={1}
      style={[ui.head, ui.white, { fontSize: 62, letterSpacing: -2 }]}
    >
      {f === 1 || value.includes(':')
        ? value
        : value.replace(/^\d+(?:\.\d+)?/, (s) => (Number(s) * f).toFixed(s.split('.')[1]?.length || 0))}
    </Text>
  );
}
export function Highlights({
  items,
  finish,
  count,
}: {
  count: number;
  items: Highlight[];
  finish: () => void;
}) {
  const [i, set] = useState(0),
    [paused, pause] = useState(false),
    safe = useSafeAreaInsets();
  const item = items[i];
  const km = useMetricPace();
  useEffect(() => {
    AccessibilityInfo.isReduceMotionEnabled().then((r) => {
      if (r) pause(true);
    });
  }, []);
  useEffect(() => {
    if (paused || !item) return;
    const id = setTimeout(() => set(i + 1), 4700);
    return () => clearTimeout(id);
  }, [i, paused, item]);
  const sport = /swim|pool/i.test(item?.label || '')
    ? 'Swim'
    : /run|mile|10k|5k/i.test(item?.label || '')
      ? 'Run'
      : /bike|ride|power/i.test(item?.label || '')
        ? 'Bike'
        : 'Rest';
  return (
    <View style={{ flex: 1, backgroundColor: '#101f2f' }}>
      <StatusBar style="light" />
      <Art motion sport={sport} />
      <ScrollView
        contentContainerStyle={{
          padding: 25,
          paddingTop: safe.top + 25,
          paddingBottom: safe.bottom + 22,
          flexGrow: 1,
          gap: 36,
          justifyContent: 'space-between',
        }}
      >
        <View style={{ gap: 28 }}>
          <View style={ui.spread}>
            <Text style={[ui.title, ui.white]}>TrainGPT</Text>
            <Text style={[ui.label, ui.white]}>Strava</Text>
          </View>
          <View style={ui.row}>
            {items.map((_, j) => (
              <View key={j} style={{ flex: 1, height: 3, backgroundColor: j <= i ? 'white' : '#ffffff44' }} />
            ))}
          </View>
        </View>
        {item ? (
          <View style={{ gap: 15 }}>
            <Text style={ui.hint}>
              Latest {count} synced {count === 1 ? 'activity' : 'activities'}
            </Text>
            <Text style={[ui.title, ui.white]}>{item.label}</Text>
            <Count key={i} value={runPaces(String(item.value), km)} />
            <Text style={[ui.hint, { fontSize: 16, lineHeight: 24 }]}>{runPaces(item.detail || '', km)}</Text>
          </View>
        ) : (
          <View style={{ gap: 17 }}>
            <Text style={[ui.head, ui.white]}>Recent highlights</Text>
            {items.map((x, j) => (
              <View key={j} style={[ui.line, ui.spread]}>
                <Text style={[ui.hint, { flex: 1 }]}>{x.label}</Text>
                <Text style={[ui.title, ui.white, { flexShrink: 1 }]}>{runPaces(String(x.value), km)}</Text>
              </View>
            ))}
          </View>
        )}
        <View style={{ gap: 23 }}>
          {item ? (
            <Pressable onPress={() => pause(!paused)}>
              <Text style={[ui.hint, { textAlign: 'right' }]}>{paused ? 'Resume' : 'Pause'}</Text>
            </Pressable>
          ) : null}
          <Button
            white
            label={item ? 'Next highlight  →' : 'Continue  →'}
            press={() => (item ? set(i + 1) : finish())}
          />
          <Pressable onPress={() => (item ? finish() : set(0))}>
            <Text style={[ui.hint, { textAlign: 'center' }]}>
              {item ? 'Skip highlights' : 'Replay highlights'}
            </Text>
          </Pressable>
        </View>
      </ScrollView>
    </View>
  );
}
