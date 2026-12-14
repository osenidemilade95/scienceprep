import React, { useContext, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Image, KeyboardAvoidingView, Linking, Platform, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { useScreenTheme } from '../theme';
import { AppContext } from '../context';
import { AiNote, Card, EmptyState, GhostButton, PrimaryButton, ScreenHeader } from '../components';
import MarkdownText from '../components/MarkdownText';
import { Video, ResizeMode, Audio } from 'expo-av';
let SvgXml = null;
try { SvgXml = require('react-native-svg').SvgXml; } catch (_) {}
import { chatApi, assetUrl, videoUrl, posterUrl, getToken, peekBaseUrl, meApi } from '../api';
import { getCachedCatalog } from '../storage';
import * as ImagePicker from 'expo-image-picker';
import * as DocumentPicker from 'expo-document-picker';
import * as FileSystem from 'expo-file-system';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { localVideoUri } from '../offline';

function messagesOf(thread) {
  if (!thread) return [];
  const m = thread.messages || thread.thread?.messages || [];
  return Array.isArray(m) ? m : [];
}
function bodyOf(msg) { return msg.body || msg.text || msg.content || ''; }
function senderOf(msg) { return msg.senderRole || msg.role || (msg.sender && msg.sender.id ? 'other' : 'user'); }

function splitQuiz(body) {
  const m = String(body || '').match(/```quiz\s*([\s\S]*?)```/);
  if (!m) return { text: body || '', quiz: null };
  try {
    const q = JSON.parse(m[1].trim());
    if (q && q.q && Array.isArray(q.options) && q.options.length) {
      return { text: (String(body).slice(0, m.index) + String(body).slice(m.index + m[0].length)).trim(), quiz: q };
    }
  } catch (_) {}
  return { text: body || '', quiz: null };
}

function splitDiagram(body) {
  const m = String(body || '').match(/```svg\s*([\s\S]*?)```/);
  if (!m) return { text: body || '', svg: null };
  const svg = m[1].trim();
  if (!svg.startsWith('<svg')) return { text: body || '', svg: null };
  return { text: (String(body).slice(0, m.index) + String(body).slice(m.index + m[0].length)).trim(), svg };
}

function DiagramCard({ svg }) {
  if (!SvgXml) return null;
  return (
    <View style={{ marginTop: 10, borderWidth: 1, borderColor: '#CBD5E1', borderRadius: 12, padding: 10, backgroundColor: '#FFFFFF' }}>
      <SvgXml xml={svg} width="100%" height={180} />
    </View>
  );
}

function QuizCard({ quiz, colors }) {
  const [pickedQ, setPickedQ] = useState(null);
  const answer = typeof quiz.answer === 'number' ? quiz.answer : 0;
  return (
    <View style={{ marginTop: 10, borderWidth: 1, borderRadius: 12, padding: 12, backgroundColor: 'rgba(255,255,255,0.65)' }}>
      <Text style={{ color: colors.text, fontWeight: '800', fontSize: 13, marginBottom: 8 }}>{quiz.q}</Text>
      {quiz.options.map((op, i) => {
        const isPicked = pickedQ === i;
        const isRight = pickedQ != null && i === answer;
        const isWrongPick = isPicked && i !== answer;
        return (
          <TouchableOpacity key={i} onPress={() => { if (pickedQ == null) setPickedQ(i); }} style={{ borderWidth: 1, borderRadius: 10, padding: 9, marginBottom: 6, borderColor: isRight ? '#16A34A' : isWrongPick ? '#DC2626' : colors.line, backgroundColor: isRight ? '#DCFCE7' : isWrongPick ? '#FEE2E2' : '#FFFFFF' }}>
            <Text style={{ color: colors.text, fontSize: 13 }}>{'ABCD'[i] || (i + 1)}. {op}{isRight ? ' ✓' : isWrongPick ? ' ✕' : ''}</Text>
          </TouchableOpacity>
        );
      })}
      {pickedQ != null && !!quiz.explain && <Text style={{ color: colors.muted, fontSize: 12, marginTop: 4 }}>{quiz.explain}</Text>}
    </View>
  );
}

class BubbleGuard extends React.Component {
  state = { err: null };
  static getDerivedStateFromError(err) { return { err }; }
  render() {
    if (this.state.err) return <Text style={{ color: '#6B7A70', fontSize: 12 }}>This message could not be displayed.</Text>;
    return this.props.children;
  }
}

export default function ChatScreen({ navigation, route }) {
  const { colors, styles } = useScreenTheme(makeStyles);
  const { online, user } = useContext(AppContext);
  const params = route.params || {};
  const [view, setView] = useState('threads'); // threads | thread | teachers
  const [threads, setThreads] = useState([]);
  const [teachers, setTeachers] = useState([]);
  const [thread, setThread] = useState(null);
  const [mode, setMode] = useState(params.mode || 'ai');
  const [teacherId, setTeacherId] = useState(params.teacherId || null);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [aiError, setAiError] = useState('');
  const [videoUri, setVideoUri] = useState(null);
  const [showVideo, setShowVideo] = useState(false);
  const [tutorModel, setTutorModel] = useState('openai/gpt-oss-120b');
  const [tutorModels, setTutorModels] = useState([
    { id: 'openai/gpt-oss-120b', label: 'GPT-OSS 120B' },
    { id: 'openai/gpt-oss-20b', label: 'GPT-OSS 20B' },
    { id: 'qwen/qwen3.8-27b', label: 'Qwen 3.8 27B' },
    { id: 'allam-2-7b', label: 'Allam 2 7B' },
  ]);
  const [showModels, setShowModels] = useState(false);
  const [pendingAtt, setPendingAtt] = useState(null);
  const [showAttach, setShowAttach] = useState(false);
  const [tokenStr, setTokenStr] = useState('');
  const [streamBubble, setStreamBubble] = useState(null);
  const [expandedThinking, setExpandedThinking] = useState({});
  const nearBottomRef = useRef(true);
  const justSentRef = useRef(false);
  const [catalogNames, setCatalogNames] = useState({});
  const scrollRef = useRef(null);
  const subjectId = params.subjectId || null;
  const topicId = params.topicId || null;
  const contextQuestionId = params.contextQuestionId || null;

  const loadThreads = async () => {
    try { const r = await chatApi.threads(); setThreads((r && (r.threads || r)) || []); } catch (_) {}
  };
  const loadTeachers = async () => {
    try { const r = await chatApi.teachers(); setTeachers((r && (r.teachers || r)) || []); } catch (_) {}
  };
  useEffect(() => {
    (async () => {
      try { const tok = await getToken(); if (tok) setTokenStr(tok); } catch (_) {}
      try {
        const r = await chatApi.aiModels();
        const list = (r && r.models) || [];
        if (list.length) setTutorModels(list);
        const storedModel = await AsyncStorage.getItem('scienceprep_tutor_model_v1').catch(() => null);
        const initial = (storedModel && list.some((x) => x.id === storedModel)) ? storedModel : ((r && r.current) || (list[0] && list[0].id) || 'openai/gpt-oss-120b');
        setTutorModel(initial);
      } catch (_) {
        try { const sm = await AsyncStorage.getItem('scienceprep_tutor_model_v1'); if (sm) setTutorModel(sm); } catch (_) {}
      }
    })();
  }, []);
  useEffect(() => {
    loadThreads(); loadTeachers();
    (async () => {
      const cat = await getCachedCatalog();
      if (cat && cat.subjects) {
        const names = {};
        Object.entries(cat.subjects).forEach(([id, s]) => { names[id] = s.name; (s.topics || []).forEach((t) => { names[t.id] = t.name; }); });
        setCatalogNames(names);
      }
    })();
    // Deep-linked straight into a new AI chat for a topic/question:
    if (params.mode === 'ai' && (subjectId || topicId || contextQuestionId)) {
      createThread('ai', null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const createThread = async (m, tid, fresh) => {
    if (!online) { setError('Chat needs internet. Lessons and packs still work offline.'); return; }
    setError(''); setMode(m); if (tid) setTeacherId(tid);
    try {
      const created = await chatApi.createThread({ mode: m, teacherId: tid || undefined, subjectId: subjectId || undefined, topicId: topicId || undefined, fresh: fresh || undefined });
      const th = (created && (created.thread || created)) || created;
      setThread(th); setAiError('');
      setView('thread');
      if (th && th.id) {
        try { const full = await chatApi.thread(th.id); setThread((full && (full.thread || full)) || th); } catch (_) {}
      }
      loadThreads();
    } catch (e) { setError(e.message || 'Could not start this chat.'); }
  };

  const openThread = async (th) => {
    nearBottomRef.current = true;
    setThread(th); setView('thread'); setAiError('');
    setMode(th.mode || 'ai'); setTeacherId(th.teacherId || null);
    try { const full = await chatApi.thread(th.id); setThread((full && (full.thread || full)) || th); } catch (_) {}
  };

  const setAttachment = (name, mime, dataUrl, size, localUri) => {
    setPendingAtt({ name: name || 'attachment', mime: mime || 'application/octet-stream', dataUrl, size: size || 0, localUri: localUri || null });
    setShowAttach(false); setError('');
  };
  const pickPhoto = async (fromCamera) => {
    try {
      const perm = fromCamera ? await ImagePicker.requestCameraPermissionsAsync() : await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!perm.granted) { setError('Permission denied — allow photo access to attach a picture.'); return; }
      const res = fromCamera
        ? await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], base64: true, quality: 0.7 })
        : await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], base64: true, quality: 0.7 });
      if (res.canceled || !res.assets || !res.assets[0]) return;
      const a = res.assets[0];
      if (a.fileSize && a.fileSize > 4 * 1024 * 1024) { setError('That picture is larger than 4 MB — please choose a smaller one.'); return; }
      setAttachment(a.fileName || 'photo.jpg', a.mimeType || 'image/jpeg', 'data:' + (a.mimeType || 'image/jpeg') + ';base64,' + a.base64, a.fileSize || 0, a.uri);
    } catch (_) { setError('Could not attach that picture.'); }
  };
  const pickVideo = async () => {
    try {
      const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!perm.granted) { setError('Permission denied — allow photo access to attach a video.'); return; }
      const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['videos'], base64: true, quality: 0.7 });
      if (res.canceled || !res.assets || !res.assets[0]) return;
      const a = res.assets[0];
      if (a.fileSize && a.fileSize > 8 * 1024 * 1024) { setError('That video is larger than 8 MB — please choose a shorter one.'); return; }
      setAttachment(a.fileName || 'video.mp4', a.mimeType || 'video/mp4', 'data:' + (a.mimeType || 'video/mp4') + ';base64,' + a.base64, a.fileSize || 0, a.uri);
    } catch (_) { setError('Could not attach that video.'); }
  };
  const pickDocument = async () => {
    try {
      const res = await DocumentPicker.getDocumentAsync({ type: ['application/pdf', 'text/plain', 'text/markdown', 'text/csv', 'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'], copyToCacheDirectory: true, multiple: false });
      if (!res || res.canceled || !res.assets || !res.assets[0]) return;
      const a = res.assets[0];
      if (a.size && a.size > 4 * 1024 * 1024) { setError('That file is larger than 4 MB.'); return; }
      const b64 = await FileSystem.readAsStringAsync(a.uri, { encoding: FileSystem.EncodingType.Base64 });
      setAttachment(a.name || 'document', a.mimeType || 'application/pdf', 'data:' + (a.mimeType || 'application/pdf') + ';base64,' + b64, a.size || 0, a.uri);
    } catch (_) { setError('Could not attach that file.'); }
  };

  const [speakingId, setSpeakingId] = useState(null);
  const soundRef = useRef(null);
  const recordingRef = useRef(null);
  const [isRecording, setIsRecording] = useState(false);
  const speakMessage = async (m) => {
    try {
      if (speakingId === m.id) {
        if (soundRef.current) { await soundRef.current.stopAsync().catch(() => {}); await soundRef.current.unloadAsync().catch(() => {}); soundRef.current = null; }
        setSpeakingId(null);
        return;
      }
      if (soundRef.current) { await soundRef.current.stopAsync().catch(() => {}); await soundRef.current.unloadAsync().catch(() => {}); soundRef.current = null; }
      const clean = splitDiagram(splitQuiz(String(m.body || '')).text).text.replace(/\*\*/g, '').slice(0, 800);
      if (!clean) return;
      setSpeakingId(m.id);
      const r = await meApi.speak(clean);
      const dataUrl = (r && r.audio) || '';
      if (!dataUrl) { setSpeakingId(null); return; }
      const fileUri = FileSystem.cacheDirectory + 'tutor-voice.mp3';
      await FileSystem.writeAsStringAsync(fileUri, dataUrl.split(',')[1] || '', { encoding: FileSystem.EncodingType.Base64 });
      const created = await Audio.Sound.createAsync({ uri: fileUri }, { shouldPlay: true });
      soundRef.current = created.sound;
      created.sound.setOnPlaybackStatusUpdate((st) => { if (st.isLoaded && st.didJustFinish) { setSpeakingId(null); soundRef.current = null; } });
    } catch (_) { setSpeakingId(null); }
  };
  const toggleVoiceInput = async () => {
    try {
      if (isRecording) {
        const rec = recordingRef.current;
        recordingRef.current = null;
        setIsRecording(false);
        if (!rec) return;
        await rec.stopAndUnloadAsync().catch(() => {});
        const uri = rec.getURI();
        if (!uri) return;
        const info = await FileSystem.getInfoAsync(uri);
        if (!info.exists || !info.size) return;
        const b64 = await FileSystem.readAsStringAsync(uri, { encoding: FileSystem.EncodingType.Base64 });
        const r = await meApi.transcribe({ name: 'voice.m4a', mime: 'audio/mp4', dataUrl: 'data:audio/mp4;base64,' + b64 });
        const txt = (r && r.text) || '';
        if (txt) setInput((prev) => (prev ? prev + ' ' : '') + txt);
        else setError('Could not hear that clearly — please try again.');
        return;
      }
      const perm = await Audio.requestPermissionsAsync();
      if (!perm.granted) { setError('Permission denied — allow microphone access for voice questions.'); return; }
      await Audio.setAudioModeAsync({ allowsRecordingIOS: true, playsInSilentModeIOS: true });
      const rec = new Audio.Recording();
      await rec.prepareToRecordAsync(Audio.RecordingOptionsPresets.HIGH_QUALITY);
      await rec.startAsync();
      recordingRef.current = rec;
      setIsRecording(true);
    } catch (_) { recordingRef.current = null; setIsRecording(false); setError('Voice input failed — please type instead.'); }
  };

  const sendAiStream = (payload) => new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    const base = peekBaseUrl().replace(/\/+$/, '');
    xhr.open('POST', base + '/api/chat/threads/' + encodeURIComponent(thread.id) + '/stream');
    if (tokenStr) xhr.setRequestHeader('Authorization', 'Bearer ' + tokenStr);
    xhr.setRequestHeader('Content-Type', 'application/json');
    xhr.timeout = 320000;
    let lastIdx = 0; let buf = ''; let sawEvent = false; let finalThread = null; let streamErr = null;
    const handleEvent = (ev) => {
      sawEvent = true;
      if (ev.type === 'thinking') setStreamBubble((s) => ({ ...(s || { thinking: '', body: '', research: [] }), thinking: (s ? s.thinking : '') + (ev.text || '') }));
      else if (ev.type === 'delta') setStreamBubble((s) => ({ ...(s || { thinking: '', body: '', research: [] }), body: (s ? s.body : '') + (ev.text || '') }));
      else if (ev.type === 'research') setStreamBubble((s) => ({ ...(s || { thinking: '', body: '', research: [] }), research: [...(s ? s.research : []), ev.text || 'Researching…'] }));
      else if (ev.type === 'screenshot') setStreamBubble((s) => ({ ...(s || { thinking: '', body: '', research: [] }), research: [...(s ? s.research : []), 'Captured a source screenshot'] }));
      else if (ev.type === 'done') finalThread = ev.thread;
      else if (ev.type === 'error') streamErr = ev.message || 'AI reply failed.';
    };
    xhr.onreadystatechange = () => {
      if (xhr.readyState === 3 || xhr.readyState === 4) {
        const all = xhr.responseText || '';
        buf += all.slice(lastIdx);
        lastIdx = all.length;
        let i;
        while ((i = buf.indexOf('\n')) >= 0) {
          const line = buf.slice(0, i).trim();
          buf = buf.slice(i + 1);
          if (line.startsWith('data:')) { try { handleEvent(JSON.parse(line.slice(5).trim())); } catch (_) {} }
        }
      }
      if (xhr.readyState === 4) {
        if (finalThread) resolve(finalThread);
        else if (streamErr) reject(Object.assign(new Error(streamErr), { streamHandled: true }));
        else reject(Object.assign(new Error('AI reply failed.'), { streamHandled: sawEvent }));
      }
    };
    xhr.onerror = () => { if (!sawEvent) reject(Object.assign(new Error('stream-unavailable'), { streamHandled: false })); };
    xhr.send(JSON.stringify(payload));
  });

  const send = async () => {
    const body = input.trim();
    const att = pendingAtt;
    if ((!body && !att) || !thread || !thread.id || sending) return;
    if (!online) { setError('You are offline — messages will send when you reconnect.'); return; }
    setInput(''); setSending(true); setError(''); setAiError('');
    const optimistic = { id: `local-${Date.now()}`, body, senderRole: 'user', role: 'user', createdAt: new Date().toISOString(), attachment: att ? { id: 'local', name: att.name, mime: att.mime, size: att.size, localUri: att.localUri, kind: (att.mime || '').startsWith('image/') ? 'image' : (att.mime || '').startsWith('video/') ? 'video' : 'doc' } : null };
    justSentRef.current = true;
    setThread((t) => ({ ...t, messages: [...messagesOf(t), optimistic] }));
    try {
      const payload = { body, contextQuestionId: contextQuestionId || undefined, aiMode: mode === 'ai' ? 'tutor' : undefined, aiModel: mode === 'ai' ? (tutorModel || undefined) : undefined, attachment: att ? { name: att.name, mime: att.mime, dataUrl: att.dataUrl } : undefined };
      if (thread.mode === 'ai') {
        try {
          setStreamBubble({ thinking: '', body: '', research: [] });
          const th = await sendAiStream(payload);
          setStreamBubble(null);
          if (att) setPendingAtt(null);
          setThread((prev) => ({ ...prev, ...th, messages: messagesOf(th) }));
          loadThreads();
          return;
        } catch (se) {
          setStreamBubble(null);
          if (se && se.streamHandled) {
            try {
              const rr = await chatApi.aiReply(thread.id, { contextQuestionId: contextQuestionId || undefined, aiMode: payload.aiMode === 'review' ? 'review' : 'learn', aiModel: payload.aiModel || undefined });
              const rth = (rr && (rr.thread || rr)) || null;
              if (rth && messagesOf(rth).length) { setThread(rth); if (att) setPendingAtt(null); loadThreads(); return; }
              if (rr && rr.aiError) setAiError(String(rr.aiError.message || rr.aiError));
            } catch (_) {}
            setAiError(se.message || 'AI reply failed.');
            if (att) setPendingAtt(null);
            try { const full = await chatApi.thread(thread.id); const fth = (full && (full.thread || full)) || null; if (fth) setThread(fth); } catch (_) {}
            loadThreads();
            return;
          }
        }
      }
      const res = await chatApi.send(thread.id, payload);
      const data = res || {};
      if (data.aiError) setAiError(String(data.aiError.message || data.aiError));
      const th = data.thread || data;
      if (th && (th.messages || th.id)) {
        setThread((prev) => {
          const serverMsgs = messagesOf(th);
          // Prefer server thread when it came back with messages; else append its last message.
          if (serverMsgs.length) return { ...prev, ...th, messages: serverMsgs };
          const last = data.message || data.reply;
          return last ? { ...prev, messages: [...messagesOf(prev), last] } : prev;
        });
      }
      if (att) setPendingAtt(null);
      loadThreads();
    } catch (e) {
      setError(e.message || 'Message failed to send.');
      setThread((t) => ({ ...t, messages: messagesOf(t).filter((m) => m.id !== optimistic.id) }));
      setInput(body);
    } finally { setSending(false); }
  };

  // Pinned lesson video (web parity): the server sends thread.video on the
  // thread payload. A downloaded pack file wins, else stream; fall back to
  // the conventional <topicId>.mp4 URL when the manifest has no entry.
  useEffect(() => {
    let active = true;
    const v = thread && thread.video;
    const tid = (thread && thread.topicId) || topicId;
    if (!v && !tid) { setVideoUri(null); return undefined; }
    (async () => {
      let uri = null;
      try { if (tid) uri = await localVideoUri(tid, false); } catch (_) {}
      if (!uri) uri = (v && v.src) ? assetUrl(v.src) : (tid ? videoUrl(tid, false) : null);
      if (active) setVideoUri(uri);
    })();
    return () => { active = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [thread && thread.id, thread && thread.video && thread.video.src, topicId]);

  const threadTopicId = (thread && thread.topicId) || topicId;
  const videoPoster = thread && thread.video && thread.video.poster ? assetUrl(thread.video.poster) : (threadTopicId ? posterUrl(threadTopicId) : null);

  const msgs = messagesOf(thread);

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: colors.bg }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView ref={scrollRef} contentContainerStyle={styles.wrap} scrollEventThrottle={16} onScroll={(e) => { const ne = e.nativeEvent; nearBottomRef.current = (ne.contentOffset.y + ne.layoutMeasurement.height) >= (ne.contentSize.height - 140); }} onContentSizeChange={() => { if ((nearBottomRef.current || justSentRef.current) && scrollRef.current) { scrollRef.current.scrollToEnd({ animated: false }); if (justSentRef.current) justSentRef.current = false; } }}>
        <TouchableOpacity onPress={() => navigation.goBack()} style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 8 }}><Ionicons name="arrow-back" size={17} color={colors.primary} /><Text style={{ color: colors.primary, fontWeight: '800' }}>Back</Text></TouchableOpacity>
        <ScreenHeader title={view === 'thread' ? (mode === 'ai' ? 'AI Tutor' : 'Teacher chat') : 'Chat'} subtitle={subjectId || topicId ? `${catalogNames[subjectId] || subjectId || ''} ${topicId ? '· ' + (catalogNames[topicId] || topicId) : ''}` : 'AI tutor per topic, or message a real teacher.'} />
        <AiNote online={online} />
        {!!error && <Text style={styles.error}>{error}</Text>}
        {!!aiError && <Text style={styles.aiError}>AI reply unavailable: {aiError} — your message was saved; try again in a moment.</Text>}

        {view === 'threads' && (
          <View>
            <View style={{ flexDirection: 'row', gap: 10, marginBottom: 12 }}>
              <View style={{ flex: 1 }}><PrimaryButton title="🤖 New AI tutor chat" onPress={() => createThread('ai', null, true)} /></View>
              <View style={{ flex: 1 }}><GhostButton title="🧑‍🏫 Message a teacher" onPress={() => { setView('teachers'); loadTeachers(); }} /></View>
            </View>
            <Text style={styles.h}>Your threads</Text>
            {!threads.length && <EmptyState title="No chats yet" body="Start an AI tutor chat for any topic — handy after a lesson or a tricky mock question." />}
            {threads.map((th) => (
              <Card key={th.id} onPress={() => openThread(th)} style={{ marginBottom: 10 }}>
                <Text style={{ color: colors.text, fontWeight: '800' }}>{th.mode === 'ai' ? '🤖 AI Tutor' : `🧑‍🏫 ${th.teacherName || th.teacherId || 'Teacher'}`}</Text>
                <Text style={{ color: colors.muted, fontSize: 12, marginTop: 2 }}>{[catalogNames[th.subjectId] || th.subjectId, catalogNames[th.topicId] || th.topicId].filter(Boolean).join(' · ') || 'General'} · {typeof th.messageCount === 'number' ? th.messageCount : messagesOf(th).length} messages</Text>
                {(() => { const lb = messagesOf(th).length ? bodyOf(messagesOf(th)[messagesOf(th).length - 1]) : ((th.lastMessage && th.lastMessage.body) || ''); return lb ? (<View style={{ marginTop: 4 }}><MarkdownText text={lb.slice(0, 120)} /></View>) : null; })()}
              </Card>
            ))}
          </View>
        )}

        {view === 'teachers' && (
          <View>
            <TouchableOpacity onPress={() => setView('threads')} style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 10 }}><Ionicons name="arrow-back" size={17} color={colors.primary} /><Text style={{ color: colors.primary, fontWeight: '800' }}>All chats</Text></TouchableOpacity>
            <Text style={styles.h}>Teachers</Text>
            {!online && <Text style={{ color: colors.muted, fontSize: 13 }}>Teacher list loads online.</Text>}
            {!teachers.length && online && <EmptyState title="No teachers listed yet" body="Teachers will appear here with their subjects and availability." />}
            {teachers.map((t) => {
              const isOnline = t.online || t.isOnline || t.presence === 'online';
              return (
                <Card key={t.id} style={{ marginBottom: 10 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                    <View style={[styles.dot, { backgroundColor: isOnline ? colors.success : colors.faint }]} />
                    <Text style={{ color: colors.text, fontWeight: '800', flex: 1 }}>{t.name || 'Teacher'}</Text>
                    <Text style={{ color: isOnline ? colors.success : colors.muted, fontSize: 12, fontWeight: '700' }}>{isOnline ? 'Online' : 'Away'}</Text>
                  </View>
                  {!!(t.subjects || t.subject) && <Text style={{ color: colors.muted, fontSize: 12, marginTop: 4 }}>{Array.isArray(t.subjects) ? t.subjects.join(', ') : t.subject}</Text>}
                  <View style={{ marginTop: 10 }}><GhostButton title="Chat with this teacher" disabled={!online} onPress={() => createThread('teacher', t.id)} /></View>
                </Card>
              );
            })}
          </View>
        )}

        {view === 'thread' && thread && (
          <View>
            <TouchableOpacity onPress={() => { setView('threads'); loadThreads(); }} style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 10 }}><Ionicons name="arrow-back" size={17} color={colors.primary} /><Text style={{ color: colors.primary, fontWeight: '800' }}>All chats</Text></TouchableOpacity>
            {mode === 'ai' && (
              <View style={{ marginBottom: 12 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <Text style={{ color: colors.muted, fontSize: 12, fontWeight: '700' }}>Tutor model:</Text>
                  <TouchableOpacity onPress={() => setShowModels((sv) => !sv)} style={[styles.modelBtn, { borderColor: colors.line, backgroundColor: colors.surface }]}>
                    <Text style={{ color: colors.text, fontSize: 13, fontWeight: '700' }}>{(tutorModels.find((x) => x.id === tutorModel) || {}).label || tutorModel || 'Default'} ▾</Text>
                  </TouchableOpacity>
                </View>
                {showModels && (
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 8 }}>
                    {tutorModels.map((m) => (
                      <TouchableOpacity key={m.id} onPress={() => { setTutorModel(m.id); setShowModels(false); AsyncStorage.setItem('scienceprep_tutor_model_v1', m.id).catch(() => {}); }} style={[styles.modelChip, { borderColor: colors.line, backgroundColor: m.id === tutorModel ? colors.primary : colors.surface }]}>
                        <Text style={{ color: m.id === tutorModel ? colors.inverseText : colors.text, fontSize: 12, fontWeight: '700' }}>{m.label}</Text>
                      </TouchableOpacity>
                    ))}
                  </View>
                )}
              </View>
            )}
            {!!videoUri && (
              <View style={[styles.videoCard, { backgroundColor: colors.surface, borderColor: colors.line }]}>
                <TouchableOpacity onPress={() => setShowVideo((s) => !s)} style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                  {!!videoPoster && <Image source={{ uri: videoPoster }} style={styles.videoThumb} />}
                  <View style={{ flex: 1 }}>
                    <Text style={{ color: colors.text, fontWeight: '800' }}>▶ Lesson video</Text>
                    <Text style={{ color: colors.muted, fontSize: 12, marginTop: 2 }}>{catalogNames[threadTopicId] || threadTopicId || 'This topic'}{thread && thread.video && thread.video.durationSec ? ` · ${Math.round(thread.video.durationSec / 60)} min` : ''}</Text>
                    <Text style={{ color: colors.faint, fontSize: 11, marginTop: 2 }}>{showVideo ? 'Tap to hide player' : 'Tap to expand and watch'}</Text>
                  </View>
                </TouchableOpacity>
                {showVideo && (
                  <Video source={{ uri: videoUri }} useNativeControls resizeMode={ResizeMode.CONTAIN} style={styles.videoPlayer} posterSource={videoPoster ? { uri: videoPoster } : undefined} posterStyle={{ resizeMode: 'cover' }} />
                )}
              </View>
            )}
            {!msgs.length && <EmptyState title={mode === 'ai' ? 'Ask your AI tutor anything' : 'Say hello to your teacher'} body={mode === 'ai' ? 'Course advice, lesson refinements and question help all render here.' : 'Be specific: topic, question, and what you tried.'} />}
            {msgs.map((m, i) => {
              const mine = senderOf(m) === 'user' || m.mine || (user && m.senderId && m.senderId === user.id);
              const isAi = senderOf(m) === 'ai' || senderOf(m) === 'assistant' || m.senderRole === 'ai';
              return (
                <View key={m.id || i} style={[styles.bubbleRow, mine ? styles.rowRight : styles.rowLeft]}>
                  <BubbleGuard><View style={[styles.bubble, { backgroundColor: mine ? colors.primary : isAi ? colors.tealSoft : colors.surface, borderColor: colors.line }]}>
                    {!mine && <Text style={styles.sender}>{isAi ? 'AI Tutor' : 'Teacher'}</Text>}
                    {!!m.thinking && (
                      <View style={{ marginBottom: 8 }}>
                        <TouchableOpacity onPress={() => setExpandedThinking((s) => ({ ...s, [m.id]: !s[m.id] }))}>
                          <Text style={{ color: colors.primary, fontSize: 11, fontWeight: '800' }}>{expandedThinking[m.id] ? 'Hide thinking' : 'Show thinking'}</Text>
                        </TouchableOpacity>
                        {!!expandedThinking[m.id] && <Text style={{ color: colors.muted, fontSize: 12, fontStyle: 'italic', marginTop: 4 }}>{m.thinking}</Text>}
                      </View>
                    )}
                    {(isAi || !mine) ? (() => { const p1 = splitQuiz(bodyOf(m)); const p2 = splitDiagram(p1.text); return (<View><MarkdownText text={p2.text} />{!!p2.svg && <DiagramCard svg={p2.svg} />}{p1.quiz && <QuizCard quiz={p1.quiz} colors={colors} />}</View>); })() : <Text style={{ color: colors.inverseText, fontSize: 14, lineHeight: 20 }}>{bodyOf(m)}</Text>}
                    {!!m.attachment && (m.attachment.kind === 'image' ? (
                      <Image source={{ uri: m.attachment.url ? assetUrl(m.attachment.url) : m.attachment.localUri, headers: tokenStr ? { Authorization: 'Bearer ' + tokenStr } : undefined }} style={styles.attImage} resizeMode="cover" />
                    ) : (
                      <View style={styles.attChip}><Text style={{ color: colors.primary, fontSize: 12, fontWeight: '700' }}>{m.attachment.kind === 'video' ? 'Video' : 'File'}: {m.attachment.name}{m.attachment.size ? ' · ' + Math.max(1, Math.round(m.attachment.size / 1024)) + ' KB' : ''}</Text></View>
                    ))}
                    {!!m.sources && !!m.sources.length && (
                      <View style={{ marginTop: 8, gap: 4 }}>
                        {m.sources.map((src, si) => (
                          <TouchableOpacity key={si} onPress={() => Linking.openURL(src.url).catch(() => {})}>
                            <Text style={{ color: colors.primary, fontSize: 12, fontWeight: '700' }} numberOfLines={1}>Source: {src.title || src.url}</Text>
                          </TouchableOpacity>
                        ))}
                      </View>
                    )}
                    {isAi && (
                      <TouchableOpacity onPress={() => speakMessage(m)} style={{ marginTop: 8, alignSelf: 'flex-start' }}>
                        <Text style={{ color: colors.primary, fontSize: 12, fontWeight: '800' }}>{speakingId === m.id ? 'Stop voice' : '▶ Listen'}</Text>
                      </TouchableOpacity>
                    )}
                    {isAi && !!videoUri && (
                      <TouchableOpacity onPress={() => { setShowVideo(true); if (scrollRef.current) scrollRef.current.scrollTo({ y: 0, animated: true }); }} style={{ marginTop: 8 }}>
                        <Text style={{ color: colors.primary, fontWeight: '800', fontSize: 13 }}>▶ Watch the lesson video</Text>
                      </TouchableOpacity>
                    )}
                  </View></BubbleGuard>
                </View>
              );
            })}
            {!!streamBubble && (
              <View style={[styles.bubbleRow, styles.rowLeft]}>
                <View style={[styles.bubble, { backgroundColor: colors.tealSoft, borderColor: colors.line }]}>
                  <Text style={styles.sender}>AI Tutor</Text>
                  {(streamBubble.research || []).map((r, ri) => (<Text key={ri} style={{ color: colors.muted, fontSize: 12, marginBottom: 4 }}>{r}</Text>))}
                  {!!streamBubble.thinking && <Text style={{ color: colors.muted, fontSize: 12, fontStyle: 'italic', marginBottom: 6 }}>{streamBubble.thinking}</Text>}
                  {streamBubble.body ? <MarkdownText text={splitDiagram(splitQuiz(streamBubble.body).text).text} /> : <Text style={{ color: colors.muted, fontSize: 13 }}>Thinking…</Text>}
                </View>
              </View>
            )}
            {mode === 'ai' && msgs.length > 0 && senderOf(msgs[msgs.length - 1]) !== 'ai' && senderOf(msgs[msgs.length - 1]) !== 'assistant' && !sending && (
              <TouchableOpacity onPress={async () => { setSending(true); setAiError(''); try { const rr = await chatApi.aiReply(thread.id, { contextQuestionId: contextQuestionId || undefined, aiMode: 'learn', aiModel: tutorModel || undefined }); const rth = (rr && (rr.thread || rr)) || null; if (rth) setThread(rth); if (rr && rr.aiError) setAiError(String(rr.aiError.message || rr.aiError)); } catch (_) { setAiError('Still could not reach the AI tutor — check your connection and tap Retry again.'); } setSending(false); }} style={{ alignSelf: 'flex-start', marginBottom: 10, borderWidth: 1, borderColor: colors.line, borderRadius: 999, paddingHorizontal: 14, paddingVertical: 8 }}>
                <Text style={{ color: colors.primary, fontWeight: '800', fontSize: 13 }}>Retry AI reply</Text>
              </TouchableOpacity>
            )}
            {sending && !streamBubble && <ActivityIndicator color={colors.primary} style={{ marginVertical: 10 }} />}
            <Text style={{ color: colors.faint, fontSize: 11, marginTop: 4 }}>Tap Attach to send a photo of your workings, a short video, or a PDF/text file.</Text>
          </View>
        )}
      </ScrollView>

      {view === 'thread' && (
        <View style={[{ backgroundColor: colors.surface, borderTopColor: colors.line, borderTopWidth: 1, padding: 12 }]}>
          {!!pendingAtt && (
            <View>
              <View style={styles.pendingRow}>
                <Text style={{ color: colors.text, fontSize: 12, fontWeight: '700', flex: 1 }} numberOfLines={1}>{pendingAtt.name}{pendingAtt.size ? ' · ' + Math.max(1, Math.round(pendingAtt.size / 1024)) + ' KB' : ''}</Text>
                <TouchableOpacity onPress={() => setPendingAtt(null)} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}><Text style={{ color: colors.danger, fontWeight: '800' }}>Remove</Text></TouchableOpacity>
              </View>
              {(pendingAtt.mime || '').startsWith('image/') && (
                <TouchableOpacity onPress={() => setInput('Please mark my workings step by step and show me exactly where I went wrong.')} style={{ alignSelf: 'flex-start', marginBottom: 10, borderWidth: 1, borderColor: colors.primary, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 7 }}>
                  <Text style={{ color: colors.primary, fontSize: 12, fontWeight: '800' }}>Mark my workings</Text>
                </TouchableOpacity>
              )}
            </View>
          )}
          {showAttach && (
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 10 }}>
              <TouchableOpacity onPress={() => pickPhoto(true)} style={[styles.attachOpt, { borderColor: colors.line }]}><Text style={{ color: colors.text, fontSize: 12, fontWeight: '700' }}>Take photo</Text></TouchableOpacity>
              <TouchableOpacity onPress={() => pickPhoto(false)} style={[styles.attachOpt, { borderColor: colors.line }]}><Text style={{ color: colors.text, fontSize: 12, fontWeight: '700' }}>Photo library</Text></TouchableOpacity>
              <TouchableOpacity onPress={pickVideo} style={[styles.attachOpt, { borderColor: colors.line }]}><Text style={{ color: colors.text, fontSize: 12, fontWeight: '700' }}>Video</Text></TouchableOpacity>
              <TouchableOpacity onPress={pickDocument} style={[styles.attachOpt, { borderColor: colors.line }]}><Text style={{ color: colors.text, fontSize: 12, fontWeight: '700' }}>PDF / file</Text></TouchableOpacity>
            </View>
          )}
          <View style={{ flexDirection: 'row', gap: 10, alignItems: 'flex-end' }}>
            <TouchableOpacity onPress={toggleVoiceInput} style={[styles.attachBtn, { borderColor: colors.line, backgroundColor: isRecording ? colors.danger : colors.bg }]}>
              <Text style={{ color: isRecording ? '#FFFFFF' : colors.primary, fontSize: 12, fontWeight: '800' }}>{isRecording ? 'Stop' : 'Mic'}</Text>
            </TouchableOpacity>
            <TouchableOpacity onPress={() => setShowAttach((sv) => !sv)} style={[styles.attachBtn, { borderColor: colors.line, backgroundColor: showAttach ? colors.primary : colors.bg }]}>
              <Text style={{ color: showAttach ? colors.inverseText : colors.primary, fontSize: 12, fontWeight: '800' }}>Attach</Text>
            </TouchableOpacity>
            <TextInput
              value={input} onChangeText={setInput} placeholder={mode === 'ai' ? 'Ask the AI tutor…' : 'Message your teacher…'}
              placeholderTextColor={colors.faint} style={[styles.input, { borderColor: colors.line, color: colors.text, backgroundColor: colors.bg }]}
              multiline onSubmitEditing={send} returnKeyType="send"
            />
            <TouchableOpacity onPress={send} disabled={(!input.trim() && !pendingAtt) || sending || !online} style={[styles.sendBtn, { backgroundColor: colors.primary, opacity: (input.trim() || pendingAtt) && online ? 1 : 0.45 }]}>
              <Text style={{ color: colors.inverseText, fontWeight: '800' }}>Send</Text>
            </TouchableOpacity>
          </View>
        </View>
      )}
      {!online && view === 'thread' && <Text style={{ color: colors.amberStrong, fontSize: 11, textAlign: 'center', paddingBottom: 6 }}>Offline — sending is disabled until you reconnect.</Text>}
    </KeyboardAvoidingView>
  );
}
const makeStyles = (colors) => StyleSheet.create({
  wrap: { padding: 20, paddingBottom: 24 },
  h: { color: colors.text, fontSize: 17, fontWeight: '800', marginBottom: 10 },
  error: { color: colors.danger, backgroundColor: colors.dangerSoft, borderRadius: 8, padding: 10, marginBottom: 10, fontSize: 13 },
  aiError: { color: colors.amberStrong, backgroundColor: colors.amberSoft, borderRadius: 8, padding: 10, marginBottom: 10, fontSize: 13 },
  dot: { width: 10, height: 10, borderRadius: 5 },
  bubbleRow: { flexDirection: 'row', marginBottom: 10 },
  rowRight: { justifyContent: 'flex-end' },
  rowLeft: { justifyContent: 'flex-start' },
  bubble: { maxWidth: '88%', borderWidth: 1, borderRadius: 16, padding: 12 },
  sender: { color: colors.primary, fontSize: 11, fontWeight: '800', marginBottom: 4 },
  composer: { flexDirection: 'row', gap: 10, padding: 12, borderTopWidth: 1, alignItems: 'flex-end' },
  input: { flex: 1, borderWidth: 1, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 10, fontSize: 15, maxHeight: 110 },
  sendBtn: { borderRadius: 12, paddingHorizontal: 18, paddingVertical: 12 },
  videoCard: { borderWidth: 1, borderRadius: 16, padding: 12, marginBottom: 12 },
  videoThumb: { width: 92, height: 54, borderRadius: 10 },
  videoPlayer: { width: '100%', aspectRatio: 16 / 9, borderRadius: 12, marginTop: 12 },
  modelBtn: { borderWidth: 1, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 7 },
  modelChip: { borderWidth: 1, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 8 },
  attImage: { width: 220, height: 160, borderRadius: 10, marginTop: 8 },
  attChip: { marginTop: 8, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 8, backgroundColor: 'rgba(0,0,0,0.06)' },
  attachBtn: { borderWidth: 1, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 12 },
  attachOpt: { borderWidth: 1, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 8 },
  pendingRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 10 },
});
