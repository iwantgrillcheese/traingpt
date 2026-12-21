import { useState } from 'react';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { StyleSheet } from 'react-native';
import Feather from '@expo/vector-icons/Feather';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { TodayScreen } from '../screens/TodayScreen';
import { ScheduleScreen } from '../screens/ScheduleScreen';
import { ProgressScreen } from '../screens/ProgressScreen';
import { GearScreen } from '../screens/GearScreen';
import { OnboardingGate } from './OnboardingGate';
import { PostPlanTour } from './PostPlanTour';
import { colors } from '../design/theme';

type RootTabs = {
  Today: undefined;
  Schedule: {date:string,stamp:number}|undefined;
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
      <Tab.Screen name="Today" component={TodayScreen} options={{ tabBarIcon: ({ color }) => <Feather name="home" size={21} color={color} /> }} />
      <Tab.Screen name="Schedule" component={ScheduleScreen} options={{ tabBarIcon: ({ color }) => <Feather name="calendar" size={21} color={color} /> }} />
      <Tab.Screen name="Fitness" component={ProgressScreen} options={{ title: 'Readiness', tabBarIcon: ({ color }) => <Feather name="activity" size={21} color={color} /> }} />
      <Tab.Screen name="Settings" component={GearScreen} options={{ tabBarIcon: ({ color }) => <Feather name="settings" size={21} color={color} /> }} />
    </Tab.Navigator>
  );
}

export function AuthedExperience() {
  const [initialTab, setInitialTab] = useState<keyof RootTabs>('Today');
  const [showPostPlanTour, setShowPostPlanTour] = useState(false);

  const handlePlanCreated = () => {
    setInitialTab('Schedule');
    setShowPostPlanTour(true);
  };

  const openToday = () => {
    setInitialTab('Today');
    setShowPostPlanTour(false);
  };

  const openSchedule = () => {
    setInitialTab('Schedule');
    setShowPostPlanTour(false);
  };

  return (
    <OnboardingGate onPlanCreated={handlePlanCreated}>
      <CoreTabs initialRouteName={initialTab} />
      <PostPlanTour visible={showPostPlanTour} onOpenToday={openToday} onOpenSchedule={openSchedule} />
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
  tabLabel: { fontSize: 11, fontWeight: '700', marginTop: 1 },
});
