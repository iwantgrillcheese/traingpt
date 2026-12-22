import React from 'react';
import { View, Text, ScrollView, RefreshControl } from 'react-native';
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
            paddingHorizontal: 21,
            minHeight: 54,
            borderBottomColor: C.line,
            borderBottomWidth: 0,
          },
        ]}
      >
        <Text style={{ fontWeight: '700', fontSize: 21, letterSpacing: -1.25, color: C.ink }}>TrainGPT</Text>
        {action ?? (
          <Text numberOfLines={1} style={[ui.meta, { flexShrink: 1 }]}>
            {m.plan?.race_type?.replace(/_/g, ' ')}
          </Text>
        )}
      </View>
      {m.loading ? (
        <View style={{ padding: 22, gap: 22 }}>
          {[45, 200, 85, 85].map((h, i) => (
            <View key={i} style={{ height: h, backgroundColor: '#eef0f1', borderRadius: 18 }} />
          ))}
        </View>
      ) : (
        <ScrollView
          style={{ flex: 1 }}
          contentContainerStyle={{ padding: 21, paddingTop: 12, paddingBottom: 42, gap: 18 }}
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
