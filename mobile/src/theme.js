// SciencePrep theme packs — 4 named packs (ExamPrep packs pattern, fresh palettes).
import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';

const THEME_KEY = 'scienceprep_theme_pack_v1';

function pack(id, name, description, dark, c) {
  return { id, name, description, dark, colors: c };
}

export const palettes = {
  paperLab: pack('paperLab', 'Paper Lab', 'Warm paper, deep lab greens and amber — the SciencePrep default.', false, {
    bg: '#F7F3E8', surface: '#FFFFFF', surfaceRaised: '#FFFFFF', surfaceAlt: '#EFF3EA', surfaceSoft: '#E7EFE2',
    line: '#DCE5D5', lineSoft: '#E9EFE3',
    text: '#14231B', textBody: '#2B3D32', primaryDark: '#123B2A',
    muted: '#6B7A70', faint: '#93A295', dim: '#A7B3A8', subtle: '#B9C4BA',
    white: '#FFFFFF', black: '#000000', inverseText: '#FFFFFF',
    primary: '#1A4230', brand: '#1E7A4C', accent: '#1E7A4C', teal: '#1E7A4C', tealDeep: '#123B2A', tealSoft: '#D8EDDD', tealFaint: '#EEF6EF', mint: '#7FC79B',
    primarySoft: '#D8EDDD', primaryPale: '#BFE3CC', primaryMid: '#7FC79B',
    amber: '#F59E0B', amberSoft: '#FFF3D6', amberStrong: '#B45309', amberBg: '#FFF7D6', amberBorder: '#FDE68A', yellow: '#FACC15',
    danger: '#C0392B', dangerSoft: '#FDECEA',
    success: '#1E7A4C', successSoft: '#DDF2E4', successDeep: '#14532D',
    ink: '#F7F3E8',
  }),
  midnightPhonk: pack('midnightPhonk', 'Midnight Phonk', 'Deep violet nights, neon pink and drifting amber.', true, {
    bg: '#0D0618', surface: '#1C0F33', surfaceRaised: '#241544', surfaceAlt: '#150B28', surfaceSoft: '#2A1A52',
    line: '#3B2566', lineSoft: '#2E1D52',
    text: '#F5EFFF', textBody: '#D9CFF5', primaryDark: '#F5EFFF',
    muted: '#A99AC7', faint: '#8474A8', dim: '#6F5F92', subtle: '#5B4C7E',
    white: '#FFFFFF', black: '#000000', inverseText: '#FFFFFF',
    primary: '#FF2E88', brand: '#FF2E88', accent: '#FFB020', teal: '#FF2E88', tealDeep: '#FF7AB3', tealSoft: '#3A1748', tealFaint: '#2A1038', mint: '#FF8FBF',
    primarySoft: '#3A1748', primaryPale: '#5B215F', primaryMid: '#FF7AB3',
    amber: '#FFB020', amberSoft: '#3A2A08', amberStrong: '#FFD36A', amberBg: '#3A2A08', amberBorder: '#7A5A12', yellow: '#FFD23F',
    danger: '#FF6B6B', dangerSoft: '#3A1518',
    success: '#2EE6A8', successSoft: '#0E3328', successDeep: '#7CF5C8',
    ink: '#0D0618',
  }),
  oceanDepth: pack('oceanDepth', 'Ocean Depth', 'Abyss blues and teal currents, calm and focused.', true, {
    bg: '#05202E', surface: '#0A3042', surfaceRaised: '#0D3B51', surfaceAlt: '#072736', surfaceSoft: '#10394C',
    line: '#17465D', lineSoft: '#134055',
    text: '#EAF7FF', textBody: '#C2DFEF', primaryDark: '#EAF7FF',
    muted: '#8FB3C9', faint: '#6E93AB', dim: '#5C7E94', subtle: '#4A6A80',
    white: '#FFFFFF', black: '#000000', inverseText: '#FFFFFF',
    primary: '#0EA5A4', brand: '#14B8A6', accent: '#38BDF8', teal: '#14B8A6', tealDeep: '#7DD3FC', tealSoft: '#0B3942', tealFaint: '#082C38', mint: '#5EEAD4',
    primarySoft: '#0B3942', primaryPale: '#115E6B', primaryMid: '#2DD4BF',
    amber: '#FBBF24', amberSoft: '#382B08', amberStrong: '#FDE68A', amberBg: '#382B08', amberBorder: '#77590F', yellow: '#FDE68A',
    danger: '#FB7185', dangerSoft: '#3B1520',
    success: '#34D399', successSoft: '#0A3328', successDeep: '#6EE7B7',
    ink: '#05202E',
  }),
  neonCircuit: pack('neonCircuit', 'Neon Circuit', 'Black boardroom, electric lime traces and cyan sparks.', true, {
    bg: '#050807', surface: '#0C1411', surfaceRaised: '#111C17', surfaceAlt: '#090F0C', surfaceSoft: '#16221C',
    line: '#22332A', lineSoft: '#1B2921',
    text: '#EFFFEF', textBody: '#C8E6CF', primaryDark: '#EFFFEF',
    muted: '#8FAA97', faint: '#6E8676', dim: '#5A7061', subtle: '#48594E',
    white: '#FFFFFF', black: '#000000', inverseText: '#061006',
    primary: '#B6FF2E', brand: '#A3E635', accent: '#22D3EE', teal: '#84CC16', tealDeep: '#B6FF2E', tealSoft: '#1A2E0D', tealFaint: '#12220A', mint: '#BEF264',
    primarySoft: '#1A2E0D', primaryPale: '#2A4A14', primaryMid: '#B6FF2E',
    amber: '#FACC15', amberSoft: '#332A05', amberStrong: '#FDE047', amberBg: '#332A05', amberBorder: '#6B5A0E', yellow: '#FACC15',
    danger: '#FF7A59', dangerSoft: '#33150E',
    success: '#B6FF2E', successSoft: '#17300B', successDeep: '#D9F99D',
    ink: '#050807',
  }),
};

export const THEME_PACKS = Object.values(palettes);
export const DEFAULT_PACK = 'paperLab';
const validIds = Object.keys(palettes);

const ThemeContext = createContext({
  packId: DEFAULT_PACK, pack: palettes.paperLab, isDark: false,
  colors: palettes.paperLab.colors, setPack: () => {}, setTheme: () => {},
});

export function ThemeProvider({ children }) {
  const [packId, setPackId] = useState(DEFAULT_PACK);
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const saved = await AsyncStorage.getItem(THEME_KEY);
        if (active && validIds.includes(saved)) setPackId(saved);
      } catch (_) {}
    })();
    return () => { active = false; };
  }, []);
  const setPack = useCallback(async (next) => {
    if (!validIds.includes(next)) return;
    setPackId(next);
    try { await AsyncStorage.setItem(THEME_KEY, next); } catch (_) {}
  }, []);
  const packObj = palettes[packId] || palettes.paperLab;
  const value = useMemo(() => ({
    packId, pack: packObj, isDark: packObj.dark, colors: packObj.colors,
    setPack, setTheme: setPack,
  }), [packId, packObj, setPack]);
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export const useTheme = () => useContext(ThemeContext);
export function useScreenTheme(factory) {
  const theme = useTheme();
  const styles = useMemo(() => factory(theme.colors), [factory, theme.colors]);
  return { ...theme, styles };
}
export const colors = palettes.paperLab.colors;
export const radius = { sm: 8, md: 12, lg: 20, pill: 999, input: 12, button: 12, card: 16 };
export const spacing = { xs: 6, sm: 10, md: 16, lg: 24, xl: 32 };
export const motion = { fast: 160, medium: 320, enter: 320 };
export const type = {
  display: { fontSize: 30, lineHeight: 38, fontWeight: '700', letterSpacing: -0.2 },
  heading: { fontSize: 22, lineHeight: 30, fontWeight: '700' },
  title: { fontSize: 18, lineHeight: 26, fontWeight: '700' },
  section: { fontSize: 12, lineHeight: 16, fontWeight: '700', letterSpacing: 0.5 },
  body: { fontSize: 14, lineHeight: 21, fontWeight: '400' },
  caption: { fontSize: 12, lineHeight: 18, fontWeight: '400' },
  micro: { fontSize: 11, lineHeight: 15, fontWeight: '400' },
  button: { fontSize: 16, lineHeight: 24, fontWeight: '600' },
};
