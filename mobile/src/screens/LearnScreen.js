import React, { useEffect, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { ActivityIndicator, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useScreenTheme } from '../theme';
import { Card, EmptyState, ProgressBar, ScreenHeader } from '../components';
import { catalogApi } from '../api';
import { getCachedCatalog, getProgress, saveCachedCatalog, subjectProgress } from '../storage';
import MarkdownText from '../components/MarkdownText';

export default function LearnScreen({ navigation, route }) {
  const { colors, styles } = useScreenTheme(makeStyles);
  const [catalog, setCatalog] = useState(null);
  const [progress, setProgress] = useState(null);
  const [selected, setSelected] = useState(route && route.params && route.params.subjectId ? route.params.subjectId : null);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    (async () => {
      const [cc, pp] = await Promise.all([getCachedCatalog(), getProgress()]);
      if (active && cc) setCatalog(cc);
      if (active && pp) setProgress(pp);
      try {
        const cat = await catalogApi.catalog();
        if (active && cat) { setCatalog(cat); await saveCachedCatalog(cat); }
      } catch (e) { if (active && !cc) setError('Catalog unavailable offline and not cached yet — connect once.'); }
    })();
    return () => { active = false; };
  }, []);
  useEffect(() => {
    if (route && route.params && route.params.subjectId) setSelected(route.params.subjectId);
  }, [route && route.params && route.params.subjectId]); // eslint-disable-line

  const subjects = catalog && catalog.subjects ? Object.entries(catalog.subjects).map(([id, s]) => ({ id, ...s })) : [];
  const current = subjects.find((s) => s.id === selected) || null;

  const openLesson = (topic) => navigation.navigate('Lesson', { subjectId: current.id, topicId: topic.id });
  const openPractice = (topic) => navigation.navigate('Practice', { subjectId: current.id, topicId: topic.id });

  return (
    <ScrollView style={{ flex: 1, backgroundColor: colors.bg }} contentContainerStyle={styles.wrap}>
      <ScreenHeader title="Learn" subtitle="Pick a subject, then a topic. Videos stream or play from your downloaded pack." />
      {!!error && <Text style={styles.error}>{error}</Text>}
      {!catalog && <ActivityIndicator color={colors.primary} style={{ marginTop: 30 }} />}

      {!current ? (
        <View>
          {subjects.map((s) => {
            const sp = progress ? subjectProgress(progress, s.id, s) : { done: 0, total: (s.topics || []).length, pct: 0 };
            return (
              <Card key={s.id} onPress={() => setSelected(s.id)} style={{ marginBottom: 10 }}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                  <View style={{ flex: 1 }}>
                    <Text style={{ color: colors.text, fontSize: 17, fontWeight: '800' }}>{s.name}</Text>
                    <Text style={{ color: colors.muted, fontSize: 12, marginTop: 2 }}>{(s.topics || []).length} topics · {sp.done} completed</Text>
                  </View>
                  <Text style={{ color: colors.primary, fontWeight: '800', fontSize: 16 }}>{sp.pct}%</Text>
                </View>
                <View style={{ marginTop: 8 }}><ProgressBar value={sp.pct} /></View>
              </Card>
            );
          })}
          {!!catalog && !subjects.length && <EmptyState title="No subjects yet" body="The catalog is empty on the server right now. Pull to refresh later, or check the Server URL in Profile." />}
        </View>
      ) : (
        <View>
          <TouchableOpacity onPress={() => setSelected(null)} style={{ marginBottom: 10, flexDirection: 'row', alignItems: 'center', gap: 6 }}><Ionicons name="arrow-back" size={16} color={colors.primary} /><Text style={{ color: colors.primary, fontWeight: '800' }}>All subjects</Text></TouchableOpacity>
          <Text style={{ color: colors.text, fontSize: 20, fontWeight: '800' }}>{current.name}</Text>
          <TouchableOpacity onPress={() => navigation.navigate('Mock', { subjectId: current.id })} style={[styles.mockBtn, { backgroundColor: colors.primary }]}>
            <Text style={{ color: colors.inverseText, fontWeight: '800' }}>Start a {current.name} mock <Ionicons name="arrow-forward" size={15} color={colors.inverseText} /></Text>
          </TouchableOpacity>
          {(current.topics || []).map((t, idx) => {
            const done = progress && progress.completedTopics && progress.completedTopics[t.id];
            const qCount = (t.questions || []).length;
            return (
              <Card key={t.id} style={{ marginBottom: 10 }}>
                <TouchableOpacity onPress={() => openLesson(t)}>
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                    <Text style={{ color: colors.text, fontSize: 16, fontWeight: '700', flex: 1 }}>{idx + 1}. {t.name}</Text>
                    <Text style={{ color: done ? colors.success : colors.muted, fontWeight: '800' }}>{done ? 'Done ✓' : `${t.minutes || ''} min`}</Text>
                  </View>
                  <Text style={{ color: colors.muted, fontSize: 12, marginTop: 3 }}>{qCount} questions · video{t.videoQuery ? ` · “${t.videoQuery}”` : ''}</Text>
                  {!!t.lesson && typeof t.lesson === 'string' && <View style={{ marginTop: 6 }}><MarkdownText text={t.lesson.slice(0, 140)} /></View>}
                </TouchableOpacity>
                <View style={{ flexDirection: 'row', gap: 10, marginTop: 10 }}>
                  <TouchableOpacity onPress={() => openLesson(t)}><Text style={{ color: colors.primary, fontWeight: '800' }}>Lesson <Ionicons name="arrow-forward" size={15} color={colors.primary} /></Text></TouchableOpacity>
                  <TouchableOpacity onPress={() => openPractice(t)}><Text style={{ color: colors.accent, fontWeight: '800' }}>Practice</Text></TouchableOpacity>
                  <TouchableOpacity onPress={() => navigation.navigate('Mock', { subjectId: current.id, topicId: t.id })}><Text style={{ color: colors.amberStrong, fontWeight: '800' }}>Mock</Text></TouchableOpacity>
                </View>
              </Card>
            );
          })}
          {!(current.topics || []).length && <EmptyState title="No topics yet" body="This subject has no topics in the catalog yet." />}
        </View>
      )}
    </ScrollView>
  );
}
const makeStyles = (colors) => StyleSheet.create({
  wrap: { padding: 20, paddingBottom: 36 },
  error: { color: colors.danger, backgroundColor: colors.dangerSoft, borderRadius: 8, padding: 10, marginBottom: 12, fontSize: 13 },
  mockBtn: { borderRadius: 12, paddingVertical: 12, alignItems: 'center', marginVertical: 12 },
});
