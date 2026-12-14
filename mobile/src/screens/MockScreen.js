import React, { useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { ActivityIndicator, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useScreenTheme } from '../theme';
import { AppContext } from '../context';
import { Card, Chip, EmptyState, GhostButton, PrimaryButton, QuestionCard, ScreenHeader } from '../components';
import MarkdownText from '../components/MarkdownText';
import { catalogApi, practiceApi } from '../api';
import { getCachedCatalog, recordAnswered, recordAssignmentDone, saveCachedCatalog } from '../storage';
import { localQueue } from '../offline';
import { getAnswerIndex, getQuestionText } from '../utils';

// Total time is chosen per mock: count × seconds-per-question (see setup).

function fmt(sec) {
  const m = Math.floor(sec / 60); const s = sec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export default function MockScreen({ navigation, route }) {
  const { colors, styles } = useScreenTheme(makeStyles);
  const { online } = useContext(AppContext);
  const params = route.params || {};
  const [catalog, setCatalog] = useState(null);
  const [subjectId, setSubjectId] = useState(params.subjectId || null);
  const [topicId, setTopicId] = useState(params.topicId || null);
  const [count, setCount] = useState(20);
  const [secPerQ, setSecPerQ] = useState(60);
  const totalSeconds = count * secPerQ;
  const [questions, setQuestions] = useState(null);
  const [answers, setAnswers] = useState({});
  const [current, setCurrent] = useState(0);
  const [startedAt, setStartedAt] = useState(null);
  const [elapsed, setElapsed] = useState(0);
  const [submitted, setSubmitted] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const timerRef = useRef(null);

  useEffect(() => {
    let active = true;
    (async () => {
      const cc = await getCachedCatalog();
      if (active && cc) setCatalog(cc);
      try { const cat = await catalogApi.catalog(); if (active && cat) { setCatalog(cat); await saveCachedCatalog(cat); } } catch (_) {}
    })();
    return () => { active = false; clearInterval(timerRef.current); };
  }, []);

  useEffect(() => {
    if (!startedAt || submitted) return undefined;
    timerRef.current = setInterval(() => setElapsed(Math.floor((Date.now() - startedAt) / 1000)), 500);
    return () => clearInterval(timerRef.current);
  }, [startedAt, submitted]);

  const subjects = useMemo(() => (catalog && catalog.subjects ? Object.entries(catalog.subjects).map(([id, s]) => ({ id, ...s })) : []), [catalog]);
  const topics = useMemo(() => { const s = subjects.find((x) => x.id === subjectId); return s ? (s.topics || []) : []; }, [subjects, subjectId]);
  const left = Math.max(0, totalSeconds - elapsed);

  const start = async () => {
    if (!subjectId) { setError('Pick a subject for this mock.'); return; }
    setLoading(true); setError('');
    let qs = null;
    if (online) {
      try { const res = await practiceApi.queue(subjectId, topicId || undefined, count); qs = (res && (res.questions || res.queue)) || res; } catch (_) {}
    }
    if (!qs || !qs.length) qs = await localQueue(subjectId, topicId, count);
    setLoading(false);
    if (!qs || !qs.length) { setError('No questions available for this mock yet. Download the questions pack in Profile, or try another subject.'); return; }
    setQuestions(qs.slice(0, count).map((q) => ({ ...q, subjectId: q.subjectId || subjectId, topicId: q.topicId || topicId })));
    setAnswers({}); setCurrent(0); setSubmitted(false); setElapsed(0); setStartedAt(Date.now());
  };

  const submit = async () => {
    if (!questions) return;
    for (let i = 0; i < questions.length; i += 1) {
      if (answers[i] != null) await recordAnswered(questions[i].id, getAnswerIndex(questions[i]) === answers[i], questions[i].subjectId, questions[i].topicId);
    }
    if (params.assignmentId || params.asgId) await recordAssignmentDone(params.assignmentId || params.asgId);
    setSubmitted(true);
  };

  useEffect(() => { if (startedAt && !submitted && elapsed >= totalSeconds) submit(); }, [elapsed, startedAt, submitted, totalSeconds]); // eslint-disable-line

  if (questions && !submitted) {
    const q = questions[current];
    return (
      <ScrollView style={{ flex: 1, backgroundColor: colors.bg }} contentContainerStyle={styles.wrap}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
          <TouchableOpacity onPress={() => navigation.goBack()} style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}><Ionicons name="arrow-back" size={17} color={colors.primary} /><Text style={{ color: colors.primary, fontWeight: '800' }}>Exit mock</Text></TouchableOpacity>
          <Text style={[styles.timer, { color: left < 120 ? colors.danger : colors.primary }]}>{fmt(left)}</Text>
        </View>
        <Text style={{ color: colors.muted, fontSize: 12, marginTop: 4 }}>{subjects.find((s) => s.id === subjectId)?.name || subjectId} mock · {Object.keys(answers).length}/{questions.length} answered</Text>
        <Card style={{ marginTop: 12 }}>
          <QuestionCard question={q} picked={answers[current] != null ? answers[current] : null} showResult={false} indexLabel={`Question ${current + 1} of ${questions.length}`}
            onPick={(i) => setAnswers((a) => ({ ...a, [current]: i }))} />
        </Card>
        <Text style={[styles.label, { marginTop: 14 }]}>Navigator</Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {questions.map((qq, i) => (
            <TouchableOpacity key={i} onPress={() => setCurrent(i)} style={[styles.navCell, { borderColor: i === current ? colors.primary : colors.line, backgroundColor: answers[i] != null ? colors.tealSoft : colors.surface }]}>
              <Text style={{ color: colors.text, fontWeight: '800' }}>{i + 1}</Text>
            </TouchableOpacity>
          ))}
        </View>
        <View style={{ flexDirection: 'row', gap: 10, marginTop: 16 }}>
          <View style={{ flex: 1 }}><GhostButton title="Previous" disabled={current === 0} onPress={() => setCurrent(current - 1)} /></View>
          <View style={{ flex: 1 }}>
            {current + 1 < questions.length
              ? <PrimaryButton title="Next" onPress={() => setCurrent(current + 1)} />
              : <PrimaryButton title="Submit mock" onPress={submit} />}
          </View>
        </View>
        {current + 1 < questions.length && (
          <TouchableOpacity onPress={submit} style={{ alignItems: 'center', padding: 14 }}><Text style={{ color: colors.danger, fontWeight: '700' }}>Submit now ({Object.keys(answers).length} answered)</Text></TouchableOpacity>
        )}
      </ScrollView>
    );
  }

  if (questions && submitted) {
    const correctCount = questions.filter((q, i) => answers[i] != null && getAnswerIndex(q) === answers[i]).length;
    return (
      <ScrollView style={{ flex: 1, backgroundColor: colors.bg }} contentContainerStyle={styles.wrap}>
        <ScreenHeader title="Mock submitted" subtitle={`Score ${correctCount}/${questions.length} · time ${fmt(elapsed)}${params.assignmentId || params.asgId ? ' · assignment recorded ✓' : ''}`} />
        {questions.map((q, i) => {
          const ok = answers[i] != null && getAnswerIndex(q) === answers[i];
          return (
            <Card key={i} style={{ marginBottom: 10 }}>
              <Text style={{ color: ok ? colors.success : colors.danger, fontWeight: '800', fontSize: 12 }}>{ok ? 'CORRECT ✓' : answers[i] == null ? 'UNANSWERED' : 'WRONG ✕'} · Q{i + 1}</Text>
              <Text style={{ color: colors.text, fontWeight: '700', marginTop: 4 }}>{getQuestionText(q)}</Text>
              {!!q.explanation && <View style={{ marginTop: 6 }}><MarkdownText text={String(q.explanation)} /></View>}
              <TouchableOpacity onPress={() => navigation.navigate('Chat', { mode: 'ai', subjectId, topicId: q.topicId || topicId, contextQuestionId: q.id })} style={{ marginTop: 8 }}>
                <Text style={{ color: colors.primary, fontWeight: '700' }}>Report / ask AI about this question <Ionicons name="arrow-forward" size={15} color={colors.primary} /></Text>
              </TouchableOpacity>
            </Card>
          );
        })}
        <PrimaryButton title="New mock" onPress={() => { setQuestions(null); setStartedAt(null); }} />
        <View style={{ height: 24 }} />
      </ScrollView>
    );
  }

  return (
    <ScrollView style={{ flex: 1, backgroundColor: colors.bg }} contentContainerStyle={styles.wrap}>
      <TouchableOpacity onPress={() => navigation.canGoBack() && navigation.goBack()} style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 8 }}><Ionicons name="arrow-back" size={17} color={colors.primary} /><Text style={{ color: colors.primary, fontWeight: '800' }}>Back</Text></TouchableOpacity>
      <ScreenHeader title="Mock exam" subtitle={`${count} questions · ${Math.round(totalSeconds / 60)} minutes · navigator included. Works offline from packs.`} />
      {!!error && <Text style={styles.error}>{error}</Text>}
      <Text style={styles.label}>Subject</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>{subjects.map((s) => (<Chip key={s.id} label={s.name} selected={subjectId === s.id} onPress={() => { setSubjectId(s.id); setTopicId(null); }} />))}</View>
      {!!subjectId && (
        <>
          <Text style={styles.label}>Topic (optional — all topics if none picked)</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
            <Chip label="All topics" selected={!topicId} onPress={() => setTopicId(null)} />
            {topics.map((t) => (<Chip key={t.id} label={t.name} selected={topicId === t.id} onPress={() => setTopicId(t.id)} />))}
          </View>
        </>
      )}
      <Text style={styles.label}>Questions</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>{[10, 20, 30, 50, 100].map((n) => (<Chip key={n} label={String(n)} selected={count === n} onPress={() => setCount(n)} />))}</View>
      <Text style={styles.label}>Time per question</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>{[{ v: 30, label: '30s' }, { v: 60, label: '1 min' }, { v: 90, label: '1.5 min' }, { v: 120, label: '2 min' }].map((o) => (<Chip key={o.v} label={o.label} selected={secPerQ === o.v} onPress={() => setSecPerQ(o.v)} />))}</View>
      {!subjects.length && <EmptyState title="Loading subjects…" body="If this stays empty, connect once to load the catalog." />}
      {loading ? <ActivityIndicator color={colors.primary} style={{ marginTop: 24 }} /> : <PrimaryButton title={`Start ${count}-question mock`} onPress={start} style={{ marginTop: 16 }} />}
    </ScrollView>
  );
}
const makeStyles = (colors) => StyleSheet.create({
  wrap: { padding: 20, paddingBottom: 36 },
  label: { color: colors.text, fontSize: 15, fontWeight: '800', marginBottom: 8 },
  error: { color: colors.danger, backgroundColor: colors.dangerSoft, borderRadius: 8, padding: 10, marginBottom: 10, fontSize: 13 },
  timer: { fontSize: 20, fontWeight: '800', fontVariant: ['tabular-nums'] },
  navCell: { width: 42, height: 42, borderRadius: 10, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
});
