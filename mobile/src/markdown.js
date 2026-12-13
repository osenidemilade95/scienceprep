// Pure markdown-ish parser for AI text -> blocks of styled segments.
// No RN / JSX here so this logic is node-testable (scripts/test-markdown.js).
// Safety: input is plain text from the server. Never HTML, never WebView.
// Rules:
//  **bold**        -> bold segment            (also ***bold italic***)
//  *italic*        -> italic segment, ONLY if opening * is not followed by
//                     whitespace and closing * is not preceded by whitespace
//                     (same line) — so "3 * 4 = 12" stays literal.
//  `code`          -> code segment
//  # / ## / ###    -> heading block (level capped at 3)
//  "- " / "• "     -> bullet block
//  "1. " / "1) "   -> numbered block (prefix kept, readable)
//  blank line      -> spacer block
// Segment: { text, bold, italic, code }

function pushLiteral(segments, ch) {
  const last = segments[segments.length - 1];
  if (last && !last.bold && !last.italic && !last.code) last.text += ch;
  else segments.push({ text: ch, bold: false, italic: false, code: false });
}
function pushSegment(segments, text, flags) {
  if (!text) return;
  segments.push({ text, bold: !!flags.bold, italic: !!flags.italic, code: !!flags.code });
}

export function parseInline(line) {
  const s = String(line == null ? '' : line);
  const segments = [];
  let i = 0;
  while (i < s.length) {
    // ***bold italic***
    if (s.startsWith('***', i)) {
      const end = s.indexOf('***', i + 3);
      if (end > i + 3) { pushSegment(segments, s.slice(i + 3, end), { bold: true, italic: true }); i = end + 3; continue; }
    }
    // **bold**
    if (s.startsWith('**', i)) {
      const end = s.indexOf('**', i + 2);
      if (end > i + 2) { pushSegment(segments, s.slice(i + 2, end), { bold: true }); i = end + 2; continue; }
    }
    // `code`
    if (s[i] === '`') {
      const end = s.indexOf('`', i + 1);
      if (end > i + 1) { pushSegment(segments, s.slice(i + 1, end), { code: true }); i = end + 1; continue; }
    }
    // *italic* — guarded so multiplication ("3 * 4") is never mangled.
    if (s[i] === '*') {
      const nextCh = s[i + 1];
      const openOk = nextCh != null && !/\s/.test(nextCh) && nextCh !== '*';
      if (openOk) {
        let found = -1;
        for (let j = i + 1; j < s.length; j += 1) {
          if (s[j] === '*') {
            const prevCh = s[j - 1];
            const content = s.slice(i + 1, j);
            if (prevCh != null && !/\s/.test(prevCh) && content.length > 0 && !content.includes('*')) {
              found = j; break;
            }
            if (prevCh != null && /\s/.test(prevCh)) break; // "*foo *" is not italic; stop
          }
        }
        if (found > i + 1) {
          pushSegment(segments, s.slice(i + 1, found), { italic: true });
          i = found + 1; continue;
        }
      }
      pushLiteral(segments, s[i]); i += 1; continue;
    }
    pushLiteral(segments, s[i]); i += 1;
  }
  return segments;
}

export function parseMarkdown(text) {
  const raw = String(text == null ? '' : text).replace(/\r\n?/g, '\n');
  const lines = raw.split('\n');
  const blocks = [];
  for (const line of lines) {
    if (!line.trim()) { blocks.push({ type: 'blank', segments: [] }); continue; }
    const heading = line.match(/^\s*(#{1,6})\s+(.*)$/);
    if (heading) {
      blocks.push({ type: 'heading', level: Math.min(heading[1].length, 3), segments: parseInline(heading[2].trim()) });
      continue;
    }
    const bullet = line.match(/^\s*[-•]\s+(.*)$/);
    if (bullet) { blocks.push({ type: 'bullet', segments: parseInline(bullet[1]) }); continue; }
    const numbered = line.match(/^\s*(\d+[.)])\s+(.*)$/);
    if (numbered) { blocks.push({ type: 'numbered', prefix: numbered[1], segments: parseInline(numbered[2]) }); continue; }
    blocks.push({ type: 'paragraph', segments: parseInline(line) });
  }
  // Trim leading/trailing blanks.
  while (blocks.length && blocks[0].type === 'blank') blocks.shift();
  while (blocks.length && blocks[blocks.length - 1].type === 'blank') blocks.pop();
  return blocks;
}

export function segmentsToPlainText(blocks) {
  const list = Array.isArray(blocks) ? blocks : parseMarkdown(blocks);
  return list.map((b) => {
    const t = (b.segments || []).map((seg) => seg.text).join('');
    if (b.type === 'bullet') return `• ${t}`;
    if (b.type === 'numbered') return `${b.prefix} ${t}`;
    return t;
  }).join('\n');
}
