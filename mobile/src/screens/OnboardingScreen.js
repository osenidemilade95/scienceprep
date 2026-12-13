import React, { useContext, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useScreenTheme, THEME_PACKS } from '../theme';
import { AppContext } from '../context';
import { Card, Chip, EmptyState, Field, PrimaryButton } from '../components';
import { authApi, catalogApi } from '../api';
import { getCachedCatalog, getCachedUniversities, saveCachedCatalog, saveCachedUniversities } from '../storage';
import { profileOf, slugify } from '../utils';

const YEARS = [2026, 2027, 2028, 2029, 2030];
const GOALS = ['UTME', 'JUPEB', 'Post-UTME', 'Both UTME + JUPEB'];
const DAILY = [5, 10, 20, 30, 50];

export default function OnboardingScreen({ navigation }) {
  const { colors, styles, setPack, packId } = useScreenTheme(makeStyles);
  const { user, refreshUser, setUser } = useContext(AppContext);
  const [universities, setUniversities] = useState([]);
  const [catalog, setCatalog] = useState(null);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [university, setUniversity] = useState(profileOf(user).university || null);
  const [courseId, setCourseId] = useState(profileOf(user).courseId || null);
  const [subjects, setSubjects] = useState(profileOf(user).extraSubjects || profileOf(user).subjects || []);
  const [examYear, setExamYear] = useState(profileOf(user).examYear || 2027);
  const [goal, setGoal] = useState(profileOf(user).goal || 'UTME');
  const [dailyTarget, setDailyTarget] = useState(profileOf(user).dailyTarget || 10);
  const [themePack, setThemePack] = useState(packId);
  const [error, setError] = useState(''); const [saving, setSaving] = useState(false);

  useEffect(() => {
    let active = true;
    (async () => {
      const [cu, cc] = await Promise.all([getCachedUniversities(), getCachedCatalog()]);
      if (active && cu) setUniversities(cu);
      if (active && cc) setCatalog(cc);
      try {
        const [u, c] = await Promise.all([catalogApi.universities(), catalogApi.catalog()]);
        if (active && Array.isArray(u)) { setUniversities(u); await saveCachedUniversities(u); }
        if (active && c) { setCatalog(c); await saveCachedCatalog(c); }
      } catch (_) {}
      if (active) setLoading(false);
    })();
    return () => { active = false; };
  }, []);

  const uniObj = useMemo(() => universities.find((u) => u.name === university) || null, [universities, university]);
  const courses = uniObj ? (uniObj.courses || []) : [];
  const courseObj = courses.find((c) => c.courseId === courseId) || null;
  const catalogSubjects = useMemo(() => {
    if (!catalog || !catalog.subjects) return [];
    return Object.entries(catalog.subjects).map(([id, s]) => ({ id, name: s.name || id }));
  }, [catalog]);
  const allSubjectChoices = useMemo(() => {
    const map = new Map();
    catalogSubjects.forEach((s) => map.set(s.id, s.name));
    const addName = (n) => { const id = slugify(n); if (!map.has(id)) map.set(id, n); };
    (courseObj && courseObj.utmeSubjects || []).forEach(addName);
    (courseObj && courseObj.jupeb && courseObj.jupeb.subjects || []).forEach(addName);
    return [...map.entries()].map(([id, name]) => ({ id, name }));
  }, [catalogSubjects, courseObj]);
  const filteredUnis = universities.filter((u) => u.name.toLowerCase().includes(search.trim().toLowerCase())).slice(0, 40);
  const toggleSubject = (id) => setSubjects((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));

  const save = async () => {
    setError('');
    if (!university) { setError('Pick your university first.'); return; }
    if (!courseId) { setError('Pick your course.'); return; }
    if (!subjects.length) { setError('Choose at least one subject.'); return; }
    setSaving(true);
    try {
      const payload = { courseId, university, extraSubjects: subjects, subjects, examYear, goal, dailyTarget, theme: themePack };
      const res = await authApi.updateProfile(payload);
      const fresh = await refreshUser();
      if (!fresh && setUser) setUser({ ...(user || {}), ...payload });
      setPack(themePack);
      navigation.replace('Main');
    } catch (e) {
      // Save locally-ish: keep going offline with cached profile applied to user object.
      if (e.isOffline) {
        if (setUser) setUser({ ...(user || {}), courseId, university, extraSubjects: subjects, examYear, goal, dailyTarget, theme: themePack });
        setPack(themePack);
        navigation.replace('Main');
        return;
      }
      setError(e.message || 'Could not save your profile.');
    } finally { setSaving(false); }
  };

  if (loading && !universities.length) return <View style={styles.center}><ActivityIndicator size="large" color={colors.primary} /><Text style={{ color: colors.muted, marginTop: 12 }}>Loading universities…</Text></View>;

  return (
    <ScrollView style={{ flex: 1, backgroundColor: colors.bg }} contentContainerStyle={styles.wrap} keyboardShouldPersistTaps="handled">
      <Text style={styles.h}>Set up your study plan</Text>
      <Text style={styles.sub}>Tell us where you are headed — your subjects, countdown and daily goal follow from here.</Text>
      {!!error && <Text style={styles.error}>{error}</Text>}

      <Text style={styles.label}>1 · University</Text>
      <Field value={search} onChangeText={setSearch} placeholder="Search 107 universities…" />
      {university ? (
        <Card style={{ marginBottom: 10 }}>
          <Text style={{ color: colors.text, fontWeight: '800', fontSize: 16 }}>{university}</Text>
          <Text style={{ color: colors.primary, fontWeight: '700', marginTop: 2 }}>{uniObj ? (uniObj.shortName || `${courses.length} courses`) : ''}</Text>
          <TouchableOpacity onPress={() => { setUniversity(null); setCourseId(null); }} style={{ marginTop: 8 }}><Text style={{ color: colors.danger, fontWeight: '700' }}>Change university</Text></TouchableOpacity>
        </Card>
      ) : (
        <View style={{ maxHeight: 260 }}>
          {filteredUnis.map((u) => (
            <TouchableOpacity key={u.name} onPress={() => setUniversity(u.name)} style={[styles.row, { borderColor: colors.line, backgroundColor: colors.surface }]}>
              <Text style={{ color: colors.textBody, flex: 1, fontWeight: '600' }}>{u.name}</Text>
              <Text style={{ color: colors.muted }}>{u.shortName || ''}</Text>
            </TouchableOpacity>
          ))}
          {!filteredUnis.length && <EmptyState title="No universities loaded" body="Connect to the internet once — the list (107 universities) is cached on your phone afterwards." />}
        </View>
      )}

      {!!university && (
        <>
          <Text style={styles.label}>2 · Course at {uniObj ? uniObj.shortName || university : university}</Text>
          {!courses.length && <Text style={{ color: colors.muted, fontSize: 13, marginBottom: 8 }}>No course list for this university yet — pick a subject set below and continue.</Text>}
          {courses.map((c) => {
            const selected = courseId === c.courseId;
            return (
              <TouchableOpacity key={c.courseId} onPress={() => { setCourseId(c.courseId); }} style={[styles.row, { borderColor: selected ? colors.primary : colors.line, backgroundColor: selected ? colors.tealSoft : colors.surface }]}>
                <View style={{ flex: 1 }}>
                  <Text style={{ color: colors.text, fontWeight: '700' }}>{c.universityCourseName || c.courseId}</Text>
                  <Text style={{ color: colors.muted, fontSize: 12, marginTop: 2 }}>
                    JAMB cutoff {c.jambCutoff && c.jambCutoff.score != null ? c.jambCutoff.score : '—'} · JUPEB {(c.jupeb && c.jupeb.subjects || []).join(', ') || '—'}
                  </Text>
                </View>
                {selected ? <Text style={{ color: colors.primary, fontWeight: '800' }}>✓</Text> : null}
              </TouchableOpacity>
            );
          })}
          {!courseId && (
            <TouchableOpacity onPress={() => setCourseId('general-science')}><Text style={{ color: colors.primary, fontWeight: '700', marginVertical: 6 }}>Not listed — continue with general science subjects</Text></TouchableOpacity>
          )}
        </>
      )}

      <Text style={styles.label}>3 · Subjects (including extras)</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
        {allSubjectChoices.map((s) => (<Chip key={s.id} label={s.name} selected={subjects.includes(s.id)} onPress={() => toggleSubject(s.id)} />))}
      </View>
      {!allSubjectChoices.length && <Text style={{ color: colors.muted, fontSize: 13 }}>Subjects load with the catalog — connect once to fetch them.</Text>}

      <Text style={styles.label}>4 · Exam year</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>{YEARS.map((y) => (<Chip key={y} label={String(y)} selected={examYear === y} onPress={() => setExamYear(y)} />))}</View>
      <Text style={styles.label}>Goal</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>{GOALS.map((g) => (<Chip key={g} label={g} selected={goal === g} onPress={() => setGoal(g)} />))}</View>
      <Text style={styles.label}>Daily target</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>{DAILY.map((d) => (<Chip key={d} label={`${d} questions`} selected={dailyTarget === d} onPress={() => setDailyTarget(d)} />))}</View>
      <Text style={styles.label}>Theme pack</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
        {THEME_PACKS.map((p) => (<Chip key={p.id} label={p.name} selected={themePack === p.id} onPress={() => setThemePack(p.id)} />))}
      </View>
      <PrimaryButton title="Save & start studying" onPress={save} loading={saving} style={{ marginTop: 12, marginBottom: 24 }} />
    </ScrollView>
  );
}
const makeStyles = (colors) => StyleSheet.create({
  wrap: { padding: 20, paddingBottom: 40 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.bg },
  h: { color: colors.text, fontSize: 26, fontWeight: '800' },
  sub: { color: colors.muted, fontSize: 14, lineHeight: 20, marginTop: 6, marginBottom: 10 },
  label: { color: colors.text, fontSize: 15, fontWeight: '800', marginTop: 16, marginBottom: 8 },
  error: { color: colors.danger, backgroundColor: colors.dangerSoft, borderRadius: 8, padding: 10, marginBottom: 10, fontSize: 13 },
  row: { flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderRadius: 12, padding: 12, marginBottom: 8 },
});
