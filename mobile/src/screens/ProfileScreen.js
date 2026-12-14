import React, { useCallback, useContext, useEffect, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { ActivityIndicator, Alert, Linking, ScrollView, StyleSheet, Switch, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { useScreenTheme, THEME_PACKS } from '../theme';
import { AppContext } from '../context';
import { Card, Chip, Field, GhostButton, PrimaryButton, ProgressBar, ScreenHeader } from '../components';
import MarkdownText from '../components/MarkdownText';
import { authApi, getBaseUrl, getToken, meApi, setBaseUrl, DEFAULT_BASE_URL, DEV_BASE_URL } from '../api';
import { cancelDailyReminder, isDailyReminderOn, registerPushToken, scheduleDailyReminder } from '../notifications';
import { checkForPackUpdate, deletePack, downloadAllBundle, downloadLabsPack, downloadQuestionsPack, downloadVideosPack, fetchOfflineCatalog, listPacks, packSizes } from '../offline';
import { getStudentMode, setStudentMode, listAccounts, upsertAccount, forgetAccount, switchStoredAccount } from '../storage';
import { checkForUpdate, currentVersion, downloadAndInstallApk, downloadAndApplyOta } from '../update';
import { formatBytes, initials, profileOf } from '../utils';

const GOALS = ['UTME', 'JUPEB', 'Post-UTME', 'Both UTME + JUPEB'];
const KINDS = ['bug', 'feature', 'question', 'other'];

function reloadAppNow() {
  try { const ds = require('react-native/Libraries/Core/Devtools/DevSettings'); if (ds && ds.reload) { ds.reload(); return true; } } catch (_) {}
  return false;
}

export default function ProfileScreen({ navigation }) {
  const { colors, styles, packId, setPack } = useScreenTheme(makeStyles);
  const { user, logout, refreshUser, online } = useContext(AppContext);
  const profile = profileOf(user);
  const [serverUrl, setServerUrl] = useState('');
  const [offlineCatalog, setOfflineCatalog] = useState(null);
  const [sizes, setSizes] = useState(null);
  const [packs, setPacks] = useState([]);
  const [busy, setBusy] = useState('');
  const [progressPct, setProgressPct] = useState(0);
  const [progressLabel, setProgressLabel] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [studentMode, setStudentModeState] = useState(false);
  const [reminderOn, setReminderOn] = useState(false);
  const [notifications, setNotifications] = useState([]);
  const [suggestKind, setSuggestKind] = useState('feature');
  const [suggestMsg, setSuggestMsg] = useState('');
  const [upgradeReason, setUpgradeReason] = useState('');
  const [examYear, setExamYear] = useState(profile.examYear || 2027);
  const [goal, setGoal] = useState(profile.goal || 'UTME');
  const [dailyTarget, setDailyTarget] = useState(profile.dailyTarget || 10);
  const [updateMsg, setUpdateMsg] = useState('');
  const [updateInfo, setUpdateInfo] = useState(null);
  const [checkingUpdates, setCheckingUpdates] = useState(false);
  const [appUpdateBusy, setAppUpdateBusy] = useState(false);
  const [appUpdatePct, setAppUpdatePct] = useState(0);
  const [savedAccounts, setSavedAccounts] = useState([]);
  const [showAddAccount, setShowAddAccount] = useState(false);
  const [addEmail, setAddEmail] = useState('');
  const [addPassword, setAddPassword] = useState('');
  const [addBusy, setAddBusy] = useState(false);

  const loadPacks = useCallback(async () => {
    try {
      const cat = await fetchOfflineCatalog(false);
      if (cat) { setOfflineCatalog(cat); setSizes(packSizes(cat)); }
    } catch (_) {}
    setPacks(await listPacks());
  }, []);
  const loadNotifications = useCallback(async () => {
    try { const r = await meApi.notifications(); setNotifications(Array.isArray(r) ? r : (r.notifications || (r.data && r.data.notifications) || [])); } catch (_) {}
  }, []);

  useFocusEffect(useCallback(() => {
    loadPacks(); loadNotifications();
    getBaseUrl().then(setServerUrl);
    getStudentMode().then(setStudentModeState);
    (async () => { try { const tok = await getToken(); if (tok && user) await upsertAccount(user, tok); setSavedAccounts(await listAccounts()); } catch (_) {} })();
    isDailyReminderOn().then(setReminderOn);
  }, [loadPacks, loadNotifications]));

  useEffect(() => { setExamYear(profile.examYear || 2027); setGoal(profile.goal || 'UTME'); setDailyTarget(profile.dailyTarget || 10); }, [user]); // eslint-disable-line

  const reloadAfterAccountChange = (msg) => {
    if (!reloadAppNow()) Alert.alert('Account switched', msg || 'Close and reopen SciencePrep to finish switching accounts.');
  };
  const doSwitchAccount = async (entry) => {
    try {
      await switchStoredAccount(entry.user, entry.token);
      setSavedAccounts(await listAccounts());
      reloadAfterAccountChange('Switched to ' + (entry.name || entry.email) + '.');
    } catch (_) { setError('Could not switch account on this device.'); }
  };
  const doForgetAccount = async (email) => {
    await forgetAccount(email);
    setSavedAccounts(await listAccounts());
  };
  const doAddAccount = async () => {
    const email = addEmail.trim().toLowerCase();
    const pw = addPassword;
    if (!email || !pw) { setError('Enter the email and password for the other account.'); return; }
    setAddBusy(true); setError('');
    try {
      const res = await authApi.login(email, pw);
      const token = res && res.token;
      const usr = (res && (res.user || (res.data && res.data.user))) || { email, name: email.split('@')[0] };
      if (!token) throw new Error('Login did not return a session.');
      await upsertAccount(usr, token);
      await switchStoredAccount(usr, token);
      setAddPassword(''); setShowAddAccount(false);
      reloadAfterAccountChange('Signed in as ' + (usr.name || usr.email) + '.');
    } catch (e) { setError(e.message || 'Could not log in with that account.'); }
    setAddBusy(false);
  };

  const checkUpdates = async () => {
    setCheckingUpdates(true);
    setUpdateMsg('Checking…');
    setUpdateInfo(null);
    try {
      const info = await checkForUpdate({ force: true });
      if (info) {
        setUpdateInfo(info);
        setUpdateMsg(info.kind === 'ota' ? 'Quick code update ready — a few MB, no reinstall needed.' : `Version ${info.latestVersion} is available.`);
      } else {
        setUpdateMsg(`You are up to date (v${currentVersion()}).`);
      }
    } catch (_) {
      setUpdateMsg('Could not check right now — check your connection and try again.');
    }
    setCheckingUpdates(false);
  };

  const runAppUpdate = async () => {
    if (!updateInfo || appUpdateBusy) return;
    setAppUpdateBusy(true); setAppUpdatePct(0); setError('');
    try {
      if (updateInfo.kind === 'ota') {
        await downloadAndApplyOta(updateInfo, (pct) => setAppUpdatePct(pct));
        setUpdateMsg('Quick update downloaded — restarting to apply…');
      } else {
        await downloadAndInstallApk(updateInfo, (pct) => setAppUpdatePct(pct));
        setUpdateMsg('Download complete. If the installer did not open, allow "Install unknown apps" for SciencePrep in Android Settings, then tap Download & install again.');
      }
    } catch (e) {
      setUpdateMsg(`Update failed: ${e.message || 'please retry'}.`);
    }
    setAppUpdateBusy(false);
  };

  const packFor = (kind, subjectId) => packs.find((p) => p.kind === kind && (!subjectId || p.subjectId === subjectId));

  const runDownload = async (key, label, fn) => {
    setBusy(key); setError(''); setNotice(''); setProgressLabel(label); setProgressPct(0);
    try {
      await fn((p) => {
        if (p && p.stage) setProgressLabel(p.stage);
        else if (p && p.file) setProgressLabel(`${label}: ${p.file}`);
        if (p && typeof p.percent === 'number') setProgressPct(p.percent);
      });
      setNotice(`${label} downloaded.`);
      await loadPacks();
    } catch (e) {
      setError(e.isOffline ? `${label} failed — you are offline.` : `${label} failed: ${e.message || 'please retry'}`);
    } finally { setBusy(''); setProgressPct(0); setProgressLabel(''); }
  };

  const doDelete = async (kind, subjectId) => {
    await deletePack(kind, subjectId);
    await loadPacks();
    setNotice('Pack deleted — space freed.');
  };

  const saveServerUrl = async (url) => {
    const clean = String(url || '').trim().replace(/\/+$/, '');
    if (!/^https?:\/\//i.test(clean)) { setError('Server URL must start with http:// or https://'); return; }
    await setBaseUrl(clean);
    setServerUrl(clean);
    setOfflineCatalog(null); setSizes(null);
    await loadPacks();
    Alert.alert('Server URL saved', `${clean}\nPull to refresh or reopen a tab to reload catalog data from this server.`);
  };

  const saveProfileField = async (patch) => {
    try { await authApi.updateProfile(patch); await refreshUser(); setNotice('Profile saved.'); }
    catch (e) { setError(e.isOffline ? 'Offline — change kept on this device only for now.' : e.message); }
  };

  const toggleStudentMode = async (v) => { setStudentModeState(v); await setStudentMode(v); };

  const toggleReminder = async (v) => {
    setReminderOn(v);
    if (v) { const ok = await scheduleDailyReminder(); if (!ok) { setReminderOn(false); setError('Notifications permission was not granted, so the reminder could not be scheduled.'); } }
    else await cancelDailyReminder(false);
  };

  const markAllRead = async () => {
    try { await meApi.markNotificationsRead(); await loadNotifications(); } catch (_) {}
  };

  const sendSuggestion = async () => {
    if (!suggestMsg.trim()) { setError('Write a suggestion first.'); return; }
    setError('');
    try { await meApi.suggestion(suggestKind, suggestMsg.trim()); setSuggestMsg(''); setNotice('Thanks — suggestion sent.'); }
    catch (e) { setError(e.isOffline ? 'Offline — try again when connected.' : e.message); }
  };

  const createdAt = profile.createdAt || profile.created_at || profile.joinedAt;
  const eligibleAt = createdAt ? new Date(new Date(createdAt).getTime() + 90 * 86400000) : null;
  const eligible = eligibleAt ? Date.now() >= eligibleAt.getTime() : true;
  const daysToEligible = eligibleAt ? Math.ceil((eligibleAt.getTime() - Date.now()) / 86400000) : 0;
  const doUpgrade = async () => {
    setError(''); setNotice('');
    try { await meApi.upgradeRequest(upgradeReason.trim() || 'Please upgrade my account.'); setNotice('Upgrade request sent — we will review it and be in touch.'); }
    catch (e) {
      if (e.status === 409) setError('You already have a pending upgrade request.');
      else if (e.status === 403) setError(`Not eligible yet. Accounts older than 90 days can request an upgrade${e.eligibleAt ? ` (eligible ${String(e.eligibleAt).slice(0, 10)})` : ''}.`);
      else setError(e.isOffline ? 'Offline — try again when connected.' : e.message);
    }
  };

  const checkPacksUpdate = async () => {
    const r = await checkForPackUpdate();
    if (r.offline) { setError('Could not check pack updates while offline.'); return; }
    if (r.updateAvailable) {
      Alert.alert('Pack update available', `Latest pack version ${r.latestVersion} (you have ${r.currentVersion || 'none'}). Download everything now?`, [
        { text: 'Later', style: 'cancel' },
        { text: 'Download all', onPress: () => runDownload('all', 'All packs (update)', (p) => downloadAllBundle(p)) },
      ]);
    } else Alert.alert('Up to date', `Your packs are on version ${r.latestVersion || r.currentVersion || '—'}.`);
  };

  const subjectsList = (offlineCatalog && offlineCatalog.subjects) || [];

  return (
    <ScrollView style={{ flex: 1, backgroundColor: colors.bg }} contentContainerStyle={styles.wrap}>
      <ScreenHeader title="Profile & settings" subtitle="Account, theme, server, offline packs and reminders." />
      {!!error && <Text style={styles.error}>{error}</Text>}
      {!!notice && <Text style={styles.notice}>{notice}</Text>}

      <Card style={{ marginBottom: 14 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <View style={[styles.avatar, { backgroundColor: colors.primary }]}><Text style={{ color: colors.inverseText, fontWeight: '800', fontSize: 16 }}>{initials(profile.name || profile.email)}</Text></View>
          <View style={{ flex: 1 }}>
            <Text style={{ color: colors.text, fontWeight: '800', fontSize: 17 }}>{profile.name || 'Student'}</Text>
            <Text style={{ color: colors.muted, fontSize: 13 }}>{profile.email || ''}</Text>
            <Text style={{ color: colors.muted, fontSize: 12, marginTop: 2 }}>{profile.university || 'University not set'} · {String(profile.courseId || 'course not set').replace(/-/g, ' ')}</Text>
          </View>
        </View>
        <TouchableOpacity onPress={() => navigation.navigate('Onboarding')} style={{ marginTop: 10, flexDirection: 'row', alignItems: 'center', gap: 6 }}><Text style={{ color: colors.primary, fontWeight: '700' }}>Edit university / course / subjects</Text><Ionicons name="arrow-forward" size={15} color={colors.primary} /></TouchableOpacity>
        <Text style={[styles.label, { marginTop: 14 }]}>Exam year</Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>{[2026, 2027, 2028, 2029, 2030].map((y) => (<Chip key={y} label={String(y)} selected={examYear === y} onPress={() => { setExamYear(y); saveProfileField({ examYear: y }); }} />))}</View>
        <Text style={styles.label}>Goal</Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>{GOALS.map((g) => (<Chip key={g} label={g} selected={goal === g} onPress={() => { setGoal(g); saveProfileField({ goal: g }); }} />))}</View>
        <Text style={styles.label}>Daily target</Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>{[5, 10, 20, 30, 50].map((d) => (<Chip key={d} label={`${d}/day`} selected={dailyTarget === d} onPress={() => { setDailyTarget(d); saveProfileField({ dailyTarget: d }); }} />))}</View>
      </Card>

      <Card style={{ marginBottom: 14 }}>
        <Text style={styles.h}>Course advice (AI)</Text>
        <Text style={{ color: colors.muted, fontSize: 13, lineHeight: 18 }}>Ask the AI tutor about cut-offs, subject combinations or readiness for your course — replies render with full formatting in chat.</Text>
        <View style={{ marginTop: 10 }}><GhostButton title="Ask AI for course advice" disabled={!online} onPress={() => navigation.navigate('Chat', { mode: 'ai' })} /></View>
        {!online && <Text style={{ color: colors.amberStrong, fontSize: 12, marginTop: 6 }}>AI advice needs internet.</Text>}
      </Card>

      <Text style={styles.h}>Theme pack</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginBottom: 14 }}>
        {THEME_PACKS.map((p) => {
          const sel = packId === p.id;
          return (
            <TouchableOpacity key={p.id} onPress={async () => { await setPack(p.id); saveProfileField({ theme: p.id }); }} style={[styles.themeCard, { borderColor: sel ? colors.primary : colors.line, backgroundColor: colors.surface }]}>
              <View style={{ flexDirection: 'row', gap: 6, marginBottom: 8 }}>
                <View style={[styles.swatch, { backgroundColor: p.colors.bg }]} /><View style={[styles.swatch, { backgroundColor: p.colors.primary }]} /><View style={[styles.swatch, { backgroundColor: p.colors.accent }]} />
              </View>
              <Text style={{ color: colors.text, fontWeight: '800' }}>{p.name}</Text>
              <Text style={{ color: colors.muted, fontSize: 11, marginTop: 2 }}>{p.description}</Text>
              {sel && <Text style={{ color: colors.primary, fontWeight: '800', marginTop: 4 }}>Active ✓</Text>}
            </TouchableOpacity>
          );
        })}
      </View>

      <Text style={styles.h}>Offline packs</Text>
      <Text style={{ color: colors.muted, fontSize: 13, lineHeight: 18, marginBottom: 10 }}>
        Download once on Wi-Fi, study anywhere. Sizes below come from the server pack catalog (version {offlineCatalog ? offlineCatalog.version || '—' : '…'}).
      </Text>
      {!!busy && (
        <View style={{ marginBottom: 12 }}>
          <Text style={{ color: colors.textBody, fontSize: 13, marginBottom: 6 }}>{progressLabel || 'Downloading…'}</Text>
          <ProgressBar value={progressPct} />
          <Text style={{ color: colors.muted, fontSize: 12, marginTop: 4 }}>{progressPct}%</Text>
        </View>
      )}
      <Card style={{ marginBottom: 12 }}>
        <PackRow title="Everything bundle" desc={`Questions + videos + labs & fonts${sizes ? ` · ≈ ${formatBytes(sizes.all)}` : ''}`} downloaded={!!packFor('all') || packs.length > 0} size={packFor('all') ? packFor('all').sizeBytes : null} busy={busy === 'all'} onDownload={() => runDownload('all', 'All packs', (p) => downloadAllBundle(p))} onDelete={() => doDelete('all')} colors={colors} />
        <PackRow title="Videos pack" desc={`Lesson + live videos & posters${sizes ? ` · ${sizes.videoCount} videos · ≈ ${formatBytes(sizes.videos)}` : ''}`} downloaded={!!packFor('videos')} size={packFor('videos') && packFor('videos').sizeBytes} busy={busy === 'videos'} onDownload={() => runDownload('videos', 'Videos', (p) => downloadVideosPack(p, null))} onDelete={() => doDelete('videos')} colors={colors} />
        <PackRow title="Labs & fonts pack" desc={`Virtual labs + fonts (offline)${sizes ? ` · ${sizes.labCount} labs · ≈ ${formatBytes(sizes.labs)}` : ''}`} downloaded={!!packFor('labs')} size={packFor('labs') && packFor('labs').sizeBytes} busy={busy === 'labs'} onDownload={() => runDownload('labs', 'Labs & fonts', (p) => downloadLabsPack(p))} onDelete={() => doDelete('labs')} colors={colors} last />
        <TouchableOpacity onPress={checkPacksUpdate} style={{ marginTop: 8, flexDirection: 'row', alignItems: 'center', gap: 6 }}><Text style={{ color: colors.primary, fontWeight: '800' }}>Check for pack updates</Text><Ionicons name="arrow-forward" size={15} color={colors.primary} /></TouchableOpacity>
      </Card>
      <Text style={[styles.label]}>Questions packs (per subject)</Text>
      {!subjectsList.length && <Text style={{ color: colors.muted, fontSize: 13, marginBottom: 10 }}>{online ? 'Loading pack catalog…' : 'Offline catalog cached packs will appear here after first download.'}</Text>}
      {subjectsList.map((s) => {
        const sid = s.subjectId || s.id;
        const meta = packFor('questions', sid);
        const qCount = (s.topics || []).reduce((a, t) => a + (Number(t.questionCount) || 0), 0);
        return (
          <PackRow key={sid} title={`${s.name || sid} questions`} desc={`${qCount} questions${meta && meta.count != null ? ` · downloaded ${meta.count}` : ''}`} downloaded={!!meta} size={meta && meta.sizeBytes} busy={busy === `q:${sid}`} onDownload={() => runDownload(`q:${sid}`, `${s.name || sid} questions`, (p) => downloadQuestionsPack(sid, p))} onDelete={() => doDelete('questions', sid)} colors={colors} />
        );
      })}

      <Text style={styles.h}>Notifications</Text>
      <Card style={{ marginBottom: 14 }}>
        <View style={styles.switchRow}>
          <View style={{ flex: 1 }}>
            <Text style={{ color: colors.text, fontWeight: '700' }}>Daily 19:00 reminder</Text>
            <Text style={{ color: colors.muted, fontSize: 12 }}>"Continue where you left off" — one nudge a day, no spam.</Text>
          </View>
          <Switch value={reminderOn} onValueChange={toggleReminder} trackColor={{ false: colors.line, true: colors.primary }} />
        </View>
        <TouchableOpacity onPress={async () => { const t = await registerPushToken(); setNotice(t ? 'Push notifications enabled on this device.' : 'Push permission not granted (or not a physical device) — the daily reminder above still works.'); }} style={{ marginTop: 10 }}>
          <Text style={{ color: colors.primary, fontWeight: '700' }}>Enable push notifications on this device <Ionicons name="arrow-forward" size={15} color={colors.primary} /></Text>
        </TouchableOpacity>
        <Text style={[styles.label, { marginTop: 16 }]}>From SciencePrep</Text>
        {!notifications.length && <Text style={{ color: colors.muted, fontSize: 13 }}>No notifications yet.</Text>}
        {notifications.slice(0, 10).map((n, i) => (
          <View key={n.id || i} style={{ paddingVertical: 8, borderBottomWidth: i === notifications.length - 1 ? 0 : 1, borderBottomColor: colors.line }}>
            {!!n.title && <Text style={{ color: colors.text, fontWeight: '700' }}>{n.title}</Text>}
            {!!(n.body || n.message) && <MarkdownText text={String(n.body || n.message)} />}
            <Text style={{ color: colors.faint, fontSize: 11 }}>{String(n.createdAt || n.at || '').slice(0, 16).replace('T', ' ')}</Text>
          </View>
        ))}
        {!!notifications.length && <TouchableOpacity onPress={markAllRead} style={{ marginTop: 10 }}><Text style={{ color: colors.primary, fontWeight: '700' }}>Mark all as read</Text></TouchableOpacity>}
      </Card>

      <Text style={styles.h}>Server</Text>
      <Card style={{ marginBottom: 14 }}>
        <Field label="Server URL" value={serverUrl} onChangeText={setServerUrl} placeholder={DEFAULT_BASE_URL} autoCapitalize="none" />
        <View style={{ flexDirection: 'row', gap: 10 }}>
          <View style={{ flex: 1 }}><GhostButton title="Production" onPress={() => saveServerUrl(DEFAULT_BASE_URL)} /></View>
          <View style={{ flex: 1 }}><GhostButton title="Android emulator dev" onPress={() => saveServerUrl(DEV_BASE_URL)} /></View>
        </View>
        <View style={{ marginTop: 10 }}><PrimaryButton title="Save server URL" onPress={() => saveServerUrl(serverUrl)} /></View>
        <Text style={{ color: colors.faint, fontSize: 11, marginTop: 8 }}>Dev option {DEV_BASE_URL} reaches your PC from the Android emulator.</Text>
      </Card>

      <Text style={styles.h}>Preferences & requests</Text>
      <Card style={{ marginBottom: 14 }}>
        <View style={styles.switchRow}>
          <View style={{ flex: 1 }}>
            <Text style={{ color: colors.text, fontWeight: '700' }}>Student mode</Text>
            <Text style={{ color: colors.muted, fontSize: 12 }}>Staff only: hides class-management elements so this device behaves as a student view.</Text>
          </View>
          <Switch value={studentMode} onValueChange={toggleStudentMode} trackColor={{ false: colors.line, true: colors.primary }} />
        </View>
      </Card>

      <Card style={{ marginBottom: 14 }}>
        <Text style={styles.h}>Request an upgrade</Text>
        <Text style={{ color: colors.muted, fontSize: 13, lineHeight: 18 }}>
          {eligible
            ? 'Your account is 90+ days old and eligible to request an upgrade.'
            : `Accounts become eligible 90 days after signup (${eligibleAt ? eligibleAt.toISOString().slice(0, 10) : ''} — ${daysToEligible} days left).`}
        </Text>
        <View style={{ marginTop: 8 }}>
          <TextInput value={upgradeReason} onChangeText={setUpgradeReason} placeholder="Why do you need an upgrade? (optional)" placeholderTextColor={colors.faint} multiline style={[styles.textarea, { borderColor: colors.line, color: colors.text, backgroundColor: colors.surface }]} />
        </View>
        <View style={{ marginTop: 10, opacity: eligible ? 1 : 0.5 }}>
          <GhostButton title={eligible ? 'Send upgrade request' : `Eligible in ${daysToEligible} days`} disabled={!eligible} onPress={doUpgrade} />
        </View>
      </Card>

      <Card style={{ marginBottom: 14 }}>
        <Text style={styles.h}>Send a suggestion</Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginTop: 6 }}>
          {KINDS.map((k) => (<Chip key={k} label={k[0].toUpperCase() + k.slice(1)} selected={suggestKind === k} onPress={() => setSuggestKind(k)} />))}
        </View>
        <TextInput value={suggestMsg} onChangeText={setSuggestMsg} placeholder="Tell us what would help your studying…" placeholderTextColor={colors.faint} multiline style={[styles.textarea, { borderColor: colors.line, color: colors.text, backgroundColor: colors.surface }]} />
        <View style={{ marginTop: 10 }}><PrimaryButton title="Send suggestion" onPress={sendSuggestion} /></View>
      </Card>

      <Card style={{ marginBottom: 14 }}>
        <Text style={styles.h}>Accounts</Text>
        <Text style={{ color: colors.muted, fontSize: 13, marginBottom: 10 }}>Switch between your study accounts without logging in again. Saved accounts stay on this device only.</Text>
        {savedAccounts.map((a) => {
          const isCurrent = !!(user && a.email && user.email && a.email.toLowerCase() === String(user.email).toLowerCase());
          return (
            <View key={a.email} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 8, borderTopWidth: 1, borderTopColor: colors.line }}>
              <View style={{ flex: 1 }}>
                <Text style={{ color: colors.text, fontWeight: '800' }}>{a.name || a.email}{isCurrent ? ' · Current' : ''}</Text>
                <Text style={{ color: colors.muted, fontSize: 12 }}>{a.email}</Text>
              </View>
              {!isCurrent && <TouchableOpacity onPress={() => doSwitchAccount(a)} style={{ borderWidth: 1, borderColor: colors.primary, borderRadius: 999, paddingHorizontal: 14, paddingVertical: 8 }}><Text style={{ color: colors.primary, fontWeight: '800', fontSize: 13 }}>Switch</Text></TouchableOpacity>}
              {!isCurrent && <TouchableOpacity onPress={() => doForgetAccount(a.email)} style={{ borderWidth: 1, borderColor: colors.line, borderRadius: 999, paddingHorizontal: 14, paddingVertical: 8 }}><Text style={{ color: colors.danger, fontWeight: '700', fontSize: 13 }}>Forget</Text></TouchableOpacity>}
            </View>
          );
        })}
        {showAddAccount ? (
          <View style={{ marginTop: 10 }}>
            <TextInput value={addEmail} onChangeText={setAddEmail} placeholder="Other account email" placeholderTextColor={colors.faint} autoCapitalize="none" keyboardType="email-address" style={{ borderWidth: 1, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 12, fontSize: 15, borderColor: colors.line, color: colors.text, backgroundColor: colors.bg, marginBottom: 10 }} />
            <TextInput value={addPassword} onChangeText={setAddPassword} placeholder="Password" placeholderTextColor={colors.faint} secureTextEntry style={{ borderWidth: 1, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 12, fontSize: 15, borderColor: colors.line, color: colors.text, backgroundColor: colors.bg, marginBottom: 10 }} />
            <PrimaryButton title={addBusy ? 'Signing in…' : 'Log in with this account'} onPress={doAddAccount} disabled={addBusy} />
            <GhostButton title="Cancel" onPress={() => { setShowAddAccount(false); setAddPassword(''); }} />
          </View>
        ) : (
          <View style={{ marginTop: 10 }}><GhostButton title="Add account" onPress={() => setShowAddAccount(true)} /></View>
        )}
      </Card>

      <Card style={{ marginBottom: 14 }}>
        <Text style={styles.h}>App</Text>
        <Text style={{ color: colors.muted, fontSize: 13, marginBottom: 10 }}>Version {currentVersion()}</Text>
        <PrimaryButton title={checkingUpdates ? 'Checking…' : 'Check for app updates'} onPress={checkUpdates} disabled={checkingUpdates} />
        {!!updateMsg && <Text style={{ color: colors.textBody, fontSize: 13, marginTop: 10 }}>{updateMsg}</Text>}
        {!!updateInfo && (
          <View style={{ marginTop: 10 }}>
            {!!updateInfo.notes && <Text style={{ color: colors.muted, fontSize: 13 }}>{updateInfo.notes}</Text>}
            <View style={{ marginTop: 8 }}>
              <PrimaryButton title={appUpdateBusy ? `Updating… ${appUpdatePct}%` : (updateInfo.kind === 'ota' ? 'Download quick update' : 'Download & install')} onPress={runAppUpdate} disabled={appUpdateBusy} />
              {appUpdateBusy && (
                <View style={{ height: 8, borderRadius: 4, backgroundColor: colors.line, marginTop: 10 }}>
                  <View style={{ height: 8, borderRadius: 4, width: `${appUpdatePct}%`, backgroundColor: colors.amber || '#F59E0B' }} />
                </View>
              )}
            </View>
          </View>
        )}
        <Text style={{ color: colors.muted, fontSize: 12, marginTop: 10 }}>Updates are also checked automatically when the app opens.</Text>
      </Card>

      <PrimaryButton title="Log out" onPress={() => Alert.alert('Log out?', 'You will need to log in again. Downloaded packs stay on this device.', [{ text: 'Cancel', style: 'cancel' }, { text: 'Log out', style: 'destructive', onPress: logout }])} style={{ backgroundColor: colors.danger, marginBottom: 30 }} />
    </ScrollView>
  );
}

function PackRow({ title, desc, downloaded, size, busy, onDownload, onDelete, colors, last }) {
  return (
    <View style={{ paddingVertical: 10, borderBottomWidth: last ? 0 : 1, borderBottomColor: colors.line }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' }}>
        <View style={{ flex: 1, marginRight: 10 }}>
          <Text style={{ color: colors.text, fontWeight: '800' }}>{title}</Text>
          <Text style={{ color: colors.muted, fontSize: 12, marginTop: 2 }}>{desc}</Text>
          <Text style={{ color: downloaded ? colors.success : colors.faint, fontSize: 11, fontWeight: '700', marginTop: 3 }}>{downloaded ? `Downloaded${size != null ? ` · ${formatBytes(size)}` : ''}` : 'Not downloaded'}</Text>
        </View>
        {busy ? <ActivityIndicator color={colors.primary} /> : (
          <View style={{ gap: 6 }}>
            <TouchableOpacity onPress={onDownload} style={{ backgroundColor: colors.primary, borderRadius: 10, paddingHorizontal: 14, paddingVertical: 9 }}><Text style={{ color: colors.inverseText, fontWeight: '800', fontSize: 13 }}>{downloaded ? 'Update' : 'Download'}</Text></TouchableOpacity>
            {downloaded && <TouchableOpacity onPress={onDelete} style={{ paddingHorizontal: 8, paddingVertical: 4 }}><Text style={{ color: colors.danger, fontWeight: '700', fontSize: 12, textAlign: 'center' }}>Delete</Text></TouchableOpacity>}
          </View>
        )}
      </View>
    </View>
  );
}

const makeStyles = (colors) => StyleSheet.create({
  wrap: { padding: 20, paddingBottom: 36 },
  h: { color: colors.text, fontSize: 17, fontWeight: '800', marginBottom: 8, marginTop: 4 },
  label: { color: colors.text, fontSize: 14, fontWeight: '800', marginTop: 12, marginBottom: 8 },
  error: { color: colors.danger, backgroundColor: colors.dangerSoft, borderRadius: 8, padding: 10, marginBottom: 12, fontSize: 13 },
  notice: { color: colors.successDeep, backgroundColor: colors.successSoft, borderRadius: 8, padding: 10, marginBottom: 12, fontSize: 13 },
  avatar: { width: 52, height: 52, borderRadius: 26, alignItems: 'center', justifyContent: 'center' },
  themeCard: { width: '47%', borderWidth: 2, borderRadius: 14, padding: 12 },
  swatch: { width: 22, height: 22, borderRadius: 11, borderWidth: 1, borderColor: colors.line },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  textarea: { borderWidth: 1, borderRadius: 12, padding: 12, fontSize: 14, minHeight: 70, textAlignVertical: 'top' },
});
