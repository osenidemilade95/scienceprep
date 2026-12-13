import React, { useEffect, useState } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { subscribeUpdateProgress } from '../update';

export default function UpdateProgressBanner() {
  const [state, setState] = useState(null);
  useEffect(() => subscribeUpdateProgress((p) => {
    setState(p);
    if (p && p.done) setTimeout(() => setState((s) => (s === p ? null : s)), 5000);
  }), []);
  if (!state) return null;
  const pct = Math.max(0, Math.min(100, state.pct || 0));
  return (
    <View style={styles.wrap} pointerEvents="none">
      <Text style={styles.label}>{state.label} — {pct}%</Text>
      <View style={styles.track}><View style={[styles.bar, { width: `${pct}%` }]} /></View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: 'absolute', left: 16, right: 16, bottom: 18, zIndex: 999, elevation: 8, backgroundColor: '#123B2A', borderRadius: 14, padding: 12 },
  label: { color: '#FFFFFF', fontSize: 13, fontWeight: '700', marginBottom: 8 },
  track: { height: 8, borderRadius: 4, backgroundColor: 'rgba(255,255,255,0.25)' },
  bar: { height: 8, borderRadius: 4, backgroundColor: '#F59E0B' },
});
