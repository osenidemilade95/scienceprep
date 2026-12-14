import React, { useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../theme';
import { parseMarkdown } from '../markdown';

export { parseMarkdown } from '../markdown';

// Renders AI markdown as pure RN <Text> spans — never raw ** / * / ` in the UI,
// and never HTML/WebView (server text is plain text; this is display-only parsing).
export default function MarkdownText({ children, text, style, headingStyle, bulletColor, selectable }) {
  const { colors } = useTheme();
  const source = text != null ? text : children;
  const blocks = useMemo(() => {
    try { return parseMarkdown(source == null ? '' : String(source)); }
    catch (_) { return [{ type: 'text', segments: [{ text: source == null ? '' : String(source) }] }]; }
  }, [source]);

  const inline = (segments, baseStyle) => segments.map((seg, idx) => {
    const segStyle = [
      baseStyle,
      seg.bold ? styles.bold : null,
      seg.italic ? styles.italic : null,
      seg.code ? [styles.code, { color: colors.primary, backgroundColor: colors.surfaceAlt }] : null,
    ];
    return (<Text key={idx} style={segStyle} selectable={selectable}>{seg.text}</Text>);
  });

  if (!blocks.length) return null;
  return (
    <View>
      {blocks.map((block, bi) => {
        if (block.type === 'blank') return <View key={bi} style={styles.blank} />;
        if (block.type === 'heading') {
          const size = block.level <= 1 ? 19 : block.level === 2 ? 17 : 15;
          return (
            <Text key={bi} selectable={selectable} style={[styles.heading, { fontSize: size, lineHeight: size + 5, color: colors.text }, headingStyle]}>
              {inline(block.segments, null)}
            </Text>
          );
        }
        if (block.type === 'bullet') {
          return (
            <View key={bi} style={styles.row}>
              <Text style={[styles.bullet, { color: bulletColor || colors.accent }]}>{'•'}</Text>
              <Text selectable={selectable} style={[styles.body, { color: colors.textBody }, style]}>{inline(block.segments, null)}</Text>
            </View>
          );
        }
        if (block.type === 'numbered') {
          return (
            <View key={bi} style={styles.row}>
              <Text style={[styles.numbered, { color: bulletColor || colors.accent }]}>{block.prefix}</Text>
              <Text selectable={selectable} style={[styles.body, { color: colors.textBody }, style]}>{inline(block.segments, null)}</Text>
            </View>
          );
        }
        return (
          <Text key={bi} selectable={selectable} style={[styles.body, { color: colors.textBody }, style]}>
            {inline(block.segments, null)}
          </Text>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  body: { fontSize: 14, lineHeight: 21, marginBottom: 6 },
  heading: { fontWeight: '700', marginTop: 8, marginBottom: 6 },
  blank: { height: 8 },
  bold: { fontWeight: '700' },
  italic: { fontStyle: 'italic' },
  code: { fontFamily: 'monospace', fontSize: 13 },
  row: { flexDirection: 'row', marginBottom: 6, paddingRight: 4 },
  bullet: { width: 18, fontSize: 14, lineHeight: 21, fontWeight: '700' },
  numbered: { minWidth: 26, fontSize: 14, lineHeight: 21, fontWeight: '700' },
});
