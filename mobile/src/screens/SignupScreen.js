import React, { useContext, useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useScreenTheme } from '../theme';
import { AppContext } from '../context';
import { Field, Logo, PrimaryButton } from '../components';
import { authApi } from '../api';

export default function SignupScreen({ navigation }) {
  const { colors, styles } = useScreenTheme(makeStyles);
  const { login } = useContext(AppContext);
  const [name, setName] = useState(''); const [email, setEmail] = useState('');
  const [password, setPassword] = useState(''); const [confirm, setConfirm] = useState('');
  const [error, setError] = useState(''); const [loading, setLoading] = useState(false);
  const submit = async () => {
    setError('');
    if (!name.trim()) { setError('Enter your name.'); return; }
    if (!/^\S+@\S+\.\S+$/.test(email.trim())) { setError('Enter a valid email address.'); return; }
    if (password.length < 6) { setError('Password must be at least 6 characters.'); return; }
    if (password !== confirm) { setError('Passwords do not match.'); return; }
    setLoading(true);
    try {
      const data = await authApi.signup(name.trim(), email.trim().toLowerCase(), password);
      await login(data.token, data.user);
    } catch (e) { setError(e.isOffline ? 'You are offline — signup needs internet.' : (e.message || 'Could not create your account.')); }
    finally { setLoading(false); }
  };
  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: colors.bg }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled">
        <View style={{ alignItems: 'center', marginBottom: 22 }}><Logo size={76} />
          <Text style={styles.title}>Create account</Text>
          <Text style={styles.sub}>Then pick your university, course and subjects.</Text>
        </View>
        {!!error && <View style={styles.error}><Text style={{ color: colors.danger, fontSize: 13, lineHeight: 18 }}>{error}</Text></View>}
        <Field label="Full name" value={name} onChangeText={setName} placeholder="e.g. Adaeze Okafor" />
        <Field label="Email address" value={email} onChangeText={setEmail} placeholder="you@example.com" keyboardType="email-address" autoCapitalize="none" />
        <Field label="Password" value={password} onChangeText={setPassword} placeholder="At least 6 characters" secureTextEntry />
        <Field label="Confirm password" value={confirm} onChangeText={setConfirm} placeholder="Repeat password" secureTextEntry />
        <PrimaryButton title="Create account" onPress={submit} loading={loading} />
        <TouchableOpacity onPress={() => navigation.navigate('Login')} style={{ alignItems: 'center', marginTop: 20, padding: 10 }}>
          <Text style={{ color: colors.textBody }}>Already have an account? <Text style={{ color: colors.primary, fontWeight: '800' }}>Log in</Text></Text>
        </TouchableOpacity>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
const makeStyles = (colors) => StyleSheet.create({
  container: { flexGrow: 1, paddingHorizontal: 24, paddingTop: 56, paddingBottom: 32 },
  title: { color: colors.text, fontSize: 30, fontWeight: '800', marginTop: 14 },
  sub: { color: colors.muted, fontSize: 14, marginTop: 6, textAlign: 'center' },
  error: { backgroundColor: colors.dangerSoft, borderLeftWidth: 3, borderLeftColor: colors.danger, borderRadius: 8, padding: 12, marginBottom: 16 },
});
