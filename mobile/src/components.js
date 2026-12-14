// Shared UI: logo (SVG like the web mark), offline illustration, buttons, inputs, cards.
import React from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
let Svg = null, Circle = null, Line = null, Path = null, Rect = null;
try { const svgMod = require('react-native-svg'); Svg = svgMod.default; Circle = svgMod.Circle; Line = svgMod.Line; Path = svgMod.Path; Rect = svgMod.Rect; } catch (_) {}
import { useTheme } from './theme';
import { getAnswerIndex, getOptions, getQuestionText } from './utils';
import MarkdownText from './components/MarkdownText';

export function Logo({ size = 72 }) {
  if (!Svg) {
    return (<View style={{ width: size, height: size, borderRadius: size * 0.25, backgroundColor: '#123B2A', alignItems: 'center', justifyContent: 'center' }}><Text style={{ color: '#FFFFFF', fontWeight: '800', fontSize: size * 0.45 }}>S</Text></View>);
  }
  return (
    <Svg width={size} height={size} viewBox="0 0 96 96">
      <Rect x="0" y="0" width="96" height="96" rx="24" fill="#123B2A" />
      <Path d="M48 17 79 32 48 47 17 32Z" fill="#FFFFFF" />
      <Path d="M30 40v16c0 7 36 7 36 0V40l-18 8Z" fill="#D8EDDD" />
      <Line x1="79" y1="32" x2="79" y2="49" stroke="#D8EDDD" strokeWidth="5" strokeLinecap="round" />
      <Path d="M79 52c0 6-7 8-12 10" fill="none" stroke="#F59E0B" strokeWidth="5" strokeLinecap="round" />
      <Path d="M64 69c-8 2-24 2-33-3" fill="none" stroke="#F59E0B" strokeWidth="5" strokeLinecap="round" />
      <Path d="M70 61l2.2 4.8L77 68l-4.8 2.2L70 75l-2.2-4.8L63 68l4.8-2.2Z" fill="#FACC15" />
    </Svg>
  );
}

export function OfflineIllustration({ size = 180 }) {
  const { colors } = useTheme();
  if (!Svg) return (<View style={{ width: size, height: size * 0.75, borderRadius: 16, backgroundColor: colors.tealSoft, alignItems: 'center', justifyContent: 'center' }}><Text style={{ color: colors.primary, fontWeight: '800' }}>Offline</Text></View>);
  return (
    <Svg width={size} height={size * 0.75} viewBox="0 0 200 150">
      <Path d="M45 62a22 22 0 0 1 18-32 30 30 0 0 1 56 6 24 24 0 0 1 22 22 18 18 0 0 1-6 32H52a20 20 0 0 1-7-28Z" fill={colors.tealSoft} stroke={colors.primary} strokeWidth="3" />
      <Rect x="118" y="72" width="52" height="68" rx="10" fill={colors.surface} stroke={colors.primary} strokeWidth="3" />
      <Rect x="126" y="84" width="36" height="40" rx="4" fill={colors.surfaceAlt} />
      <Line x1="136" y1="132" x2="152" y2="132" stroke={colors.muted} strokeWidth="4" strokeLinecap="round" />
      <Line x1="34" y1="118" x2="96" y2="22" stroke={colors.danger} strokeWidth="6" strokeLinecap="round" />
      <Circle cx="56" cy="128" r="3" fill={colors.amber} /><Circle cx="150" cy="44" r="3" fill={colors.amber} />
    </Svg>
  );
}

export function PrimaryButton({ title, onPress, loading, disabled, style, textStyle }) {
  const { colors } = useTheme();
  return (
    <TouchableOpacity disabled={disabled || loading} onPress={onPress} style={[styles.primary, { backgroundColor: colors.primary, opacity: disabled ? 0.5 : 1 }, style]} accessibilityRole="button">
      {loading ? <ActivityIndicator color={colors.inverseText} /> : <Text style={[styles.primaryText, { color: colors.inverseText }, textStyle]}>{title}</Text>}
    </TouchableOpacity>
  );
}
export function GhostButton({ title, onPress, disabled, style }) {
  const { colors } = useTheme();
  return (
    <TouchableOpacity disabled={disabled} onPress={onPress} style={[styles.ghost, { borderColor: colors.line, opacity: disabled ? 0.5 : 1 }, style]} accessibilityRole="button">
      <Text style={{ color: colors.primary, fontWeight: '700', fontSize: 15 }}>{title}</Text>
    </TouchableOpacity>
  );
}
export function Field({ label, ...props }) {
  const { colors } = useTheme();
  return (
    <View style={{ marginBottom: 14 }}>
      {!!label && <Text style={{ color: colors.textBody, fontWeight: '700', fontSize: 13, marginBottom: 6 }}>{label}</Text>}
      <TextInput
        placeholderTextColor={colors.faint}
        style={[styles.input, { backgroundColor: colors.surface, borderColor: colors.line, color: colors.text }]}
        {...props}
      />
    </View>
  );
}
export function Card({ children, style, onPress }) {
  const { colors } = useTheme();
  const body = <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.line }, style]}>{children}</View>;
  if (!onPress) return body;
  return <TouchableOpacity onPress={onPress} activeOpacity={0.85}>{body}</TouchableOpacity>;
}
export function EmptyState({ title, body, action }) {
  const { colors } = useTheme();
  return (
    <View style={{ alignItems: 'center', padding: 28 }}>
      <Text style={{ color: colors.text, fontSize: 17, fontWeight: '700', textAlign: 'center' }}>{title}</Text>
      {!!body && <Text style={{ color: colors.muted, fontSize: 13, lineHeight: 19, textAlign: 'center', marginTop: 8 }}>{body}</Text>}
      {action}
    </View>
  );
}
export function ProgressBar({ value, height = 8 }) {
  const { colors } = useTheme();
  const pct = Math.max(0, Math.min(100, Number(value) || 0));
  return (
    <View style={{ height, borderRadius: 999, backgroundColor: colors.line, overflow: 'hidden' }}>
      <View style={{ height: '100%', width: `${pct}%`, backgroundColor: colors.accent, borderRadius: 999 }} />
    </View>
  );
}
export function Chip({ label, selected, onPress }) {
  const { colors } = useTheme();
  return (
    <TouchableOpacity onPress={onPress} style={[styles.chip, { borderColor: selected ? colors.primary : colors.line, backgroundColor: selected ? colors.primary : colors.surface }]}>
      <Text style={{ color: selected ? colors.inverseText : colors.textBody, fontWeight: '700', fontSize: 13 }}>{label}</Text>
    </TouchableOpacity>
  );
}
export function ScreenHeader({ title, subtitle, right }) {
  const { colors } = useTheme();
  return (
    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 14 }}>
      <View style={{ flex: 1 }}>
        <Text style={{ color: colors.text, fontSize: 24, fontWeight: '800' }}>{title}</Text>
        {!!subtitle && <Text style={{ color: colors.muted, fontSize: 13, marginTop: 3, lineHeight: 18 }}>{subtitle}</Text>}
      </View>
      {right}
    </View>
  );
}
// Reusable question card: instant feedback + explanation (AI explanations via MarkdownText).
export function QuestionCard({ question, picked, onPick, showResult, indexLabel }) {
  const { colors } = useTheme();
  const options = getOptions(question);
  const answer = getAnswerIndex(question);
  const qText = getQuestionText(question);
  return (
    <View>
      {!!indexLabel && <Text style={{ color: colors.muted, fontWeight: '700', fontSize: 12, marginBottom: 8 }}>{indexLabel}</Text>}
      <Text style={{ color: colors.text, fontSize: 17, lineHeight: 24, fontWeight: '600', marginBottom: 14 }}>{qText}</Text>
      {options.map((opt, i) => {
        const isPicked = picked === i;
        const isAnswer = showResult && i === answer;
        const wrong = showResult && isPicked && i !== answer;
        const bg = isAnswer ? colors.successSoft : wrong ? colors.dangerSoft : isPicked ? colors.tealSoft : colors.surfaceAlt;
        const border = isAnswer ? colors.success : wrong ? colors.danger : isPicked ? colors.primary : colors.line;
        return (
          <TouchableOpacity
            key={i} disabled={showResult} onPress={() => onPick && onPick(i)}
            style={[styles.option, { backgroundColor: bg, borderColor: border }]}
          >
            <View style={[styles.optionLetter, { backgroundColor: border }]}>
              <Text style={{ color: colors.inverseText, fontWeight: '800', fontSize: 12 }}>{String.fromCharCode(65 + i)}</Text>
            </View>
            <Text style={{ flex: 1, color: colors.textBody, fontSize: 15, lineHeight: 20 }}>{opt}</Text>
            {isAnswer ? <Text style={{ color: colors.success, fontWeight: '800' }}>✓</Text> : null}
            {wrong ? <Text style={{ color: colors.danger, fontWeight: '800' }}>✕</Text> : null}
          </TouchableOpacity>
        );
      })}
      {showResult && question.explanation ? (
        <View style={[styles.explain, { backgroundColor: colors.amberSoft, borderColor: colors.amberBorder }]}>
          <Text style={{ color: colors.amberStrong, fontWeight: '800', fontSize: 12, marginBottom: 6 }}>EXPLANATION</Text>
          <MarkdownText text={question.explanation} />
        </View>
      ) : null}
    </View>
  );
}
export function AiNote({ online }) {
  const { colors } = useTheme();
  if (online) return null;
  return <Text style={{ color: colors.amberStrong, fontSize: 12, marginTop: 6 }}>AI features need internet — you are offline. Lessons, packs and practice still work.</Text>;
}
export { MarkdownText };

const styles = StyleSheet.create({
  primary: { borderRadius: 12, paddingVertical: 14, alignItems: 'center', justifyContent: 'center' },
  primaryText: { fontSize: 15, fontWeight: '700' },
  ghost: { borderRadius: 12, borderWidth: 1, paddingVertical: 12, alignItems: 'center', paddingHorizontal: 16 },
  input: { borderWidth: 1, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 12, fontSize: 15 },
  card: { borderWidth: 1, borderRadius: 16, padding: 16 },
  chip: { borderWidth: 1, borderRadius: 999, paddingHorizontal: 14, paddingVertical: 8, marginRight: 8, marginBottom: 8 },
  option: { flexDirection: 'row', alignItems: 'center', gap: 10, borderWidth: 1, borderRadius: 12, padding: 12, marginBottom: 10 },
  optionLetter: { width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  explain: { borderWidth: 1, borderRadius: 12, padding: 12, marginTop: 4 },
});
