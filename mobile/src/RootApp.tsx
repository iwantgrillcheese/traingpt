import { DefaultTheme, NavigationContainer } from '@react-navigation/native';
import { StatusBar } from 'expo-status-bar';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { AuthProvider, useAuth } from './auth/AuthProvider';
import { AuthedExperience } from './components/AuthedExperience';
import { LoginScreen, RecoveryScreen } from './screens/LoginScreen';
import { colors } from './design/theme';

const theme = {
  ...DefaultTheme,
  colors: {
    ...DefaultTheme.colors,
    background: colors.background,
    card: colors.surface,
    text: colors.ink,
    border: colors.border,
    primary: colors.ink,
  },
};

function LoadingScreen() {
  return (
    <View style={styles.loading}>
      <Text style={{ fontSize: 23, fontWeight: '700', letterSpacing: -1.1, marginBottom: 18 }}>TrainGPT</Text>
      <ActivityIndicator />
    </View>
  );
}

function AppContent() {
  const { user, loading, recovering } = useAuth();

  if (loading) return <LoadingScreen />;

  if (user && recovering) return <RecoveryScreen />;
  return user ? <AuthedExperience key={user.id} /> : <LoginScreen />;
}

export default function RootApp() {
  return (
    <SafeAreaProvider>
      <AuthProvider>
        <NavigationContainer theme={theme}>
          <StatusBar style="dark" />
          <AppContent />
        </NavigationContainer>
      </AuthProvider>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  loading: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.background,
  },
});
