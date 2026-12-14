import React, { useCallback, useContext, useEffect, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { ActivityIndicator, RefreshControl, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { useScreenTheme } from '../theme';
import { AppContext } from '../context';
import { Card, EmptyState, Field, GhostButton, PrimaryButton, ScreenHeader } from '../components';
import { meApi } from '../api';
import { getProgress, getStudentMode } from '../storage';
import MarkdownText from '../components/MarkdownText';

function asList(res, key) {
  if (Array.isArray(res)) return res;
  if (res && Array.isArray(res[key])) return res[key];
  if (res && res.data && Array.isArray(res.data[key])) return res.data[key];
  return [];
}

export default function ClassesScreen({ navigation }) {
  const { colors, styles } = useScreenTheme(makeStyles);
  const { online } = useContext(AppContext);
  const [classes, setClasses] = useState([]);
  const [assignments, setAssignments] = useState([]);
  const [code, setCode] = useState('');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [progress, setProgress] = useState(null);
  const [studentMode, setStudentMode] = useState(false);

  const load = useCallback(async () => {
    setError('');
    const [pp, sm] = await Promise.all([getProgress(), getStudentMode()]);
    setProgress(pp); setStudentMode(sm);
    try {
      const [c, a] = await Promise.all([meApi.classes(), meApi.assignments()]);
      setClasses(asList(c, 'classes'));
      setAssignments(asList(a, 'assignments'));
    } catch (e) {
      setError(e.isOffline ? 'Offline — classes and assignments load when you reconnect.' : (e.message || 'Could not load your classes.'));
    }
    setLoading(false);
  }, []);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  const join = async () => {
    setError(''); setNotice('');
    if (!code.trim()) { setError('Enter a class code.'); return; }
    try {
      await meApi.joinClass(code.trim().toUpperCase());
      setNotice('Joined! Your class and its assignments are below.');
      setCode('');
      await load();
    } catch (e) { setError(e.isOffline ? 'You are offline — joining needs internet.' : (e.message || 'Could not join that class. Check the code.')); }
  };

  const startAssignment = (a) => {
    const type = String(a.type || a.kind || 'lesson').toLowerCase();
    const subjectId = a.subjectId || a.subject_id;
    const topicId = a.topicId || a.topic_id;
    const assignmentId = a.id || a.assignmentId;
    if (type.includes('mock') || type.includes('exam') || type.includes('test')) {
      navigation.navigate('Mock', { subjectId, topicId, assignmentId });
    } else if (type.includes('practice') || type.includes('quiz')) {
      navigation.navigate('Main', { screen: 'Practice', params: { subjectId, topicId, assignmentId } });
    } else {
      navigation.navigate('Lesson', { subjectId, topicId, assignmentId });
    }
  };

  const onRefresh = async () => { setRefreshing(true); await load(); setRefreshing(false); };

  return (
    <ScrollView style={{ flex: 1, backgroundColor: colors.bg }} contentContainerStyle={styles.wrap} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.primary} />}>
      <TouchableOpacity onPress={() => navigation.goBack()} style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 8 }}><Ionicons name="arrow-back" size={17} color={colors.primary} /><Text style={{ color: colors.primary, fontWeight: '800' }}>Back</Text></TouchableOpacity>
      <ScreenHeader title="My classes" subtitle="Join with a code from your teacher, then work through assignments." />
      {!!error && <Text style={styles.error}>{error}</Text>}
      {!!notice && <Text style={styles.notice}>{notice}</Text>}
      {loading && <ActivityIndicator color={colors.primary} style={{ marginVertical: 20 }} />}

      <Card style={{ marginBottom: 14 }}>
        <Text style={{ color: colors.text, fontWeight: '800', fontSize: 16 }}>Join a class</Text>
        <Text style={{ color: colors.muted, fontSize: 13, marginVertical: 6 }}>Enter the code your teacher shared (e.g. SCIPREP-4821).</Text>
        <Field value={code} onChangeText={setCode} placeholder="Class code" autoCapitalize="characters" />
        <PrimaryButton title="Join class" onPress={join} disabled={!online} />
        {!online && <Text style={{ color: colors.amberStrong, fontSize: 12, marginTop: 6 }}>Joining needs internet.</Text>}
      </Card>

      <Text style={styles.h}>Your classes</Text>
      {!classes.length && !loading && <EmptyState title="Not in a class yet" body="Join with a code above, or ask your teacher for one." />}
      {classes.map((c) => (
        <Card key={c.id || c.code} style={{ marginBottom: 10 }}>
          <Text style={{ color: colors.text, fontSize: 16, fontWeight: '800' }}>{c.name || c.title || 'Class'}</Text>
          <Text style={{ color: colors.muted, fontSize: 12, marginTop: 3 }}>{c.teacherName || c.teacher || ''}{c.code ? ` · Code ${c.code}` : ''}{c.subjectId ? ` · ${c.subjectId}` : ''}</Text>
          {!!c.description && <View style={{ marginTop: 4 }}><MarkdownText text={String(c.description)} /></View>}
          {!studentMode && <Text style={{ color: colors.faint, fontSize: 11, marginTop: 6 }}>Staff view: class management happens on the web dashboard; this app is the student view.</Text>}
        </Card>
      ))}

      <Text style={styles.h}>Assignments</Text>
      {!assignments.length && !loading && <EmptyState title="No assignments" body="Assignments from your classes will appear here. Tap Start and SciencePrep records it when you finish." />}
      {assignments.map((a) => {
        const done = progress && progress.assignmentDone && progress.assignmentDone[a.id || a.assignmentId];
        return (
          <Card key={a.id || a.assignmentId} style={{ marginBottom: 10 }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
              <Text style={{ color: colors.text, fontWeight: '800', flex: 1 }}>{a.title || a.name || 'Assignment'}</Text>
              <Text style={{ color: done ? colors.success : colors.amberStrong, fontWeight: '800', fontSize: 12 }}>{done ? 'DONE ✓' : 'TO DO'}</Text>
            </View>
            <Text style={{ color: colors.muted, fontSize: 12, marginTop: 3 }}>{a.type || a.kind || 'Lesson'} · {a.subjectId || ''} {a.topicId ? `· ${a.topicId}` : ''}{a.dueAt || a.dueDate ? ` · Due ${String(a.dueAt || a.dueDate).slice(0, 10)}` : ''}</Text>
            {!!a.instructions && <View style={{ marginTop: 4 }}><MarkdownText text={String(a.instructions)} /></View>}
            <View style={{ marginTop: 10 }}><GhostButton title={done ? 'Redo assignment' : 'Start assignment'} onPress={() => startAssignment(a)} /></View>
          </Card>
        );
      })}
    </ScrollView>
  );
}
const makeStyles = (colors) => StyleSheet.create({
  wrap: { padding: 20, paddingBottom: 36 },
  h: { color: colors.text, fontSize: 17, fontWeight: '800', marginTop: 14, marginBottom: 10 },
  error: { color: colors.danger, backgroundColor: colors.dangerSoft, borderRadius: 8, padding: 10, marginBottom: 10, fontSize: 13 },
  notice: { color: colors.successDeep, backgroundColor: colors.successSoft, borderRadius: 8, padding: 10, marginBottom: 10, fontSize: 13 },
});
