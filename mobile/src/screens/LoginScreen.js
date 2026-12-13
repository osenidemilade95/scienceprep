import React, { useContext, useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useScreenTheme } from '../theme';
import { AppContext } from '../context';
import { Field, Logo, PrimaryButton } from '../components';
import { authApi } from '../api';

export default function LoginScreen({ navigation }) {
  const { colors, styles } = useScreenTheme(makeStyles);
  const { login } = useContext(AppContext);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const submit = async () => {
    setError('');
    if (!email.trim() || !password) { setError('Enter your email and password.'); return; }
    setLoading(true);
    try {
      const data = await authApi.login(email.trim().toLowerCase(), password);
      await login(data.token, data.user);
    } catch (e) {
      setError(e.isOffline ? 'You are offline. Log in needs internet the first time on this device.' : (e.message || 'Could not log in.'));
    } finally { setLoading(false); }
  };
  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: colors.bg }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled">
        <View style={{ alignItems: 'center', marginBottom: 22 }}><Logo size={84} />
          <Text style={styles.title}>Welcome back</Text>
          <Text style={styles.sub}>Log in to continue your SciencePrep.</Text>
        </View>
        {!!error && <View style={styles.error}><Text style={{ color: colors.danger, fontSize: 13, lineHeight: 18 }}>{error}</Text></View>}
        <Field label="Email address" value={email} onChangeText={setEmail} placeholder="you@example.com" keyboardType="email-address" autoCapitalize="none" />
        <Field label="Password" value={password} onChangeText={setPassword} placeholder="Your password" secureTextEntry />
        <PrimaryButton title="Log in" onPress={submit} loading={loading} />
        <TouchableOpacity onPress={() => navigation.navigate('Signup')} style={{ alignItems: 'center', marginTop: 20, padding: 10 }}>
          <Text style={{ color: colors.textBody }}>New to SciencePrep? <Text style={{ color: colors.primary, fontWeight: '800' }}>Create an account</Text></Text>
        </TouchableOpacity>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
const makeStyles = (colors) => StyleSheet.create({
  container: { flexGrow: 1, paddingHorizontal: 24, paddingTop: 72, paddingBottom: 32 },
  title: { color: colors.text, fontSize: 30, fontWeight: '800', marginTop: 16 },
  sub: { color: colors.muted, fontSize: 14, marginTop: 6 },
  error: { backgroundColor: colors.dangerSoft, borderLeftWidth: 3, borderLeftColor: colors.danger, borderRadius: 8, padding: 12, marginBottom: 16 },
});
