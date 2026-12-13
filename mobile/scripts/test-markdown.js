/* Node unit test for src/markdown.js — run: node scripts/test-markdown.js
   The parser is pure (no RN). We load it by stripping ESM `export` keywords,
   since this repo is CommonJS for node checks while Metro handles ESM in-app. */
const fs = require('fs');
const path = require('path');
const assert = require('assert');

const srcPath = path.join(__dirname, '..', 'src', 'markdown.js');
let code = fs.readFileSync(srcPath, 'utf8');
code = code.replace(/export\s+function\s+/g, 'function ');
code += '\nmodule.exports = { parseInline, parseMarkdown, segmentsToPlainText };\n';
const mod = { exports: {} };
new Function('module', 'exports', code)(mod, mod.exports);
const { parseInline, parseMarkdown, segmentsToPlainText } = mod.exports;

function segs(text) { return parseInline(text); }
function findSeg(text, flags) {
  return segs(text).find((s) => Object.keys(flags).every((k) => s[k] === flags[k]) && s.text.trim().length > 1);
}

// 1. Spec sample: bold + italic + literal multiplication.
const sample = '**Requirements check** - UNILAG cut-off: 200. *Physics* is missing. 3 * 4 = 12 stays literal.';
const inline = segs(sample);
assert.ok(inline.some((s) => s.bold && s.text === 'Requirements check'), 'bold segment wrong: ' + JSON.stringify(inline));
assert.ok(inline.some((s) => s.italic && s.text === 'Physics'), 'italic segment wrong: ' + JSON.stringify(inline));
assert.ok(!inline.some((s) => s.italic && /4/.test(s.text)), 'multiplication must not become italic');
const rendered = inline.map((s) => s.text).join('');
assert.strictEqual(rendered, sample.replace(/\*\*/g, '').replace(/\*Physics\*/g, 'Physics'));
assert.ok(rendered.includes('3 * 4 = 12'), 'multiplication must stay literal with *: ' + rendered);

// 2. Headings, bullets, numbered, code.
const doc = '#\n## Big title\n### Small\n- first point\n• second point\n1. step one\n2) step two\nUse `H2SO4` here.\n\nNext para with **bold** and *gentle* text.';
const blocks = parseMarkdown('## Big title\n### Small\n# Top\n- first point\n• second point\n1. step one\n2) step two\nUse `H2SO4` here.\n\nNext **bold** para.');
assert.strictEqual(blocks[0].type, 'heading'); assert.strictEqual(blocks[0].level, 2);
assert.strictEqual(blocks[1].type, 'heading'); assert.strictEqual(blocks[1].level, 3);
assert.strictEqual(blocks[2].type, 'heading'); assert.strictEqual(blocks[2].level, 1);
assert.strictEqual(blocks[3].type, 'bullet'); assert.strictEqual(blocks[4].type, 'bullet');
assert.strictEqual(blocks[5].type, 'numbered'); assert.strictEqual(blocks[5].prefix, '1.');
assert.strictEqual(blocks[6].type, 'numbered'); assert.strictEqual(blocks[6].prefix, '2)');
assert.ok(blocks[7].segments.some((s) => s.code && s.text === 'H2SO4'), 'code segment missing');
assert.ok(blocks[9].segments.some((s) => s.bold && s.text === 'bold'), 'para bold missing');

// 3. Multiplication edge cases stay literal; spaced asterisks are not italic.
for (const t of ['3 * 4 = 12', 'a * b', '2 * 3 * 4 = 24', '* not italic *']) {
  const ss = segs(t);
  assert.ok(!ss.some((s) => s.italic), 'should not italicise: ' + t + ' -> ' + JSON.stringify(ss));
  assert.strictEqual(ss.map((s) => s.text).join(''), t);
}
// Proper italic still works mid-sentence.
assert.ok(findSeg('This is *really* important', { italic: true }), 'mid-sentence italic missing');

// 4. No stray markdown markers remain in rendered plain text for typical AI output.
const aiBlock = parseMarkdown(doc);
const plain = segmentsToPlainText(aiBlock);
assert.ok(!plain.includes('**'), 'plain text still contains **: ' + plain);
assert.ok(!plain.includes('`'), 'plain text still contains backtick: ' + plain);
assert.ok(!/^##/m.test(plain), 'plain text still contains heading markers');

console.log('test-markdown: ALL PASS');
console.log(' sample rendered:', JSON.stringify(rendered));
console.log(' blocks:', blocks.map((b) => `${b.type}${b.level ? '(h' + b.level + ')' : ''}`).join(' '));
