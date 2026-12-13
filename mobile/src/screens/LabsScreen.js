import React, { useContext, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Image, Linking, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { WebView } from 'react-native-webview';
import { useScreenTheme } from '../theme';
import { AppContext } from '../context';
import { Card, GhostButton, ScreenHeader } from '../components';
import { assetUrl } from '../api';
import { fetchOfflineCatalog, localLabUri } from '../offline';
import { formatBytes } from '../utils';

function titleFor(slug) {
  return String(slug || 'Lab').replace(/[-_]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

const PREVIEWS = {
  chemistry: require('../../assets/lab-previews/chemistry.jpg'),
  biology: require('../../assets/lab-previews/biology.jpg'),
  physics: require('../../assets/lab-previews/physics.jpg'),
  mathematics: require('../../assets/lab-previews/mathematics.jpg')
};

export default function LabsScreen({ navigation }) {
  const { colors, styles } = useScreenTheme(makeStyles);
  const { online } = useContext(AppContext);
  const [labs, setLabs] = useState([]);
  const [open, setOpen] = useState(null); // { slug, uri, local }
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [loadState, setLoadState] = useState('loading');
  const webRef = useRef(null);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const cat = await fetchOfflineCatalog(false);
        const list = (cat && cat.labs) || [];
        if (active) setLabs(list);
        if (active && !list.length) setError('No labs in the offline catalog yet. Connect once, or download the labs pack in Profile.');
      } catch (e) {
        if (active) setError('Could not load labs. Connect once to load the catalog — downloads then work offline.');
      }
      if (active) setLoading(false);
    })();
    return () => { active = false; };
  }, []);

  const openLab = async (lab) => {
    setLoadState('loading');
    const slug = lab.slug || String(lab.file || '').split('/').pop().replace(/\.html$/i, '');
    const local = await localLabUri(slug);
    const file = lab.file || `assets/labs/${slug}.html`;
    setOpen({ slug, local: !!local, uri: local || assetUrl(file) });
  };

  if (open) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.bg }}>
        <View style={styles.viewerBar}>
          <TouchableOpacity onPress={() => setOpen(null)}><Text style={{ color: colors.primary, fontWeight: '800' }}>All labs</Text></TouchableOpacity>
          <Text style={{ color: colors.text, fontWeight: '800', flex: 1, textAlign: 'center' }}>{titleFor(open.slug)}</Text>
          <TouchableOpacity onPress={() => Linking.openURL(open.uri)}><Text style={{ color: colors.primary, fontWeight: '700' }}>Open in browser</Text></TouchableOpacity>
        </View>
        <Text style={{ color: colors.muted, fontSize: 11, paddingHorizontal: 16, paddingBottom: 6 }}>{open.local ? 'Offline copy (labs pack)' : online ? 'Streaming from server — download the labs pack in Profile for offline use.' : 'Not downloaded and you are offline — this lab needs the packs download.'}</Text>
        <View style={{ flex: 1 }}>
          <WebView
            ref={webRef}
            source={{ uri: open.uri }}
            style={{ flex: 1 }}
            originWhitelist={['*']}
            javaScriptEnabled
            domStorageEnabled
            allowFileAccess
            allowUniversalAccessFromFileURLs
            startInLoadingState
            onLoadEnd={() => setLoadState('ready')}
            onError={() => {
              if (open.local && online) {
                setLoadState('loading');
                setOpen((p) => (p && p.local ? { ...p, local: false, uri: assetUrl(`assets/labs/${p.slug}.html`) } : p));
              } else setLoadState('error');
            }}
            onHttpError={() => setLoadState('error')}
            renderLoading={() => (
              <View style={styles.webLoading}>
                <ActivityIndicator size="large" color={colors.primary} />
                <Text style={{ color: colors.muted, marginTop: 10, fontSize: 14 }}>Loading lab…</Text>
              </View>
            )}
          />
          {loadState === 'error' && (
            <View style={styles.webError}>
              <Text style={{ color: colors.text, fontWeight: '800', fontSize: 16, textAlign: 'center' }}>This lab could not load</Text>
              <Text style={{ color: colors.muted, fontSize: 13, textAlign: 'center', marginTop: 6 }}>
                {online ? 'Check your connection and try again, or open it in your browser.' : 'You are offline and this lab is not downloaded yet. Download it in Profile → Offline packs when connected.'}
              </Text>
              <View style={{ flexDirection: 'row', gap: 10, marginTop: 16 }}>
                <TouchableOpacity onPress={() => { setLoadState('loading'); if (webRef.current) webRef.current.reload(); }} style={[styles.webBtn, { backgroundColor: colors.primary }]}><Text style={{ color: colors.inverseText, fontWeight: '800' }}>Retry</Text></TouchableOpacity>
                <TouchableOpacity onPress={() => Linking.openURL(open.uri)} style={[styles.webBtn, { borderWidth: 1, borderColor: colors.line }]}><Text style={{ color: colors.primary, fontWeight: '800' }}>Open in browser</Text></TouchableOpacity>
              </View>
            </View>
          )}
        </View>
      </View>
    );
  }

  return (
    <ScrollView style={{ flex: 1, backgroundColor: colors.bg }} contentContainerStyle={styles.wrap}>
      <ScreenHeader title="Virtual labs" subtitle="Interactive experiments. Download the labs pack in Profile to run them fully offline." />
      {!!error && <Text style={styles.error}>{error}</Text>}
      {loading && <ActivityIndicator color={colors.primary} style={{ marginTop: 24 }} />}
      {labs.map((lab, i) => {
        const slug = lab.slug || String(lab.file || `lab-${i}`);
        return (
          <Card key={slug} style={{ marginBottom: 10 }}>
            {!!PREVIEWS[slug] && <Image source={PREVIEWS[slug]} style={{ width: '100%', height: 130, borderRadius: 10, marginBottom: 10, backgroundColor: colors.surfaceAlt }} resizeMode="cover" />}
            <Text style={{ color: colors.text, fontSize: 16, fontWeight: '800' }}>{titleFor(slug)}</Text>
            <Text style={{ color: colors.muted, fontSize: 12, marginTop: 3 }}>{slug} · {lab.sizeBytes ? formatBytes(lab.sizeBytes) : 'size on download'}</Text>
            <View style={{ marginTop: 10 }}><GhostButton title="Open lab" onPress={() => openLab(lab)} /></View>
          </Card>
        );
      })}
      {!!labs.length && (
        <Text style={{ color: colors.muted, fontSize: 12, marginTop: 8 }}>Tip: Profile → Offline packs → Labs & fonts downloads every lab plus its fonts.</Text>
      )}
    </ScrollView>
  );
}
const makeStyles = (colors) => StyleSheet.create({
  wrap: { padding: 20, paddingBottom: 36 },
  error: { color: colors.danger, backgroundColor: colors.dangerSoft, borderRadius: 8, padding: 10, marginBottom: 12, fontSize: 13 },
  viewerBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: 14, borderBottomWidth: 1, borderBottomColor: colors.line },
  webLoading: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.bg },
  webError: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.bg, padding: 24 },
  webBtn: { borderRadius: 10, paddingVertical: 10, paddingHorizontal: 16 },
});
