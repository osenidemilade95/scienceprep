import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Dimensions, PanResponder, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { subscribeUpdateProgress } from '../update';

const POS_KEY = 'scienceprep_update_banner_v1';
const APPROX = { wide: { w: 300, h: 104 }, compact: { w: 176, h: 44 } };

export default function UpdateProgressBanner() {
  const [state, setState] = useState(null);
  const [mode, setMode] = useState('wide');
  const [pos, setPos] = useState(null);
  const posRef = useRef(null);
  const sizeRef = useRef(APPROX.wide);
  const startRef = useRef(null);

  useEffect(() => subscribeUpdateProgress((p) => {
    setState(p);
    if (p && p.done) setTimeout(() => setState((s) => (s === p ? null : s)), 5000);
  }), []);

  useEffect(() => {
    (async () => {
      try {
        const raw = await AsyncStorage.getItem(POS_KEY);
        if (!raw) return;
        const d = JSON.parse(raw);
        if (d && d.mode) setMode(d.mode === 'compact' ? 'compact' : 'wide');
        if (d && typeof d.x === 'number' && typeof d.y === 'number') { posRef.current = { x: d.x, y: d.y }; setPos({ x: d.x, y: d.y }); }
      } catch (_) {}
    })();
  }, []);

  const persist = useCallback((x, y, nm) => {
    AsyncStorage.setItem(POS_KEY, JSON.stringify({ x, y, mode: nm })).catch(() => {});
  }, []);

  const effectivePos = useCallback(() => {
    const { width: W, height: H } = Dimensions.get('window');
    if (posRef.current) return posRef.current;
    return { x: Math.max(8, W - sizeRef.current.w - 12), y: Math.max(56, H - sizeRef.current.h - 92) };
  }, []);

  const clamp = useCallback((x, y) => {
    const { width: W, height: H } = Dimensions.get('window');
    const w = sizeRef.current.w; const h = sizeRef.current.h;
    return {
      x: Math.min(Math.max(x, 8), Math.max(8, W - w - 8)),
      y: Math.min(Math.max(y, 56), Math.max(56, H - h - 80)),
    };
  }, []);

  const panResponder = useMemo(() => PanResponder.create({
    onMoveShouldSetPanResponder: () => true,
    onPanResponderGrant: () => { startRef.current = effectivePos(); },
    onPanResponderMove: (_, g) => {
      const s = startRef.current; if (!s) return;
      const np = clamp(s.x + g.dx, s.y + g.dy);
      posRef.current = np; setPos(np);
    },
    onPanResponderRelease: () => { const p = posRef.current || effectivePos(); persist(p.x, p.y, mode); },
  }), [clamp, effectivePos, mode, persist]);

  if (!state) return null;
  const pct = Math.max(0, Math.min(100, state.pct || 0));
  const anchor = pos ? { left: pos.x, top: pos.y } : { right: 12, bottom: 92 };
  const measure = (e) => { sizeRef.current = { w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height }; };
  const toggle = () => {
    const nm = mode === 'wide' ? 'compact' : 'wide';
    setMode(nm);
    sizeRef.current = APPROX[nm];
    const { width: W, height: H } = Dimensions.get('window');
    const p = effectivePos();
    const np = {
      x: Math.min(Math.max(p.x, 8), Math.max(8, W - APPROX[nm].w - 8)),
      y: Math.min(Math.max(p.y, 56), Math.max(56, H - APPROX[nm].h - 80)),
    };
    posRef.current = np; setPos(np); persist(np.x, np.y, nm);
  };

  if (mode === 'compact') {
    return (
      <View style={[styles.wrap, styles.compact, anchor]} onLayout={measure}>
        <View style={styles.handle} {...panResponder.panHandlers}>
          <Text style={styles.label} numberOfLines={1}>{state.label} — {pct}%</Text>
        </View>
        <TouchableOpacity onPress={toggle} style={styles.toggleBtn} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
          <Text style={styles.toggleText}>+</Text>
        </TouchableOpacity>
      </View>
    );
  }
  return (
    <View style={[styles.wrap, styles.wide, anchor]} onLayout={measure}>
      <View style={[styles.row, styles.handle]} {...panResponder.panHandlers}>
        <Text style={[styles.label, { flex: 1 }]} numberOfLines={2}>{state.label} — {pct}%</Text>
        <TouchableOpacity onPress={toggle} style={styles.toggleBtn} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
          <Text style={styles.toggleText}>–</Text>
        </TouchableOpacity>
      </View>
      <View style={styles.track}><View style={[styles.bar, { width: `${pct}%` }]} /></View>
      <Text style={styles.hint}>Drag the bar to move it · tap – for a small pill</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: 'absolute', zIndex: 999, elevation: 8, backgroundColor: '#123B2A', borderRadius: 14, padding: 12, shadowColor: '#000', shadowOpacity: 0.25, shadowRadius: 8, shadowOffset: { width: 0, height: 3 } },
  wide: { minWidth: 250, maxWidth: 340 },
  compact: { flexDirection: 'row', alignItems: 'center', paddingVertical: 8, paddingLeft: 12, paddingRight: 6 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  handle: { paddingVertical: 2 },
  label: { color: '#FFFFFF', fontSize: 13, fontWeight: '700' },
  track: { height: 8, borderRadius: 4, backgroundColor: 'rgba(255,255,255,0.25)', marginTop: 8 },
  bar: { height: 8, borderRadius: 4, backgroundColor: '#F59E0B' },
  hint: { color: 'rgba(255,255,255,0.75)', fontSize: 10, marginTop: 6 },
  toggleBtn: { width: 30, height: 30, borderRadius: 15, backgroundColor: 'rgba(255,255,255,0.18)', alignItems: 'center', justifyContent: 'center' },
  toggleText: { color: '#FFFFFF', fontSize: 16, fontWeight: '800', lineHeight: 18 },
});
