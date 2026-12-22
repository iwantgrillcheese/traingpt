import { useState } from 'react';
import {
  Alert,
  View,
  Text,
  Pressable,
  ScrollView,
  TextInput,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import Feather from '@expo/vector-icons/Feather';
import { useAuth } from '../auth/AuthProvider';
import { supabase } from '../lib/supabase';
import { getApiBaseUrl } from '../lib/api';
import { ui, C } from '../components/TrainingUI';
import { Art, Button } from '../components/Coast';
export function LoginScreen() {
  const safe = useSafeAreaInsets(),
    auth = useAuth();
  const [mode, set] = useState('landing'),
    [name, n] = useState(''),
    [email, e] = useState(''),
    [password, p] = useState(''),
    [see, toggle] = useState(false),
    [busy, wait] = useState(false),
    [error, msg] = useState('');
  const signup = mode === 'signup',
    reset = mode === 'reset';
  const go = (s: string) => {
    set(s);
    msg('');
    p('');
    toggle(false);
  };
  async function submit(google = false) {
    if (busy) return;
    wait(true);
    msg('');
    try {
      if (google) {
        const r = await auth.signInWithGoogle();
        if (r.error) msg(r.error);
        return;
      }
      const mail = email.trim(),
        redirect = getApiBaseUrl() + '/auth/mobile-callback';
      if (reset) {
        const r = await supabase.auth.resetPasswordForEmail(mail, { redirectTo: redirect });
        if (r.error) throw r.error;
        go('login');
        Alert.alert('Check your inbox', 'Follow the link in your email to reset your password.');
        return;
      }
      if (signup) {
        const { data, error } = await supabase.auth.signUp({
          email: mail,
          password,
          options: { data: { full_name: name.trim() }, emailRedirectTo: redirect },
        });
        if (error) throw error;
        if (!data.session) {
          go('login');
          Alert.alert('Check your inbox', 'Confirm your email, then sign in to build your plan.');
        }
      } else {
        const r = await auth.signInWithEmail(mail, password);
        if (r.error) msg(r.error);
      }
    } catch (err) {
      msg(err instanceof Error ? err.message : 'Unable to connect. Try again.');
    } finally {
      wait(false);
    }
  }
  if (mode === 'landing')
    return (
      <View style={{ flex: 1, backgroundColor: '#101c29' }}>
        <StatusBar style="light" />
        <Art tall />
        <ScrollView
          contentContainerStyle={{
            paddingHorizontal: 26,
            paddingTop: safe.top + 22,
            paddingBottom: safe.bottom + 27,
            flexGrow: 1,
            justifyContent: 'space-between',
            gap: 120,
          }}
        >
          <Text style={[ui.head, ui.white, { fontSize: 25, fontWeight: '700' }]}>TrainGPT</Text>
          <View style={{ gap: 13 }}>
            <Text
              style={[
                ui.head,
                ui.white,
                { fontWeight: '500', fontSize: 45, lineHeight: 48, letterSpacing: -2 },
              ]}
            >
              {'Train for\nyour race.'}
            </Text>
            <Text style={[ui.hint, { fontSize: 16, lineHeight: 25, maxWidth: 300, marginBottom: 20 }]}>
              A personal training plan built around your goals, your fitness and your life.
            </Text>
            <Button white press={() => go('signup')} label="Create an account  →" />
            <Pressable
              style={[
                ui.button,
                {
                  borderWidth: 1,
                  borderColor: '#ffffff55',
                  backgroundColor: '#ffffff0c',
                  minHeight: 52,
                  borderRadius: 28,
                },
              ]}
              onPress={() => go('login')}
            >
              <Text style={[ui.label, ui.white]}>Sign in</Text>
            </Pressable>
          </View>
        </ScrollView>
      </View>
    );
  return (
    <KeyboardAvoidingView style={ui.screen} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{
          padding: 24,
          paddingTop: safe.top + 15,
          paddingBottom: safe.bottom + 30,
          gap: 14,
        }}
      >
        <View style={ui.spread}>
          <Pressable accessibilityLabel="Back" hitSlop={10} onPress={() => go(reset ? 'login' : 'landing')}>
            <Feather name="chevron-left" size={23} />
          </Pressable>
          <Text style={ui.title}>TrainGPT</Text>
          <View style={{ width: 22 }} />
        </View>
        <View style={[ui.dark, { height: 138, justifyContent: 'flex-end' }]}>
          <Art />
          <Text style={ui.hint}>Swim · Bike · Run</Text>
        </View>
        <Text style={ui.head}>
          {reset ? 'Reset password' : signup ? 'Let’s get started.' : 'Welcome back.'}
        </Text>
        <Text style={[ui.meta, { fontSize: 15, lineHeight: 22 }]}>
          {reset
            ? 'Enter your email to receive a reset link.'
            : signup
              ? 'Create your account to build your first plan.'
              : 'Sign in to continue your training.'}
        </Text>
        {!reset ? (
          <>
            <Pressable
              style={[ui.box, ui.row, { justifyContent: 'center' }]}
              disabled={busy}
              onPress={() => submit(true)}
            >
              <Text style={ui.label}>Continue with Google</Text>
            </Pressable>
            <Text style={[ui.meta, { textAlign: 'center' }]}>or use email</Text>
          </>
        ) : null}
        {signup ? (
          <TextInput
            style={ui.box}
            placeholder="First name"
            autoComplete="given-name"
            value={name}
            onChangeText={n}
          />
        ) : null}
        <TextInput
          style={ui.box}
          placeholder="Email address"
          value={email}
          onChangeText={e}
          autoCapitalize="none"
          autoCorrect={false}
          keyboardType="email-address"
          autoComplete="email"
        />
        {!reset ? (
          <View style={[ui.box, ui.row]}>
            <TextInput
              style={{ flex: 1 }}
              secureTextEntry={!see}
              autoCapitalize="none"
              autoCorrect={false}
              textContentType={signup ? 'newPassword' : 'password'}
              placeholder="Password"
              value={password}
              onChangeText={p}
            />
            <Pressable accessibilityLabel="Show or hide password" hitSlop={10} onPress={() => toggle(!see)}>
              <Feather name={see ? 'eye-off' : 'eye'} size={18} color={C.gray} />
            </Pressable>
          </View>
        ) : null}
        {mode === 'login' ? (
          <Pressable onPress={() => go('reset')}>
            <Text style={[ui.meta, { textAlign: 'right' }]}>Forgot password?</Text>
          </Pressable>
        ) : null}
        {error ? <Text style={{ color: '#a33a38' }}>{error}</Text> : null}
        <Button
          label={busy ? 'Please wait…' : reset ? 'Send reset link' : signup ? 'Create account' : 'Sign in'}
          disabled={busy || !email.trim() || (!reset && !password) || (signup && !name.trim())}
          press={() => submit()}
        />
        <Pressable style={{ padding: 10 }} onPress={() => go(signup || reset ? 'login' : 'signup')}>
          <Text style={[ui.label, { textAlign: 'center' }]}>
            {reset
              ? 'Back to sign in'
              : signup
                ? 'Already have an account? Sign in'
                : 'New to TrainGPT? Sign up'}
          </Text>
        </Pressable>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

export function RecoveryScreen() {
  const auth = useAuth(),
    safe = useSafeAreaInsets();
  const [password, setPassword] = useState(''),
    [busy, wait] = useState(false),
    [error, msg] = useState('');
  async function save() {
    if (busy) return;
    wait(true);
    try {
      const result = await supabase.auth.updateUser({ password });
      if (result.error) msg(result.error.message);
      else auth.finishRecovery();
    } catch {
      msg('Could not update your password. Try again.');
    } finally {
      wait(false);
    }
  }
  return (
    <ScrollView
      style={ui.screen}
      keyboardShouldPersistTaps="handled"
      automaticallyAdjustKeyboardInsets
      contentContainerStyle={{ padding: 24, paddingTop: safe.top + 36, gap: 20 }}
    >
      <Text style={ui.head}>Choose a new password</Text>
      <Text style={ui.meta}>{auth.user?.email}</Text>
      <TextInput
        style={ui.box}
        placeholder="New password"
        textContentType="newPassword"
        autoCapitalize="none"
        secureTextEntry
        value={password}
        onChangeText={setPassword}
      />
      {error ? <Text style={{ color: C.orange }}>{error}</Text> : null}
      <Button label={busy ? 'Saving…' : 'Update password'} press={save} />
      <Pressable onPress={auth.signOut} disabled={busy}>
        <Text style={{ ...ui.label, textAlign: 'center' }}>Cancel and sign out</Text>
      </Pressable>
    </ScrollView>
  );
}
