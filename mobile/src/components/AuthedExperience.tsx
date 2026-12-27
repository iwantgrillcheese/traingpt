import { useState } from 'react';
import { dateKey } from '../utils/history';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { StyleSheet } from 'react-native';
import Feather from '@expo/vector-icons/Feather';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { TodayScreen } from '../screens/TodayScreen';
import { ScheduleScreen } from '../screens/ScheduleScreen';
import { ProgressScreen } from '../screens/ProgressScreen';
import { GearScreen } from '../screens/GearScreen';
import { OnboardingGate } from './OnboardingGate';

import { colors } from '../design/theme';

type RootTabs = {
  Today: undefined;
  Schedule: { date: string; stamp: number; tour?: boolean } | undefined;
  Fitness: undefined;
  Settings: undefined;
};

const Tab = createBottomTabNavigator<RootTabs>();

function CoreTabs({ initialRouteName }: { initialRouteName: keyof RootTabs }) {
  const { bottom } = useSafeAreaInsets();
  const inset = Math.max(bottom, 10);
  return (
    <Tab.Navigator
      key={initialRouteName}
      initialRouteName={initialRouteName}
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: colors.ink,
        tabBarInactiveTintColor: colors.faint,
        tabBarStyle: [styles.tabBar, { height: 60 + inset, paddingBottom: inset }],
        tabBarItemStyle: styles.tabItem,
        tabBarLabelStyle: styles.tabLabel,
      }}
    >
      <Tab.Screen
        name="Today"
        component={TodayScreen}
        options={{ tabBarIcon: ({ color }) => <Feather name="home" size={21} color={color} /> }}
      />
      <Tab.Screen
        name="Schedule"
        component={ScheduleScreen}
        initialParams={
          initialRouteName === 'Schedule' ? { tour: true, date: dateKey(new Date()), stamp: 0 } : undefined
        }
        options={{ tabBarIcon: ({ color }) => <Feather name="calendar" size={21} color={color} /> }}
      />
      <Tab.Screen
        name="Fitness"
        component={ProgressScreen}
        options={{
          title: 'Readiness',
          tabBarIcon: ({ color }) => <Feather name="activity" size={21} color={color} />,
        }}
      />
      <Tab.Screen
        name="Settings"
        component={GearScreen}
        options={{ tabBarIcon: ({ color }) => <Feather name="settings" size={21} color={color} /> }}
      />
    </Tab.Navigator>
  );
}

export function AuthedExperience() {
  const [created, mark] = useState(false);
  return (
    <OnboardingGate onPlanCreated={() => mark(true)}>
      <CoreTabs initialRouteName={created ? 'Schedule' : 'Today'} />
    </OnboardingGate>
  );
}
const styles = StyleSheet.create({
  tabBar: {
    borderTopWidth: 1,
    borderTopColor: colors.border,
    backgroundColor: colors.surface,
    paddingTop: 6,
    shadowColor: colors.ink,
    shadowOpacity: 0.04,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: -6 },
    elevation: 4,
  },
  tabItem: { paddingVertical: 2 },
  tabLabel: { fontSize: 11, fontWeight: '500', marginTop: 1 },
});
