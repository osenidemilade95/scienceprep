import React, { useRef, useState } from 'react';
import { Dimensions, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withSpring, withTiming } from 'react-native-reanimated';
import { useEffect } from 'react';
import { useScreenTheme } from '../theme';
import { Logo, PrimaryButton } from '../components';

const SLIDES = [
  { title: 'Learn every topic', body: 'Short lessons with videos, pictures and worked exercises for your UTME / JUPEB subjects — download packs and study fully offline.' },
  { title: 'Practice until it sticks', body: 'Unseen-first practice questions, instant feedback, explanations and full 20-question mocks with a timer and navigator.' },
  { title: 'Ask, join, improve', body: 'Chat your AI tutor or a real teacher, join classes with a code, and refine any lesson or question with AI help.' },
];
const W = Dimensions.get('window').width;

export default function SplashIntroScreen({ navigation, onDone }) {
  const { colors, styles } = useScreenTheme(makeStyles);
  const [page, setPage] = useState(0);
  const progress = useSharedValue(0.6);
  const opacity = useSharedValue(0);
  useEffect(() => {
    progress.value = withSpring(1, { damping: 12, stiffness: 90 });
    opacity.value = withTiming(1, { duration: 500 });
  }, [progress, opacity]);
  const animStyle = useAnimatedStyle(() => ({ transform: [{ scale: progress.value }], opacity: opacity.value }));
  const scroller = useRef(null);
  const finish = () => { if (onDone) onDone(); else navigation.navigate('Login'); };
  const next = () => {
    if (page >= SLIDES.length - 1) { finish(); return; }
    const p = page + 1; setPage(p);
    scroller.current && scroller.current.scrollTo({ x: p * W, animated: true });
  };
  return (
    <View style={styles.container}>
      <Animated.View style={[styles.logoWrap, animStyle]}><Logo size={104} /></Animated.View>
      <Text style={styles.brand}>SciencePrep</Text>
      <Text style={styles.tag}>Science subjects, properly prepared.</Text>
      <ScrollView
        ref={scroller} horizontal pagingEnabled showsHorizontalScrollIndicator={false}
        onMomentumScrollEnd={(e) => setPage(Math.round(e.nativeEvent.contentOffset.x / W))}
        style={{ flexGrow: 0, marginTop: 8 }}
      >
        {SLIDES.map((s) => (
          <View key={s.title} style={[styles.slide, { width: W - 48 }]}>
            <Text style={styles.slideTitle}>{s.title}</Text>
            <Text style={styles.slideBody}>{s.body}</Text>
          </View>
        ))}
      </ScrollView>
      <View style={styles.dots}>
        {SLIDES.map((s, i) => (<View key={s.title} style={[styles.dot, { backgroundColor: i === page ? colors.primary : colors.line }]} />))}
      </View>
      <PrimaryButton title={page >= SLIDES.length - 1 ? 'Get started' : 'Next'} onPress={next} style={{ marginTop: 18 }} />
      <TouchableOpacity onPress={finish} style={{ padding: 14, alignItems: 'center' }}>
        <Text style={{ color: colors.muted, fontWeight: '700' }}>Skip intro</Text>
      </TouchableOpacity>
      <Text style={styles.note}>Returning students with a saved login go straight to Home.</Text>
    </View>
  );
}
const makeStyles = (colors) => StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.bg, paddingHorizontal: 24, paddingTop: 64, justifyContent: 'center' },
  logoWrap: { alignItems: 'center', marginBottom: 18 },
  brand: { color: colors.text, fontSize: 34, fontWeight: '800', textAlign: 'center' },
  tag: { color: colors.muted, fontSize: 14, textAlign: 'center', marginTop: 6, marginBottom: 22 },
  slide: { alignItems: 'center', paddingHorizontal: 8 },
  slideTitle: { color: colors.primary, fontSize: 21, fontWeight: '800', textAlign: 'center', marginBottom: 10 },
  slideBody: { color: colors.textBody, fontSize: 15, lineHeight: 22, textAlign: 'center' },
  dots: { flexDirection: 'row', justifyContent: 'center', gap: 8, marginTop: 20 },
  dot: { width: 9, height: 9, borderRadius: 5 },
  note: { color: colors.faint, fontSize: 12, textAlign: 'center', marginTop: 4 },
});
