import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Marked } from 'marked';
import { createMathExtensions, extractPlainFromTokens } from '../src/renderer/math.js';
import { parseNumericCell, deepMerge } from '../src/renderer/charts.js';
import { isMarkdownFileName, isImageFileName, scopedAssetMap, parseChromeDirHtml, inferFileRootUrl, SKIP_DIRS } from '../src/ui/directory.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, '..');
const DIST = path.join(ROOT, 'dist');

let passed = 0;
function test(name, fn) {
  fn();
  passed++;
  console.log(`  PASS: ${name}`);
}

console.log('Running MD Reader Pro smoke tests...\n');

// 1. Dist structure & manifest integrity
test('manifest.json exists and is valid MV3', () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(DIST, 'manifest.json'), 'utf8'));
  assert.equal(manifest.manifest_version, 3);
  assert.ok(manifest.action?.default_popup);
  assert.ok(fs.existsSync(path.join(DIST, manifest.action.default_popup)));
  assert.ok(fs.existsSync(path.join(DIST, manifest.background.service_worker)));
  for (const iconPath of Object.values(manifest.icons)) {
    assert.ok(fs.existsSync(path.join(DIST, iconPath)), `Missing icon: ${iconPath}`);
  }
  for (const cs of manifest.content_scripts) {
    for (const js of cs.js || []) {
      assert.ok(fs.existsSync(path.join(DIST, js)), `Missing content script: ${js}`);
    }
    for (const css of cs.css || []) {
      assert.ok(fs.existsSync(path.join(DIST, css)), `Missing content css: ${css}`);
    }
  }
});

test('all KaTeX woff2 fonts copied and CSS rewritten', () => {
  const fontsDir = path.join(DIST, 'fonts');
  const fonts = fs.readdirSync(fontsDir).filter((f) => f.endsWith('.woff2'));
  assert.ok(fonts.length >= 20, `Expected >=20 woff2 fonts, got ${fonts.length}`);
  const css = fs.readFileSync(path.join(DIST, 'styles.css'), 'utf8');
  assert.equal((css.match(/url\(fonts\//g) || []).length, 0, 'Found stray relative url(fonts/) in styles.css');
  assert.ok(css.includes('.katex'), 'Missing KaTeX styles');
  assert.ok(css.includes('.hljs'), 'Missing highlight.js styles');
});

test('extension scripts contain no unsafe eval() calls', () => {
  for (const file of ['background.js', 'popup.js', 'viewer.js', 'content.js']) {
    const src = fs.readFileSync(path.join(DIST, file), 'utf8');
    const evalHits = (src.match(/\beval\s*\(/g) || []).length;
    const fnHits = (src.match(/new\s+Function\s*\(/g) || []).length;
    console.log(`    [bundle] ${file}: ${(src.length / 1024).toFixed(1)} KB, eval=${evalHits}, new Function=${fnHits}`);
    assert.equal(evalHits, 0, `${file} contains eval()`);
    assert.equal(fnHits, 0, `${file} contains new Function()`);
  }
});

// 2. LaTeX math parsing with marked + KaTeX
const marked = new Marked({ gfm: true });
marked.use({ extensions: createMathExtensions() });

test('inline $...$ math renders with KaTeX', () => {
  const html = marked.parse('Euler: $e^{i\\pi} + 1 = 0$ done.');
  assert.ok(html.includes('katex'), 'Should render KaTeX');
  assert.ok(html.includes('mdr-math-inline'));
  assert.ok(html.includes('done.'));
});

test('inline \\(...\\) math renders with KaTeX', () => {
  const html = marked.parse('Solve \\(ax^2 + bx + c = 0\\).');
  assert.ok(html.includes('katex'));
  assert.ok(html.includes('mdr-math-inline'));
});

test('block $$...$$ math renders in display mode', () => {
  const html = marked.parse('$$\n\\int_{-\\infty}^{\\infty} e^{-x^2} dx = \\sqrt{\\pi}\n$$');
  assert.ok(html.includes('mdr-math-block'));
  assert.ok(html.includes('katex-display'));
});

test('block \\[...\\] and \\begin{align*}...\\end{align*} render in display mode', () => {
  const h1 = marked.parse('\\[\nE = mc^2\n\\]');
  assert.ok(h1.includes('mdr-math-block'));
  const h2 = marked.parse('\\begin{align*}\na &= b + c \\\\\nd &= e + f\n\\end{align*}');
  assert.ok(h2.includes('mdr-math-block'));
  assert.ok(h2.includes('katex-display'));
});

test('currency amounts and code blocks are NOT treated as math', () => {
  const price = marked.parse('Prices are \\$49 or $5 and $10 today.');
  assert.ok(!price.includes('katex'), `Currency falsely rendered as KaTeX: ${price}`);

  const codeInline = marked.parse('Use `$HOME` and `$PATH` variables.');
  assert.ok(!codeInline.includes('katex'), `Inline code falsely rendered as KaTeX: ${codeInline}`);

  const codeBlock = marked.parse('```bash\necho $FOO $BAR\n$$not math$$\n```');
  assert.ok(!codeBlock.includes('katex'), `Code block falsely rendered as KaTeX: ${codeBlock}`);
});

test('prose mentioning \\[ ... \\] does not swallow following math block', () => {
  const md = 'Matrix with `\\[ ... \\]`:\n\n\\[\nR_z = \\begin{bmatrix} 1 & 0 \\\\ 0 & 1 \\end{bmatrix}\n\\]\n';
  const html = marked.parse(md);
  assert.ok(html.includes('<code>\\[ ... \\]</code>'), 'Inline code should stay intact');
  assert.ok(html.includes('katex-display'), 'Real display equation should render with KaTeX');
  assert.ok(!html.includes('katex-error'), 'Should not produce KaTeX error');
});

test('math with underscores/asterisks is not mangled by Markdown emphasis', () => {
  const html = marked.parse('Compute $x_1 + x_2 = a * b * c$ now.');
  assert.ok(!html.includes('<em>'), `Underscore/asterisk mangled into <em>: ${html}`);
  assert.ok(html.includes('katex'));
});

// 3. Numeric table cell parsing for Table Charts & sorting
test('parseNumericCell handles currencies, percents, commas, negatives', () => {
  assert.equal(parseNumericCell('142'), 142);
  assert.equal(parseNumericCell('$1,234.50'), 1234.5);
  assert.equal(parseNumericCell('€99.9'), 99.9);
  assert.equal(parseNumericCell('42.5%'), 42.5);
  assert.equal(parseNumericCell('(120)'), -120);
  assert.equal(parseNumericCell('-18.4'), -18.4);
  assert.equal(parseNumericCell('Q1 2026'), null);
  assert.equal(parseNumericCell('—'), null);
  assert.equal(parseNumericCell(''), null);
});

// 4. Directory helper checks
test('directory helpers recognize markdown/image files and scope relative asset paths', () => {
  assert.equal(isMarkdownFileName('README.md'), true);
  assert.equal(isMarkdownFileName('notes.MARKDOWN'), true);
  assert.equal(isMarkdownFileName('photo.png'), false);
  assert.equal(isImageFileName('diagram.svg'), true);
  assert.equal(isImageFileName('chart.webp'), true);

  const base = new Map([['docs/img/pic.png', 'blob:1'], ['root.png', 'blob:2']]);
  const scoped = scopedAssetMap(base, 'docs/guide.md');
  assert.equal(scoped.get('img/pic.png'), 'blob:1');
  assert.equal(scoped.get('docs/img/pic.png'), 'blob:1');

  const dirHtml = `
    <script>addRow("notes","notes",1,0,"0 B",1700000000,"12/19/26");</script>
    <script>addRow("README.md","README.md",0,120,"120 B",1700000000,"12/19/26");</script>
  `;
  const parsed = parseChromeDirHtml(dirHtml, 'file:///D:/docs/');
  assert.equal(parsed.length, 2);
  assert.equal(parsed[0].isDir, true);
  assert.equal(parsed[0].url, 'file:///D:/docs/notes/');
  assert.equal(parsed[1].url, 'file:///D:/docs/README.md');

  // Verify root URL inference for saved file:// directories across reloads
  const fakeFiles = [
    { name: 'guide.md', webkitRelativePath: 'My Notes/docs/guide.md' },
    { name: 'other.md', webkitRelativePath: 'My Notes/other.md' },
  ];
  const rootUrl = inferFileRootUrl(fakeFiles, 'file:///D:/My%20Notes/docs/guide.md');
  assert.equal(rootUrl, 'file:///D:/My%20Notes/');
});

// 5. Static HTML check (no inline scripts in MV3 pages)
test('MV3 HTML pages contain no inline scripts', () => {
  for (const page of ['popup.html', 'viewer.html']) {
    const html = fs.readFileSync(path.join(DIST, page), 'utf8');
    const inlineScripts = html.match(/<script(?![^>]*src=)[^>]*>/gi) || [];
    assert.equal(inlineScripts.length, 0, `${page} has inline <script>`);
  }
});

// 6. Regression tests for hardening & fixes
test('deepMerge blocks prototype pollution keys', () => {
  const malicious = JSON.parse('{"__proto__":{"polluted":true},"constructor":{"prototype":{"bad":true}},"ok":1}');
  const merged = deepMerge({ base: true }, malicious);
  assert.equal(merged.base, true);
  assert.equal(merged.ok, 1);
  assert.equal(({}).polluted, undefined);
  assert.equal(({}).bad, undefined);
});

test('manifest match patterns stay consistent across protocols and SKIP_DIRS is exported', () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(DIST, 'manifest.json'), 'utf8'));
  const matches = manifest.content_scripts[0].matches;
  for (const proto of ['file://', 'http://', 'https://']) {
    for (const ext of ['.md', '.MD', '.Md', '.markdown', '.Markdown', '.MARKDOWN', '.mkdn', '.mdtxt']) {
      assert.ok(matches.includes(`${proto}*/*${ext}`), `Missing match pattern for ${proto}*/*${ext}`);
    }
  }
  assert.ok(SKIP_DIRS.has('node_modules'));
  assert.ok(SKIP_DIRS.has('.git'));
});

test('extractPlainFromTokens extracts clean heading text for LaTeX formulas', () => {
  const tokens = marked.lexer('## Euler $e^{i\\pi} + 1 = 0$ & \\(E = mc^2\\) with `O(n)`');
  const heading = tokens.find((t) => t.type === 'heading');
  assert.ok(heading);
  assert.equal(extractPlainFromTokens(heading.tokens), 'Euler e^{i\\pi} + 1 = 0 & E = mc^2 with O(n)');

  const linkHeading = marked.lexer('### [Formula $$x^2$$](#ref)')[0];
  assert.equal(extractPlainFromTokens(linkHeading.tokens), 'Formula x^2');
});

console.log(`\nAll ${passed} smoke tests passed!`);
