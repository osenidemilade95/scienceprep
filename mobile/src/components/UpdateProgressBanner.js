import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Dimensions, PanResponder, StyleSheet, Text, View } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { subscribeUpdateProgress } from '../update';

const POS_KEY = 'scienceprep_update_banner_v1';
const MIN_W = 170;
const MIN_H = 60;

function defaultRect() {
  const { width: W, height: H } = Dimensions.get('window');
  const w = Math.min(320, W - 24);
  const h = 104;
  return { x: Math.max(8, W - w - 12), y: Math.max(56, H - h - 92), w, h };
}
function clampRect(r) {
  const { width: W, height: H } = Dimensions.get('window');
  const w = Math.min(Math.max(r.w, MIN_W), Math.max(MIN_W, W - 16));
  const h = Math.min(Math.max(r.h, MIN_H), Math.max(MIN_H, Math.floor(H * 0.45)));
  const x = Math.min(Math.max(r.x, 8), Math.max(8, W - w - 8));
  const y = Math.min(Math.max(r.y, 56), Math.max(56, H - h - 80));
  return { x, y, w, h };
}

const HANDLES = [
  { k: 'tl', sx: -1, sy: -1, pos: { left: -15, top: -15 } },
  { k: 'tr', sx: 1, sy: -1, pos: { right: -15, top: -15 } },
  { k: 'bl', sx: -1, sy: 1, pos: { left: -15, bottom: -15 } },
  { k: 'br', sx: 1, sy: 1, pos: { right: -15, bottom: -15 } },
  { k: 'l', sx: -1, sy: 0, pos: { left: -15, top: '50%', marginTop: -15 } },
  { k: 'r', sx: 1, sy: 0, pos: { right: -15, top: '50%', marginTop: -15 } },
  { k: 't', sx: 0, sy: -1, pos: { top: -15, left: '50%', marginLeft: -15 } },
  { k: 'b', sx: 0, sy: 1, pos: { bottom: -15, left: '50%', marginLeft: -15 } },
];

export default function UpdateProgressBanner() {
  const [state, setState] = useState(null);
  const [rect, setRect] = useState(null);
  const [selected, setSelected] = useState(false);
  const rectRef = useRef(null);
  const startRef = useRef(null);
  const movedRef = useRef(false);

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
        if (d && typeof d.w === 'number' && typeof d.h === 'number' && typeof d.x === 'number' && typeof d.y === 'number') {
          const nr = clampRect(d);
          rectRef.current = nr;
          setRect(nr);
        }
      } catch (_) {}
    })();
  }, []);

  const persist = useCallback(() => {
    if (rectRef.current) AsyncStorage.setItem(POS_KEY, JSON.stringify(rectRef.current)).catch(() => {});
  }, []);

  const applyRect = useCallback((nr) => {
    const c = clampRect(nr);
    rectRef.current = c;
    setRect(c);
    return c;
  }, []);

  // Press-and-drag the bar body to move it; a tap (no move) toggles the
  // blue selection outline with resize handles.
  const bodyPan = useMemo(() => PanResponder.create({
    onStartShouldSetPanResponderCapture: () => true,
    onMoveShouldSetPanResponder: () => true,
    onPanResponderGrant: () => {
      startRef.current = rectRef.current || defaultRect();
      if (!rectRef.current) { rectRef.current = startRef.current; setRect(startRef.current); }
      movedRef.current = false;
    },
    onPanResponderMove: (_, g) => {
      if (Math.abs(g.dx) > 6 || Math.abs(g.dy) > 6) movedRef.current = true;
      const s = startRef.current;
      if (!s || !movedRef.current) return;
      applyRect({ x: s.x + g.dx, y: s.y + g.dy, w: s.w, h: s.h });
    },
    onPanResponderRelease: () => {
      if (!movedRef.current) setSelected((sv) => !sv);
      else persist();
    },
    onPanResponderTerminate: () => { if (!movedRef.current) setSelected((sv) => !sv); },
  }), [applyRect, persist]);

  const resizePans = useMemo(() => HANDLES.map((hd) => PanResponder.create({
    onStartShouldSetPanResponderCapture: () => true,
    onMoveShouldSetPanResponder: () => true,
    onPanResponderGrant: () => { startRef.current = rectRef.current || defaultRect(); },
    onPanResponderMove: (_, g) => {
      const s = startRef.current;
      if (!s) return;
      let { x, y, w, h } = s;
      if (hd.sx > 0) w = s.w + g.dx;
      else if (hd.sx < 0) { w = s.w - g.dx; x = s.x + g.dx; }
      if (hd.sy > 0) h = s.h + g.dy;
      else if (hd.sy < 0) { h = s.h - g.dy; y = s.y + g.dy; }
      applyRect({ x, y, w, h });
    },
    onPanResponderRelease: () => persist(),
  // eslint-disable-next-line react-hooks/exhaustive-deps
  })), [applyRect, persist]);

  if (!state) return null;
  const pct = Math.max(0, Math.min(100, state.pct || 0));
  const r = rect || defaultRect();

  return (
    <View style={[styles.wrap, { left: r.x, top: r.y, width: r.w, height: r.h }, selected && styles.wrapSelected]}>
      <View style={styles.body} {...bodyPan.panHandlers}>
        <Text style={styles.label} numberOfLines={2}>{state.label} — {pct}%</Text>
        <View style={styles.track}><View style={[styles.bar, { width: `${pct}%` }]} /></View>
        {selected && r.h >= 88 && (
          <Text style={styles.hint}>Drag edges/corners to resize · drag bar to move · tap bar to hide</Text>
        )}
      </View>
      {selected && HANDLES.map((hd, i) => (
        <View key={hd.k} style={[styles.handleHit, hd.pos]} {...resizePans[i].panHandlers}>
          <View style={styles.handleDot} />
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: 'absolute', zIndex: 999, elevation: 8, backgroundColor: '#123B2A', borderRadius: 14, padding: 12, shadowColor: '#000', shadowOpacity: 0.25, shadowRadius: 8, shadowOffset: { width: 0, height: 3 } },
  wrapSelected: { borderWidth: 2, borderColor: '#38BDF8' },
  body: { flex: 1 },
  label: { color: '#FFFFFF', fontSize: 13, fontWeight: '700' },
  track: { height: 8, borderRadius: 4, backgroundColor: 'rgba(255,255,255,0.25)', marginTop: 8 },
  bar: { height: 8, borderRadius: 4, backgroundColor: '#F59E0B' },
  hint: { color: 'rgba(255,255,255,0.8)', fontSize: 10, marginTop: 6 },
  handleHit: { position: 'absolute', width: 30, height: 30, alignItems: 'center', justifyContent: 'center', zIndex: 1000 },
  handleDot: { width: 14, height: 14, borderRadius: 7, backgroundColor: '#38BDF8', borderWidth: 2, borderColor: '#FFFFFF' },
});
