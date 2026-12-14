import React, { useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, RefreshControl, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';
import { useScreenTheme } from '../theme';
import { AppContext } from '../context';
import { Card, ProgressBar, QuestionCard } from '../components';
import { catalogApi } from '../api';
import { fetchAndCacheProgress, getCachedCatalog, getProgress, saveCachedCatalog, subjectProgress } from '../storage';
import { loadLocalQuestionsFile } from '../offline';
import { computeStreak, daysUntilJuly1, getAnswerIndex, hashSeed, profileOf, slugify, todayKey } from '../utils';
import { recordAnswered, recordQotd } from '../storage';

export default function HomeScreen({ navigation }) {
  const { colors, styles } = useScreenTheme(makeStyles);
  const { user, online, refreshUser } = useContext(AppContext);
  const profile = profileOf(user);
  const [catalog, setCatalog] = useState(null);
  const [progress, setProgress] = useState(null);
  const [qotd, setQotd] = useState(null);
  const [qotdPicked, setQotdPicked] = useState(null);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    const [cc, pp] = await Promise.all([getCachedCatalog(), getProgress()]);
    if (cc) setCatalog(cc);
    if (pp) setProgress(pp);
    try {
      const [cat] = await Promise.all([catalogApi.catalog(), fetchAndCacheProgress()]);
      if (cat) { setCatalog(cat); await saveCachedCatalog(cat); }
      setProgress(await getProgress());
    } catch (_) {}
    refreshUser && refreshUser();
  }, []); // eslint-disable-line

  useFocusEffect(useCallback(() => { load(); }, [load]));

  // QOTD: deterministic by date, preferring local packs then cached catalog.
  useEffect(() => {
    let active = true;
    (async () => {
      const subjects = catalog && catalog.subjects ? Object.keys(catalog.subjects) : [];
      let pool = [];
      for (const sid of subjects) {
        const local = await loadLocalQuestionsFile(sid);
        if (local && local.length) {
          const counts = {};
          pool = local.map((q) => {
            const tid = q.topicId || null;
            const qi = tid ? ((counts[tid] = (counts[tid] || 0) + 1) - 1) : 0;
            return { ...q, subjectId: q.subjectId || sid, topicId: tid, qi };
          });
          break;
        }
      }
      if (!pool.length && catalog && catalog.subjects) {
        for (const [sid, s] of Object.entries(catalog.subjects)) {
          const qs = (s.topics || []).flatMap((t) => (t.questions || []).map((q, qi) => ({ ...q, subjectId: sid, topicId: t.id, qi })));
          if (qs.length) { pool = qs; break; }
        }
      }
      if (active && pool.length) {
        const prog = await getProgress().catch(() => null);
        const stored = prog && prog.qotd && prog.qotd.date === todayKey() ? prog.qotd : null;
        let pick = pool[hashSeed(todayKey()) % pool.length];
        if (stored) {
          const hit = pool.find((q) => q.subjectId === stored.sid && q.topicId === stored.tid && q.qi === stored.qi);
          if (hit) pick = hit;
        }
        if (active) {
          setQotd(pick);
          if (stored && pick.subjectId === stored.sid && pick.topicId === stored.tid && pick.qi === stored.qi) setQotdPicked(stored.chosen);
        }
      }
    })();
    return () => { active = false; };
  }, [catalog]);

  const enrolled = useMemo(() => {
    if (!catalog || !catalog.subjects) return [];
    const wanted = new Set([...(profile.extraSubjects || []), ...(profile.subjects || [])].map((x) => (typeof x === 'string' ? x : x.id || slugify(x.name || ''))));
    const all = Object.entries(catalog.subjects).map(([id, s]) => ({ id, ...s }));
    const filtered = wanted.size ? all.filter((s) => wanted.has(s.id)) : all;
    return (filtered.length ? filtered : all);
  }, [catalog, profile.extraSubjects, profile.subjects]); // eslint-disable-line

  const continueTopic = useMemo(() => {
    if (!progress || !catalog || !catalog.subjects) return null;
    if (progress.lastTopic && progress.lastTopic.topicId) {
      const s = catalog.subjects[progress.lastTopic.subjectId];
      const t = s && (s.topics || []).find((x) => x.id === progress.lastTopic.topicId);
      if (s && t) return { subject: { id: progress.lastTopic.subjectId, name: s.name }, topic: t };
    }
    for (const s of enrolled) {
      const t = (s.topics || []).find((x) => !(progress.completedTopics || {})[x.id]);
      if (t) return { subject: s, topic: t };
    }
    return null;
  }, [progress, catalog, enrolled]);

  const readinessOf = (sid) => {
    const subj = catalog && catalog.subjects ? catalog.subjects[sid] : null;
    if (!subj) return 0;
    const total = (subj.topics || []).reduce((a, t) => a + ((t.questions || []).length), 0);
    const entries = Object.values((progress && progress.answeredQuestions) || {}).filter((a) => a.subjectId === sid);
    const attempted = entries.length;
    const correct = entries.filter((a) => a.correct).length;
    const accuracy = attempted ? (correct / attempted) * 100 : 50;
    const coverage = total ? Math.min(100, (attempted / total) * 100) : 0;
    const cutoff = new Date(Date.now() - 14 * 86400000);
    const recent = (((progress && progress.activityDates) || []).filter((d) => new Date(d + 'T00:00:00') >= cutoff)).length;
    const recency = Math.min(100, (recent / 14) * 100);
    return Math.round(0.5 * accuracy + 0.35 * coverage + 0.15 * recency);
  };
  const weakTopicOf = (sid) => {
    const subj = catalog && catalog.subjects ? catalog.subjects[sid] : null;
    if (!subj) return null;
    const answered = (progress && progress.answeredQuestions) || {};
    let best = null;
    (subj.topics || []).forEach((t) => {
      const es = Object.values(answered).filter((a) => a.topicId === t.id);
      if (es.length >= 3) {
        const acc = es.filter((a) => a.correct).length / es.length;
        if (!best || acc < best.acc) best = { topic: t, acc };
      }
    });
    if (best) return best.topic;
    return (subj.topics || []).find((t) => !(progress && progress.completedTopics && progress.completedTopics[t.id])) || (subj.topics || [])[0] || null;
  };
  const missionSubject = enrolled.length ? [...enrolled].sort((a, b) => readinessOf(a.id) - readinessOf(b.id))[0] : null;
  const missionTopic = missionSubject ? weakTopicOf(missionSubject.id) : null;

  const streak = progress ? computeStreak(progress.activityDates) : 0;
  const answeredToday = progress ? Object.values(progress.answeredQuestions || {}).filter((a) => String(a.at || '').slice(0, 10) === todayKey()).length : 0;
  const dailyTarget = Number(profile.dailyTarget) || 10;
  const daysLeft = daysUntilJuly1(profile.examYear);

  const onRefresh = async () => { setRefreshing(true); await load(); setRefreshing(false); };

  return (
    <ScrollView style={{ flex: 1, backgroundColor: colors.bg }} contentContainerStyle={styles.wrap} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.primary} />}>
      <Text style={styles.hello}>{profile.name ? `Hello, ${String(profile.name).split(' ')[0]}` : 'Hello'}</Text>
      <Text style={styles.sub}>{profile.university ? `${profile.university} · ` : ''}{profile.courseId ? String(profile.courseId).replace(/-/g, ' ') : 'SciencePrep'}{profile.examYear ? ` · Exam ${profile.examYear}` : ''}</Text>
      {!online && <Text style={styles.offline}>Offline — showing your downloaded packs and saved progress.</Text>}

      <View style={styles.statsRow}>
        <View style={[styles.stat, { backgroundColor: colors.surface, borderColor: colors.line }]}>
          <Text style={styles.statNum}>{daysLeft != null ? daysLeft : '—'}</Text>
          <Text style={styles.statLabel}>days to 1 July{profile.examYear ? ` ${profile.examYear}` : ''}</Text>
        </View>
        <View style={[styles.stat, { backgroundColor: colors.surface, borderColor: colors.line }]}>
          <Text style={styles.statNum}>{streak}</Text>
          <Text style={styles.statLabel}>day streak</Text>
        </View>
        <View style={[styles.stat, { backgroundColor: colors.surface, borderColor: colors.line }]}>
          <Text style={styles.statNum}>{answeredToday}/{dailyTarget}</Text>
          <Text style={styles.statLabel}>today's goal</Text>
        </View>
      </View>
      <Text style={{ color: colors.muted, fontSize: 12, marginBottom: 12, marginTop: -4 }}>Daily goal: answer {dailyTarget} practice questions today{answeredToday >= dailyTarget ? ' — done, well played!' : ` (${Math.max(0, dailyTarget - answeredToday)} to go)`}.</Text>

      {continueTopic ? (
        <Card onPress={() => navigation.navigate('Lesson', { subjectId: continueTopic.subject.id, topicId: continueTopic.topic.id })} style={{ marginBottom: 14 }}>
          <Text style={styles.kicker}>CONTINUE WHERE YOU LEFT OFF</Text>
          <Text style={{ color: colors.text, fontSize: 18, fontWeight: '800', marginTop: 4 }}>{continueTopic.topic.name}</Text>
          <Text style={{ color: colors.muted, fontSize: 13, marginTop: 2 }}>{continueTopic.subject.name} · {continueTopic.topic.minutes || '?'} min lesson</Text>
          <View style={{ marginTop: 10 }}><ProgressBar value={progress && progress.completedTopics && progress.completedTopics[continueTopic.topic.id] ? 100 : 0} /></View>
          <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: 10 }}><Text style={{ color: colors.primary, fontWeight: '800' }}>Open lesson</Text><Ionicons name="chevron-forward" size={16} color={colors.primary} style={{ marginLeft: 2 }} /></View>
        </Card>
      ) : null}

      <View style={styles.quickRow}>
        <TouchableOpacity style={[styles.quick, { backgroundColor: colors.tealSoft }]} onPress={() => navigation.navigate('Chat', { mode: 'ai' })}>
          <Ionicons name="bulb-outline" size={26} color={colors.primary} /><Text style={styles.quickText}>AI Tutor</Text>
        </TouchableOpacity>
        <TouchableOpacity style={[styles.quick, { backgroundColor: colors.surfaceAlt }]} onPress={() => navigation.navigate('Chat', { mode: 'teacher' })}>
          <Ionicons name="person-outline" size={26} color={colors.amberStrong} /><Text style={styles.quickText}>Teachers</Text>
        </TouchableOpacity>
        <TouchableOpacity style={[styles.quick, { backgroundColor: colors.surfaceAlt }]} onPress={() => navigation.navigate('Classes')}>
          <Ionicons name="book-outline" size={26} color={colors.primary} /><Text style={styles.quickText}>My Classes</Text>
        </TouchableOpacity>
        <TouchableOpacity style={[styles.quick, { backgroundColor: colors.surfaceAlt }]} onPress={() => navigation.navigate('Profile')}>
          <Ionicons name="arrow-down-circle-outline" size={26} color={colors.primary} /><Text style={styles.quickText}>Offline packs</Text>
        </TouchableOpacity>
      </View>

      {qotd ? (
        <Card style={{ marginTop: 14 }}>
          <Text style={styles.kicker}>QUESTION OF THE DAY · {todayKey()}</Text>
          <View style={{ marginTop: 8 }}>
            <QuestionCard
              question={qotd} picked={qotdPicked} showResult={qotdPicked != null} indexLabel={qotd.subjectId ? String(qotd.subjectId) : undefined}
              onPick={async (i) => { if (qotdPicked != null) return; setQotdPicked(i); await recordAnswered(qotd.id, getAnswerIndex(qotd) === i, qotd.subjectId, qotd.topicId); await recordQotd({ sid: qotd.subjectId, tid: qotd.topicId, qi: qotd.qi || 0, chosen: i }); setProgress(await getProgress()); }}
            />
          </View>
          {qotdPicked == null && <Text style={{ color: colors.muted, fontSize: 12 }}>Tap an option — works offline from your pack/cache.</Text>}
        </Card>
      ) : (
        <Card style={{ marginTop: 14 }}><Text style={{ color: colors.muted, fontSize: 13 }}>Question of the Day will appear once the catalog or a questions pack is loaded. Download a pack in Profile, or connect once.</Text></Card>
      )}

      {missionSubject && (
        <Card style={{ marginTop: 14 }}>
          <Text style={styles.kicker}>READINESS COACH</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 10 }}>
            {enrolled.map((s) => (
              <View key={s.id} style={{ borderWidth: 1, borderColor: colors.line, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 7, backgroundColor: s.id === missionSubject.id ? colors.tealSoft : colors.surface }}>
                <Text style={{ color: colors.text, fontSize: 12, fontWeight: '800' }}>{s.name}: {readinessOf(s.id)}%</Text>
              </View>
            ))}
          </View>
          <Text style={{ color: colors.muted, fontSize: 12, marginTop: 10 }}>Readiness blends accuracy (50%), syllabus coverage (35%) and recent study days (15%). Weakest right now: {missionSubject.name}{missionTopic ? ' — ' + missionTopic.name : ''}.</Text>
          <View style={{ flexDirection: 'row', gap: 10, marginTop: 12 }}>
            <View style={{ flex: 1 }}><PrimaryButton title="Open lesson" onPress={() => navigation.navigate('Lesson', { subjectId: missionSubject.id, topicId: missionTopic ? missionTopic.id : undefined })} /></View>
            <View style={{ flex: 1 }}><PrimaryButton title="Drill weak topic" onPress={() => navigation.navigate('Main', { screen: 'Practice', params: { subjectId: missionSubject.id, topicId: missionTopic ? missionTopic.id : undefined } })} /></View>
          </View>
        </Card>
      )}

      <Text style={styles.section}>Your subjects</Text>
      {!catalog && <ActivityIndicator color={colors.primary} style={{ marginVertical: 20 }} />}
      {enrolled.map((s) => {
        const sp = progress ? subjectProgress(progress, s.id, s) : { done: 0, total: (s.topics || []).length, pct: 0 };
        const mockDone = progress && Object.values(progress.answeredQuestions || {}).filter((a) => a.subjectId === s.id).length;
        return (
          <Card key={s.id} onPress={() => navigation.navigate('Learn', { subjectId: s.id })} style={{ marginBottom: 10 }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
              <Text style={{ color: colors.text, fontSize: 16, fontWeight: '800', flex: 1 }}>{s.name}</Text>
              <Text style={{ color: colors.muted, fontSize: 12 }}>{sp.done}/{sp.total} topics · {mockDone || 0} answered</Text>
            </View>
            <View style={{ marginTop: 8 }}><ProgressBar value={sp.pct} /></View>
          </Card>
        );
      })}
      {!!catalog && !enrolled.length && <Text style={{ color: colors.muted }}>No subjects yet — finish onboarding or open Learn.</Text>}
    </ScrollView>
  );
}
const makeStyles = (colors) => StyleSheet.create({
  wrap: { padding: 20, paddingBottom: 36 },
  hello: { color: colors.text, fontSize: 26, fontWeight: '800' },
  sub: { color: colors.muted, fontSize: 13, marginTop: 4, marginBottom: 10 },
  offline: { color: colors.amberStrong, backgroundColor: colors.amberSoft, borderRadius: 8, padding: 8, fontSize: 12, marginBottom: 10 },
  statsRow: { flexDirection: 'row', gap: 10, marginBottom: 6 },
  stat: { flex: 1, borderWidth: 1, borderRadius: 14, padding: 12, alignItems: 'center' },
  statNum: { color: colors.text, fontSize: 20, fontWeight: '800' },
  statLabel: { color: colors.muted, fontSize: 11, textAlign: 'center', marginTop: 2 },
  kicker: { color: colors.primary, fontSize: 11, fontWeight: '800', letterSpacing: 0.6 },
  quickRow: { flexDirection: 'row', gap: 10 },
  quick: { flex: 1, borderRadius: 14, paddingVertical: 14, paddingHorizontal: 6, alignItems: 'center' },
  quickText: { color: colors.text, fontWeight: '700', fontSize: 12, marginTop: 4, textAlign: 'center' },
  section: { color: colors.text, fontSize: 18, fontWeight: '800', marginTop: 20, marginBottom: 10 },
});
