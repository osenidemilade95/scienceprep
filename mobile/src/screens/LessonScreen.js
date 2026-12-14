import React, { useContext, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Image, Linking, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Video, ResizeMode } from 'expo-av';
import { useScreenTheme } from '../theme';
import { AppContext } from '../context';
import { AiNote, Card, GhostButton, PrimaryButton } from '../components';
import MarkdownText from '../components/MarkdownText';
import { assetUrl, catalogApi, videoUrl, posterUrl } from '../api';
import { getCachedCatalog, getCachedJson, recordTopicComplete, saveCachedJson, IMAGES_MANIFEST_KEY, LIVE_MANIFEST_KEY } from '../storage';
import { localPosterUri, localVideoUri } from '../offline';

function lessonText(topic) {
  if (!topic) return '';
  if (typeof topic.lesson === 'string') return topic.lesson;
  if (topic.lesson && typeof topic.lesson === 'object') return topic.lesson.body || topic.lesson.text || '';
  return topic.description || topic.intro || '';
}
function manifestHas(manifest, topicId) {
  if (!manifest) return null;
  if (Array.isArray(manifest)) return manifest.find((e) => e.topicId === topicId || e.topic === topicId || e.slug === topicId) || null;
  if (typeof manifest === 'object') return manifest[topicId] || null;
  return null;
}

export default function LessonScreen({ navigation, route }) {
  const { colors, styles } = useScreenTheme(makeStyles);
  const { online } = useContext(AppContext);
  const params = route.params || {};
  const { subjectId, topicId, assignmentId } = params;
  const [catalog, setCatalog] = useState(null);
  const [videoUri, setVideoUri] = useState(null);
  const [liveUri, setLiveUri] = useState(null);
  const [poster, setPoster] = useState(null);
  const [liveEntry, setLiveEntry] = useState(null);
  const [pictures, setPictures] = useState([]);
  const [showLive, setShowLive] = useState(false);
  const [shownAnswers, setShownAnswers] = useState({});
  const [loading, setLoading] = useState(true);
  const [done, setDone] = useState(false);
  const [liveAvailable, setLiveAvailable] = useState(false);
  const [videoLoading, setVideoLoading] = useState(false);
  const [videoError, setVideoError] = useState(null);
  const [retryTick, setRetryTick] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const videoRef = useRef(null);
  const isPlayingRef = useRef(false);

  useEffect(() => {
    let active = true;
    (async () => {
      const cc = await getCachedCatalog();
      if (active && cc) setCatalog(cc);
      try {
        const cat = await catalogApi.catalog();
        if (active && cat) setCatalog(cat);
      } catch (_) {}
      // local-first video: downloaded file wins, else streaming URL.
      const local = await localVideoUri(topicId, false);
      const localLive = await localVideoUri(topicId, true);
      const localPoster = await localPosterUri(topicId);
      if (active) {
        setVideoUri(local || videoUrl(topicId, false));
        setLiveUri(localLive || videoUrl(topicId, true));
        setLiveAvailable(!!localLive);
        setPoster(localPoster || posterUrl(topicId));
      }
      // live manifest
      try {
        let lm = await getCachedJson(LIVE_MANIFEST_KEY);
        try { const fresh = await catalogApi.liveManifest(); if (fresh) { lm = fresh; await saveCachedJson(LIVE_MANIFEST_KEY, fresh); } } catch (_) {}
        if (active && lm) { const entry = manifestHas(lm, topicId); setLiveEntry(entry); if (entry) setLiveAvailable(true); }
      } catch (_) {}
      // images manifest
      try {
        let im = await getCachedJson(IMAGES_MANIFEST_KEY);
        try { const fresh = await catalogApi.imagesManifest(); if (fresh) { im = fresh; await saveCachedJson(IMAGES_MANIFEST_KEY, fresh); } } catch (_) {}
        if (active && im) {
          const list = Array.isArray(im) ? im : Object.entries(im).flatMap(([k, v]) => (Array.isArray(v) ? v.map((x) => ({ topicId: k, ...x })) : [{ topicId: k, ...v }]));
          setPictures(list.filter((p) => p.topicId === topicId || p.topic === topicId || p.subjectId === subjectId).slice(0, 12));
        }
      } catch (_) {}
      if (active) setLoading(false);
    })();
    return () => { active = false; };
  }, [topicId, subjectId]);

  const subject = catalog && catalog.subjects ? catalog.subjects[subjectId] : null;
  const topic = subject ? (subject.topics || []).find((t) => t.id === topicId) : null;
  const exercises = topic && topic.exercises ? topic.exercises : [];
  const activeUri = showLive ? liveUri : videoUri;
  const hasLive = liveAvailable;
  const switchVideo = async (live) => {
    if (live && !liveAvailable) return;
    if (live === showLive) return;
    try {
      if (videoRef.current) {
        await videoRef.current.pauseAsync().catch(() => {});
        await videoRef.current.unloadAsync().catch(() => {});
      }
    } catch (_) {}
    setVideoError(null);
    setVideoLoading(true);
    setIsPlaying(false);
    isPlayingRef.current = false;
    setShowLive(live);
  };

  const markComplete = async () => {
    await recordTopicComplete(subjectId, topicId, assignmentId || params.asgId || null);
    setDone(true);
  };

  if (loading && !topic) return <View style={styles.center}><ActivityIndicator size="large" color={colors.primary} /></View>;

  return (
    <ScrollView style={{ flex: 1, backgroundColor: colors.bg }} contentContainerStyle={styles.wrap}>
      <TouchableOpacity onPress={() => navigation.goBack()} style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 8 }}><Ionicons name="arrow-back" size={17} color={colors.primary} /><Text style={{ color: colors.primary, fontWeight: '800' }}>Back</Text></TouchableOpacity>
      <Text style={{ color: colors.text, fontSize: 24, fontWeight: '800' }}>{topic ? topic.name : topicId}</Text>
      <Text style={{ color: colors.muted, fontSize: 13, marginTop: 3 }}>{subject ? subject.name : subjectId} · {topic ? (topic.minutes || '?') : '?'} min{assignmentId ? ' · Assignment lesson' : ''}</Text>

      {!!topic && topic.videoQuery && (
        <TouchableOpacity onPress={() => Linking.openURL(`https://www.youtube.com/results?search_query=${encodeURIComponent(topic.videoQuery)}`)} style={styles.queryChip}>
          <Text style={{ color: colors.primary, fontWeight: '700', fontSize: 13 }}>Suggested video search: “{topic.videoQuery}”</Text>
        </TouchableOpacity>
      )}

      <View style={[styles.player, { backgroundColor: colors.surfaceAlt, borderColor: colors.line }]}>
        {activeUri ? (
          <View>
            <Video
              key={activeUri + '-' + retryTick}
              ref={videoRef}
              source={{ uri: activeUri }} useNativeControls resizeMode={ResizeMode.CONTAIN}
              style={styles.video} posterSource={poster ? { uri: poster } : undefined} posterStyle={{ resizeMode: 'cover' }}
              onLoadStart={() => setVideoLoading(true)}
              onReadyForDisplay={() => setVideoLoading(false)}
              onError={(err) => { setVideoLoading(false); setVideoError((err && err.message) || 'This video could not be loaded.'); }}
              onPlaybackStatusUpdate={(st) => { if (st.isLoaded && st.isPlaying !== isPlayingRef.current) { isPlayingRef.current = st.isPlaying; setIsPlaying(st.isPlaying); } }}
            />
            {videoLoading && (
              <View style={styles.videoOverlay}>
                <ActivityIndicator size="large" color="#FFFFFF" />
                <Text style={styles.videoOverlayText}>Loading video…</Text>
              </View>
            )}
            {!videoLoading && !videoError && !isPlaying && (
              <TouchableOpacity style={styles.playBtn} onPress={async () => { try { if (videoRef.current) await videoRef.current.playAsync(); } catch (_) {} }}>
                <Text style={styles.playBtnText}>▶</Text>
              </TouchableOpacity>
            )}
            {!!videoError && (
              <View style={styles.videoOverlay}>
                <Text style={styles.videoOverlayText}>{videoError}</Text>
                <TouchableOpacity onPress={() => { setVideoError(null); setVideoLoading(true); setRetryTick((t) => t + 1); }} style={styles.retryBtn}>
                  <Text style={styles.retryBtnText}>Retry video</Text>
                </TouchableOpacity>
              </View>
            )}
          </View>
        ) : <Text style={{ color: colors.muted, padding: 20 }}>No video for this topic yet.</Text>}
      </View>
      <View style={{ flexDirection: 'row', gap: 10, marginTop: 8, alignItems: 'center' }}>
        <ChipToggle label="Lesson video" active={!showLive} onPress={() => switchVideo(false)} colors={colors} />
        <ChipToggle label={liveEntry ? 'Live explanation ●' : 'Live explanation'} active={showLive} onPress={() => switchVideo(true)} colors={colors} disabled={!liveAvailable} />
        <View style={{ flex: 1 }} />
        <GhostButton title="Fullscreen" disabled={!activeUri} onPress={async () => { try { if (videoRef.current) await videoRef.current.presentFullscreenPlayerAsync(); } catch (_) {} }} />
      </View>
      {!liveAvailable && <Text style={{ color: colors.faint, fontSize: 11, marginTop: 4 }}>No live-explanation video for this topic yet — the lesson video above is the one to watch.</Text>}
      <Text style={{ color: colors.faint, fontSize: 11, marginTop: 4 }}>{showLive ? 'Live-explanation video (manifest entry).' : 'Downloaded file plays first when available; otherwise it streams.'}{hasLive ? '' : ' No live entry in manifest for this topic yet.'}</Text>

      {!!pictures.length && (
        <View style={{ marginTop: 16 }}>
          <Text style={styles.h3}>Pictures</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false}>
            {pictures.map((p, i) => {
              const uri = p.url || p.file || p.image || p.src;
              if (!uri) return null;
              return (
                <TouchableOpacity key={i} onPress={() => uri && Linking.openURL(assetUrl(uri))}>
                  <Image source={{ uri: assetUrl(uri) }} style={{ width: 180, height: 130, borderRadius: 12, marginRight: 10, backgroundColor: colors.surfaceAlt }} resizeMode="cover" />
                  {!!p.caption && <Text style={{ color: colors.muted, fontSize: 11, width: 180, marginTop: 4 }}>{p.caption}</Text>}
                </TouchableOpacity>
              );
            })}
          </ScrollView>
        </View>
      )}

      <Text style={styles.h3}>Lesson</Text>
      <Card>
        {lessonText(topic) ? <MarkdownText text={lessonText(topic)} selectable /> : <Text style={{ color: colors.muted }}>Lesson text is being prepared for this topic. The video and exercises above are ready now.</Text>}
        {topic && topic.aiExplanation ? (
          <View style={{ marginTop: 10 }}>
            <Text style={{ color: colors.primary, fontWeight: '800', fontSize: 12 }}>AI EXPLANATION</Text>
            <MarkdownText text={String(topic.aiExplanation)} selectable />
          </View>
        ) : null}
      </Card>

      <Text style={styles.h3}>Exercises</Text>
      {exercises.length ? exercises.map((ex, i) => {
        const text = typeof ex === 'string' ? ex : (ex.question || ex.text || ex.prompt || '');
        const ans = typeof ex === 'string' ? null : (ex.answer || ex.solution || ex.explanation);
        const shown = shownAnswers[i];
        return (
          <Card key={i} style={{ marginBottom: 10 }}>
            <Text style={{ color: colors.textBody, fontSize: 15, lineHeight: 21 }}>{i + 1}. {text}</Text>
            {ans ? (
              <>
                <TouchableOpacity onPress={() => setShownAnswers((s) => ({ ...s, [i]: !s[i] }))} style={{ marginTop: 8 }}>
                  <Text style={{ color: colors.primary, fontWeight: '800' }}>{shown ? 'Hide answer' : <>Show answer <Ionicons name="arrow-forward" size={14} color={colors.primary} /></>}</Text>
                </TouchableOpacity>
                {shown && <View style={{ marginTop: 6 }}><MarkdownText text={String(ans)} /></View>}
              </>
            ) : (
              <Text style={{ color: colors.faint, fontSize: 12, marginTop: 6 }}>Try it, then check with a teacher or the AI tutor below.</Text>
            )}
          </Card>
        );
      }) : <Text style={{ color: colors.muted, fontSize: 13, marginBottom: 10 }}>No written exercises for this topic — use Practice below.</Text>}

      <View style={{ flexDirection: 'row', gap: 10, marginTop: 8 }}>
        <View style={{ flex: 1 }}><PrimaryButton title={done ? 'Completed ✓' : 'Mark complete'} onPress={markComplete} /></View>
      </View>
      <View style={{ flexDirection: 'row', gap: 10, marginTop: 10 }}>
        <View style={{ flex: 1 }}><GhostButton title="Practice this topic" onPress={() => navigation.navigate('Main', { screen: 'Practice', params: { subjectId, topicId } })} /></View>
        <View style={{ flex: 1 }}><GhostButton title="Topic mock" onPress={() => navigation.navigate('Mock', { subjectId, topicId })} /></View>
      </View>
      <View style={{ marginTop: 10 }}>
        <GhostButton title="Ask AI about this lesson" disabled={!online} onPress={() => navigation.navigate('Chat', { mode: 'ai', subjectId, topicId })} />
        <AiNote online={online} />
        <TouchableOpacity disabled={!online} onPress={() => navigation.navigate('Chat', { mode: 'teacher', subjectId, topicId })} style={{ marginTop: 8, padding: 8 }}>
          <Text style={{ color: online ? colors.primary : colors.faint, fontWeight: '700', textAlign: 'center' }}>Ask a teacher about this topic{!online ? ' (needs internet)' : ''}</Text>
        </TouchableOpacity>
      </View>
      <View style={{ height: 30 }} />
    </ScrollView>
  );
}
function ChipToggle({ label, active, onPress, colors, disabled }) {
  return (
    <TouchableOpacity onPress={disabled ? undefined : onPress} disabled={!!disabled} style={{ borderWidth: 1, borderColor: active ? colors.primary : colors.line, backgroundColor: active ? colors.primary : colors.surface, borderRadius: 999, paddingHorizontal: 14, paddingVertical: 8, opacity: disabled ? 0.45 : 1 }}>
      <Text style={{ color: active ? colors.inverseText : colors.textBody, fontWeight: '700', fontSize: 13 }}>{label}</Text>
    </TouchableOpacity>
  );
}
const makeStyles = (colors) => StyleSheet.create({
  wrap: { padding: 20, paddingBottom: 30 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.bg },
  h3: { color: colors.text, fontSize: 18, fontWeight: '800', marginTop: 20, marginBottom: 10 },
  player: { borderWidth: 1, borderRadius: 14, overflow: 'hidden', marginTop: 12 },
  video: { width: '100%', aspectRatio: 16 / 9, borderRadius: 12 },
  videoOverlay: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.45)', padding: 16 },
  videoOverlayText: { color: '#FFFFFF', fontSize: 13, fontWeight: '700', marginTop: 8, textAlign: 'center' },
  playBtn: { position: 'absolute', alignSelf: 'center', top: '42%', width: 64, height: 64, borderRadius: 32, backgroundColor: 'rgba(18,59,42,0.85)', alignItems: 'center', justifyContent: 'center' },
  playBtnText: { color: '#FFFFFF', fontSize: 26, fontWeight: '800', marginLeft: 4 },
  retryBtn: { marginTop: 12, backgroundColor: '#FFFFFF', borderRadius: 999, paddingHorizontal: 18, paddingVertical: 9 },
  retryBtnText: { color: '#123B2A', fontWeight: '800', fontSize: 13 },
  queryChip: { backgroundColor: colors.tealSoft, borderRadius: 12, padding: 10, marginTop: 12 },
});
