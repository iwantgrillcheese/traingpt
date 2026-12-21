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
import type { Training } from '../lib/useTraining';
import { SessionDetailSheet } from './SessionDetailSheet';

import { ui, C } from './TrainingUI';
export function Page({
  model: m,
  action,
  children,
}: {
  model: Training;
  action?: React.ReactNode;
  children: React.ReactNode;
}) {
  const safe = useSafeAreaInsets();
  return (
    <View style={[ui.screen, { paddingTop: safe.top }]}>
      <View
        style={[
          ui.spread,
          {
            paddingHorizontal: 18,
            minHeight: 54,
            borderBottomColor: C.line,
            borderBottomWidth: StyleSheet.hairlineWidth,
          },
        ]}
      >
        <Text style={{ fontWeight: '900', fontSize: 21, letterSpacing: -1.25, color: C.ink }}>TrainGPT</Text>
        {action ?? (
          <Text numberOfLines={1} style={[ui.meta, { flexShrink: 1 }]}>
            {m.plan?.race_type?.replace(/_/g, ' ')}
          </Text>
        )}
      </View>
      {m.loading ? (
        <ActivityIndicator style={{ flex: 1 }} />
      ) : (
        <ScrollView
          style={{ flex: 1 }}
          contentContainerStyle={{ padding: 18, paddingBottom: 42, gap: 14 }}
          refreshControl={<RefreshControl refreshing={m.refreshing} onRefresh={m.refresh} />}
        >
          {m.error ? <Text style={ui.meta}>{m.error}</Text> : null}
          {m.paused ? <Text style={ui.meta}>Training paused. Resume from your web calendar.</Text> : null}
          {children}
        </ScrollView>
      )}
      <SessionDetailSheet {...m.sheet} />
    </View>
  );
}
