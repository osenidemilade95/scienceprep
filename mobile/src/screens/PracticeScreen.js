import React, { useContext, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useScreenTheme } from '../theme';
import { AppContext } from '../context';
import { Card, Chip, EmptyState, PrimaryButton, ProgressBar, QuestionCard, ScreenHeader } from '../components';
import { catalogApi, practiceApi } from '../api';
import { getCachedCatalog, recordAnswered, saveCachedCatalog } from '../storage';
import { localQueue } from '../offline';
import { getAnswerIndex, getQuestionText } from '../utils';

export default function PracticeScreen({ navigation, route }) {
  const { colors, styles } = useScreenTheme(makeStyles);
  const { online } = useContext(AppContext);
  const [catalog, setCatalog] = useState(null);
  const [subjectId, setSubjectId] = useState((route.params && route.params.subjectId) || null);
  const [topicId, setTopicId] = useState((route.params && route.params.topicId) || null);
  const [count, setCount] = useState(10);
  const [questions, setQuestions] = useState(null);
  const [idx, setIdx] = useState(0);
  const [picked, setPicked] = useState(null);
  const [score, setScore] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [source, setSource] = useState('');

  useEffect(() => {
    let active = true;
    (async () => {
      const cc = await getCachedCatalog();
      if (active && cc) setCatalog(cc);
      try { const cat = await catalogApi.catalog(); if (active && cat) { setCatalog(cat); await saveCachedCatalog(cat); } } catch (_) {}
    })();
    return () => { active = false; };
  }, []);
  useEffect(() => {
    if (route.params && route.params.subjectId) setSubjectId(route.params.subjectId);
    if (route.params && route.params.topicId) setTopicId(route.params.topicId);
  }, [route.params]); // eslint-disable-line

  const subjects = useMemo(() => (catalog && catalog.subjects ? Object.entries(catalog.subjects).map(([id, s]) => ({ id, ...s })) : []), [catalog]);
  const topics = useMemo(() => {
    const s = subjects.find((x) => x.id === subjectId);
    return s ? (s.topics || []) : [];
  }, [subjects, subjectId]);

  const start = async () => {
    if (!subjectId) { setError('Pick a subject first.'); return; }
    setLoading(true); setError(''); setQuestions(null); setIdx(0); setPicked(null); setScore(0);
    let qs = null; let src = '';
    if (online) {
      try {
        const res = await practiceApi.queue(subjectId, topicId || undefined, count);
        qs = (res && (res.questions || res.queue)) || res;
        if (Array.isArray(qs) && qs.length) src = 'server queue (unseen-first)';
      } catch (_) {}
    }
    if (!qs || !qs.length) {
      qs = await localQueue(subjectId, topicId, count);
      src = qs.length ? 'offline pack / cache (unseen-first shuffle)' : '';
    }
    setLoading(false);
    if (!qs || !qs.length) { setError('No questions found for this selection yet. Download the questions pack in Profile → Offline packs, or pick another topic.'); return; }
    setQuestions(qs.map((q) => ({ ...q, subjectId: q.subjectId || subjectId, topicId: q.topicId || topicId })));
    setSource(src);
  };

  const current = questions && questions[idx];
  const pick = async (i) => {
    if (picked != null || !current) return;
    setPicked(i);
    const correct = getAnswerIndex(current) === i;
    if (correct) setScore((s) => s + 1);
    await recordAnswered(current.id, correct, current.subjectId || subjectId, current.topicId || topicId);
  };

  if (questions && current) {
    return (
      <ScrollView style={{ flex: 1, backgroundColor: colors.bg }} contentContainerStyle={styles.wrap}>
        <ScreenHeader title="Practice" subtitle={`${idx + 1} of ${questions.length} · Score ${score} · ${source}`} />
        <ProgressBar value={((idx + (picked != null ? 1 : 0)) / questions.length) * 100} />
        <Card style={{ marginTop: 14 }}>
          <QuestionCard question={current} picked={picked} onPick={pick} showResult={picked != null} indexLabel={`Question ${idx + 1}`} />
        </Card>
        {picked != null && (
          <View style={{ marginTop: 12 }}>
            {idx + 1 < questions.length ? (
              <PrimaryButton title="Next question" onPress={() => { setIdx(idx + 1); setPicked(null); }} />
            ) : (
              <>
                <Text style={styles.done}>Done! You scored {score}/{questions.length}.</Text>
                <PrimaryButton title="Practice again" onPress={() => setQuestions(null)} />
                <TouchableOpacity onPress={() => navigation.navigate('Main', { screen: 'Home' })} style={{ alignItems: 'center', padding: 12 }}><Text style={{ color: colors.primary, fontWeight: '700' }}>Back to Home</Text></TouchableOpacity>
              </>
            )}
          </View>
        )}
      </ScrollView>
    );
  }

  return (
    <ScrollView style={{ flex: 1, backgroundColor: colors.bg }} contentContainerStyle={styles.wrap}>
      <ScreenHeader title="Practice" subtitle={online ? 'Online: server queue, unseen-first. Offline: your downloaded pack.' : 'Offline: questions come from your pack / cache.'} />
      {!!error && <Text style={styles.error}>{error}</Text>}
      <Text style={styles.label}>Subject</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
        {subjects.map((s) => (<Chip key={s.id} label={s.name} selected={subjectId === s.id} onPress={() => { setSubjectId(s.id); setTopicId(null); }} />))}
      </View>
      {!!subjectId && (
        <>
          <Text style={styles.label}>Topic (optional — all topics if none picked)</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
            <Chip label="All topics" selected={!topicId} onPress={() => setTopicId(null)} />
            {topics.map((t) => (<Chip key={t.id} label={t.name} selected={topicId === t.id} onPress={() => setTopicId(t.id)} />))}
          </View>
        </>
      )}
      <Text style={styles.label}>How many?</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>{[5, 10, 20, 30].map((n) => (<Chip key={n} label={String(n)} selected={count === n} onPress={() => setCount(n)} />))}</View>
      {loading ? <ActivityIndicator color={colors.primary} style={{ marginTop: 24 }} /> : (
        <PrimaryButton title="Start practice" onPress={start} disabled={!subjectId || loading} loading={loading} style={{ marginTop: 16 }} />
      )}
      {!subjects.length && !loading && <EmptyState title="No subjects loaded" body="Connect once to load the catalog — it is cached afterwards for offline practice." />}
      {!!current === false && !!questions && <Text style={{ color: colors.muted }}>{getQuestionText && ''}</Text>}
    </ScrollView>
  );
}
const makeStyles = (colors) => StyleSheet.create({
  wrap: { padding: 20, paddingBottom: 36 },
  label: { color: colors.text, fontSize: 15, fontWeight: '800', marginTop: 16, marginBottom: 8 },
  error: { color: colors.danger, backgroundColor: colors.dangerSoft, borderRadius: 8, padding: 10, marginBottom: 10, fontSize: 13 },
  done: { color: colors.text, fontSize: 17, fontWeight: '800', textAlign: 'center', marginBottom: 12 },
});
