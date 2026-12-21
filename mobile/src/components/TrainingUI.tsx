import React from 'react';
import {
  View,
  Text,
  Pressable,
  StyleSheet,
  ScrollView,
  RefreshControl,
  ActivityIndicator,
  Modal,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Feather from '@expo/vector-icons/Feather';
import { LinearGradient } from 'expo-linear-gradient';
export const C = {
  ink: '#101114',
  paper: '#fbfbfa',
  gray: '#666773',
  line: '#e7e5df',
  accent: '#5947d0',
  violet: '#7163ef',
  soft: '#f1efff',
  orange: '#b74613',
};
export const ui = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 9 },
  spread: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  head: { fontWeight: '800', letterSpacing: -1.6, fontSize: 34, color: C.ink },
  title: { fontWeight: '700', fontSize: 18, letterSpacing: -0.55, color: C.ink },
  label: { fontWeight: '700', fontSize: 15, letterSpacing: -0.25, color: C.ink },
  meta: { color: C.gray, fontSize: 13, lineHeight: 18 },
  tag: {
    fontSize: 11,
    fontWeight: '700',
    color: C.accent,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 14,
    overflow: 'hidden',
    backgroundColor: C.soft,
  },
  box: {
    backgroundColor: 'white',
    padding: 15,
    borderRadius: 19,
    borderColor: C.line,
    borderWidth: 1,
    gap: 10,
  },
  dark: { padding: 18, gap: 13, borderRadius: 22, overflow: 'hidden', backgroundColor: C.ink },
  line: { borderBottomColor: C.line, borderBottomWidth: StyleSheet.hairlineWidth, paddingVertical: 12 },
  sport: {
    backgroundColor: '#f5f4f0',
    color: C.gray,
    width: 45,
    overflow: 'hidden',
    borderRadius: 12,
    textTransform: 'uppercase',
    fontSize: 10,
    fontWeight: '700',
    paddingVertical: 15,
    textAlign: 'center',
  },
  hint: { color: '#cfceda', fontSize: 13, lineHeight: 19 },
  white: { color: 'white' },
  num: { fontSize: 19, fontWeight: '700', letterSpacing: -0.7, fontVariant: ['tabular-nums'], color: C.ink },
  screen: { flex: 1, backgroundColor: C.paper },
  button: {
    minHeight: 46,
    justifyContent: 'center',
    alignItems: 'center',
    borderRadius: 23,
    backgroundColor: C.ink,
  },
});
export function Gradient({ children }: { children: React.ReactNode }) {
  return (
    <LinearGradient
      colors={['#5b449c', '#242038', C.ink, C.ink]}
      locations={[0, 0.27, 0.56, 1]}
      start={{ x: 1, y: 0 }}
      end={{ x: 0.25, y: 0.85 }}
      style={ui.dark}
    >
      {children}
    </LinearGradient>
  );
}
export function Track({ ratio, color = C.violet }: { ratio: number; color?: string }) {
  return (
    <View style={{ backgroundColor: '#9996af33', borderRadius: 8, overflow: 'hidden', height: 6 }}>
      <View
        style={{
          height: 6,
          borderRadius: 8,
          width: `${Math.max(0, Math.min(1, ratio || 0)) * 100}%`,
          backgroundColor: color,
        }}
      />
    </View>
  );
}
export function Panel({
  title,
  close,
  children,
}: {
  title: string;
  close: () => void;
  children: React.ReactNode;
}) {
  const safe = useSafeAreaInsets();
  return (
    <Modal visible animationType="slide" presentationStyle="pageSheet" onRequestClose={close}>
      <View style={[ui.spread, { padding: 18, backgroundColor: 'white' }]}>
        <Text style={[ui.title, { flex: 1 }]}>{title}</Text>
        <Pressable accessibilityLabel="Close" hitSlop={12} onPress={close}>
          <Feather name="x" size={24} />
        </Pressable>
      </View>
      <ScrollView
        style={{ backgroundColor: 'white' }}
        contentContainerStyle={{ padding: 18, gap: 14, paddingBottom: safe.bottom + 36 }}
      >
        {children}
      </ScrollView>
    </Modal>
  );
}
