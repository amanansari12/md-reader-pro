import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Marked } from 'marked';
import { createMathExtensions, createTableTokenizer, extractPlainFromTokens, isInlineCodeFormula, asciiMathToLatex, tryRenderInlineCodeFormula } from '../src/renderer/math.js';
import { parseNumericCell, deepMerge } from '../src/renderer/charts.js';
import { isMarkdownFileName, isImageFileName, getImageMimeType, scopedAssetMap, parseChromeDirHtml, inferFileRootUrl, buildTreeFromDirectoryHandle, loadSavedFileDirectoryFor, saveFileDirectoryMeta, SKIP_DIRS } from '../src/ui/directory.js';
import { resolveAssetUrl } from '../src/renderer/index.js';
import { normalizeMarkdownFileName } from '../src/ui/editor/file-io.js';
import { getCursorStats } from '../src/ui/editor/markdown-actions.js';
import { csvCell, extractCellText, tableToCsv } from '../src/ui/dom-utils.js';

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
marked.use({
  extensions: createMathExtensions(),
  tokenizer: {
    table: createTableTokenizer(),
  },
  renderer: {
    codespan({ text }) {
      return tryRenderInlineCodeFormula(text) || false;
    },
  },
});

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

  // Sibling folders sharing a filename must not produce a false rootUrl
  const siblingFiles = [{ name: 'README.md', webkitRelativePath: 'b/README.md' }];
  assert.equal(inferFileRootUrl(siblingFiles, 'file:///D:/Docs/a/README.md'), '');

  // Relative path strings + explicit folder name (used by showDirectoryPicker trees)
  assert.equal(
    inferFileRootUrl(['docs/guide.md', 'other.md'], 'file:///D:/My%20Notes/docs/guide.md', 'My Notes'),
    'file:///D:/My%20Notes/'
  );
  assert.equal(
    inferFileRootUrl(['README.md'], 'file:///D:/Docs/a/README.md', 'a'),
    'file:///D:/Docs/a/'
  );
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

test('currency amounts before inline math do not swallow the formula', () => {
  const cases = [
    'Price is $5 and formula is $x = 1$.',
    'Cost is $5-$10 for $n$ items.',
    '$19.99 and $n^2$ items.',
    'The value $x$ equals $5 and $y$ equals $10.',
  ];
  for (const input of cases) {
    const html = marked.parse(input);
    assert.ok(!html.includes('katex-error'), `Unexpected KaTeX error for "${input}": ${html}`);
    assert.ok(html.includes('class="mdr-math-inline"'), `Missing inline math for "${input}": ${html}`);
  }

  const escapedBackslash = marked.parse('Path\\\\$x$end');
  assert.ok(escapedBackslash.includes('class="mdr-math-inline"'), 'Literal \\\\ before $x$ should still parse math');
});

test('tables preserve unescaped pipes inside inline math and code spans', () => {
  const md = [
    '| Label | Dollar | Paren | Double |',
    '| --- | --- | --- | --- |',
    '| Abs | $|x|$ | \\(|y|\\) | $$|z|$$ |',
    '| Cond | $P(A|B)$ | \\(P(C|D)\\) | `a|b` |',
    '',
    'After table marker.',
  ].join('\n');

  const tokens = marked.lexer(md);
  const table = tokens.find((t) => t.type === 'table');
  assert.ok(table, 'Table should be parsed');
  assert.equal(table.header.length, 4);
  assert.equal(table.rows.length, 2);
  assert.equal(table.rows[0][1].text, '$|x|$');
  assert.equal(table.rows[0][2].text, '\\(|y|\\)');
  assert.equal(table.rows[0][3].text, '$$|z|$$');
  assert.equal(table.rows[1][1].text, '$P(A|B)$');
  assert.equal(table.rows[1][2].text, '\\(P(C|D)\\)');
  assert.equal(table.rows[1][3].text, '`a|b`');

  const html = marked.parse(md);
  assert.ok(!html.includes('katex-error'), `Unexpected KaTeX error in table: ${html}`);
  assert.ok(html.includes('<code>a|b</code>'), 'Inline code pipe should stay intact');
  assert.ok(html.includes('<p>After table marker.</p>'), 'Following paragraph must not be truncated');
});

test('styles.css keeps inline $$...$$ formulas inline', () => {
  const css = fs.readFileSync(path.join(DIST, 'styles.css'), 'utf8');
  assert.match(css, /^\.mdr-math-inline-display\s*\{[^}]*display:\s*inline-block/m);
  assert.match(css, /\.mdr-math-inline-display \.katex-display\s*\{[^}]*display:\s*inline-block/);
});

test('inline backtick formulas render with KaTeX while real code stays <code>', () => {
  const formulas = [
    'h_t = tanh( W·x_t + U·h_(t-1) + b )',
    'σ(x) = 1 / (1 + e^(-x))',
    'f_t = σ( W_f·[h_(t-1), x_t] + b_f )',
    'C_t = f_t ⊙ C_(t-1) + i_t ⊙ C̃_t',
    'softmax(z_i) = e^(z_i) / Σ_j e^(z_j)',
    'L = -Σ y_i · log(ŷ_i)',
    'Attention(Q, K, V) = softmax(Q·K^T / √d_k)·V',
    'P(A|B) = P(B|A)·P(A) / P(B)',
    'i_t',
    'f_t',
    'o_t',
    'h_t',
    'x_t',
    'W_f',
    'W_xh',
    'b_i',
    'd_k',
    'h_(t-1)',
    'C̃_t',
    'ŷ_i',
    'x^2',
    'W^T',
    'ℝ^d',
    'σ^2',
    'x²',
    'ΔW',
    '∇L',
  ];
  for (const f of formulas) {
    assert.equal(isInlineCodeFormula(f), true, `Expected formula detection for: ${f}`);
    const html = marked.parse(`Formula: \`${f}\``);
    assert.ok(html.includes('class="mdr-math-inline"'), `Expected KaTeX output for: ${f} -> ${html}`);
    assert.ok(!html.includes('katex-error'), `Unexpected KaTeX error for: ${f}`);
  }

  assert.equal(asciiMathToLatex('h_t = tanh( W·x_t + U·h_(t-1) + b )'), 'h_t = \\tanh( W \\cdot x_t + U \\cdot h_{t-1} + b )');

  const tableHtml = marked.parse('| Layer | Formula |\n| --- | --- |\n| RNN | `h_t = tanh( W·x_t + U·h_(t-1) + b )` |\n| Bayes | `P(A|B) = P(B|A)·P(A) / P(B)` |');
  assert.ok(!tableHtml.includes('katex-error'), `Unexpected table KaTeX error: ${tableHtml}`);
  assert.equal((tableHtml.match(/class="mdr-math-inline"/g) || []).length, 2);

  const codeSpans = [
    '$HOME',
    '$PATH',
    '\\[ ... \\]',
    'a|b',
    'O(n)',
    'tanh(x)',
    'user_id',
    'user_id = 42',
    'x_id',
    'id_1',
    'const x = a_1 + b_2',
    'res = math.tanh(x)',
    'foo_bar = baz_qux',
    'npm run build',
    'src/renderer/math.js',
    'a = b == c',
  ];
  for (const c of codeSpans) {
    assert.equal(isInlineCodeFormula(c), false, `Code span falsely detected as formula: ${c}`);
    const html = marked.parse(`\`${c}\``);
    assert.ok(html.includes('<code>'), `Expected <code> output for: ${c} -> ${html}`);
  }
});

test('editor helpers normalize markdown filenames and compute cursor stats', () => {
  assert.equal(normalizeMarkdownFileName('notes'), 'notes.md');
  assert.equal(normalizeMarkdownFileName('guide.markdown'), 'guide.markdown');
  assert.equal(normalizeMarkdownFileName(''), 'document.md');

  const stats = getCursorStats({
    value: 'Hello world\nSecond line here',
    selectionStart: 18,
    selectionEnd: 23,
  });
  assert.equal(stats.line, 2);
  assert.equal(stats.col, 7);
  assert.equal(stats.lines, 2);
  assert.equal(stats.words, 5);
  assert.equal(stats.selected, 5);
});

test('CSV helpers escape commas/quotes/newlines and avoid duplicating KaTeX math', () => {
  assert.equal(csvCell('12,400'), '"12,400"');
  assert.equal(csvCell('Say "hi"'), '"Say ""hi"""');
  assert.equal(csvCell('line 1\r\nline 2'), 'line 1 line 2');
  assert.equal(csvCell('plain'), 'plain');

  const katexCell = {
    textContent: 'x2x^2',
    querySelector(sel) {
      return sel === '.katex' ? {} : null;
    },
    cloneNode() {
      let replacedText = null;
      return {
        querySelectorAll(sel) {
          if (sel === '.katex') {
            return [
              {
                querySelector(inner) {
                  return inner === 'annotation[encoding="application/x-tex"]'
                    ? { textContent: 'x^2' }
                    : null;
                },
                replaceWith(val) {
                  replacedText = val;
                },
              },
            ];
          }
          return [];
        },
        get textContent() {
          return replacedText ?? '';
        },
      };
    },
  };
  assert.equal(extractCellText(katexCell), 'x^2');

  const mockTable = {
    querySelectorAll(sel) {
      if (sel === ':scope > thead > tr > th, :scope > thead > tr > td') {
        return [{ textContent: 'Month' }, { textContent: 'Formula' }, { textContent: 'Sales ($)' }];
      }
      if (sel === ':scope > tbody > tr') {
        return [
          {
            querySelectorAll() {
              return [{ textContent: 'Jan' }, katexCell, { textContent: '12,400' }];
            },
          },
        ];
      }
      return [];
    },
  };
  assert.equal(
    tableToCsv(mockTable),
    'Month,Formula,Sales ($)\nJan,x^2,"12,400"'
  );
});

async function testAsync(name, fn) {
  await fn();
  passed++;
  console.log(`  PASS: ${name}`);
}

await testAsync('buildTreeFromDirectoryHandle attaches file:// URLs when currentFileUrl is inside folder', async () => {
  const mockHandle = {
    name: 'My Notes',
    async *entries() {
      yield ['first.md', { kind: 'file', name: 'first.md' }];
      yield ['second file.md', { kind: 'file', name: 'second file.md' }];
      yield [
        'sub',
        {
          kind: 'directory',
          name: 'sub',
          async *entries() {
            yield ['nested.md', { kind: 'file', name: 'nested.md' }];
          },
        },
      ];
    },
  };
  const tree = await buildTreeFromDirectoryHandle(mockHandle, null, 'file:///D:/My%20Notes/first.md');
  assert.equal(tree.rootUrl, 'file:///D:/My%20Notes/');
  const second = tree.children.find((n) => n.name === 'second file.md');
  const sub = tree.children.find((n) => n.kind === 'dir' && n.name === 'sub');
  assert.equal(second?.url, 'file:///D:/My%20Notes/second%20file.md');
  assert.equal(sub?.children?.[0]?.url, 'file:///D:/My%20Notes/sub/nested.md');

  // Unrelated folder must not attach fake file:// URLs
  const unrelated = await buildTreeFromDirectoryHandle(mockHandle, null, 'file:///C:/Other/first.md');
  assert.equal(unrelated.rootUrl, '');
  assert.equal(unrelated.children.find((n) => n.name === 'second file.md')?.url, undefined);
});

await testAsync('loadSavedFileDirectoryFor ignores auto/legacy ancestors and enforces manual flag and slash boundary', async () => {
  const store = { savedFileDirectories: [] };
  const prevChrome = globalThis.chrome;
  globalThis.chrome = {
    storage: {
      local: {
        async get(defaults) {
          return { ...defaults, ...store };
        },
        async set(patch) {
          Object.assign(store, patch);
        },
      },
    },
  };
  try {
    // Legacy/auto-saved Downloads/ directory (no manual flag)
    await saveFileDirectoryMeta({
      rootName: 'Downloads',
      rootUrl: 'file:///C:/Users/Test/Downloads/',
      fileCount: 2,
      children: [{ kind: 'file', name: 'old.md', path: 'old.md', url: 'file:///C:/Users/Test/Downloads/old.md' }],
    });
    assert.equal(
      await loadSavedFileDirectoryFor('file:///C:/Users/Test/Downloads/my-folder/notes.md'),
      null,
      'Legacy/auto-saved Downloads/ must not hijack Downloads/my-folder/notes.md'
    );
    assert.equal(
      await loadSavedFileDirectoryFor('file:///C:/Users/Test/Downloads/old.md'),
      null,
      'Legacy/auto-saved Downloads/ must not be restored automatically'
    );

    // Manually chosen folder without trailing slash must not match sibling prefix
    await saveFileDirectoryMeta({
      rootName: 'doc',
      rootUrl: 'file:///C:/Users/Test/doc',
      manual: true,
      fileCount: 1,
      children: [{ kind: 'file', name: 'a.md', path: 'a.md', url: 'file:///C:/Users/Test/doc/a.md' }],
    });
    assert.equal(
      await loadSavedFileDirectoryFor('file:///C:/Users/Test/docs/notes.md'),
      null,
      'Manual folder without trailing slash must not match sibling prefix'
    );

    // Manually chosen folder matches files inside it, preferring deepest root
    await saveFileDirectoryMeta({
      rootName: 'docs',
      rootUrl: 'file:///C:/Users/Test/docs/',
      manual: true,
      fileCount: 1,
      children: [{ kind: 'file', name: 'index.md', path: 'index.md', url: 'file:///C:/Users/Test/docs/index.md' }],
    });
    await saveFileDirectoryMeta({
      rootName: 'guides',
      rootUrl: 'file:///C:/Users/Test/docs/guides/',
      manual: true,
      fileCount: 1,
      children: [{ kind: 'file', name: 'setup.md', path: 'setup.md', url: 'file:///C:/Users/Test/docs/guides/setup.md' }],
    });
    const matched = await loadSavedFileDirectoryFor('file:///C:/Users/Test/docs/guides/setup.md');
    assert.equal(matched?.rootName, 'guides');
    assert.equal(matched?.manual, true);
  } finally {
    globalThis.chrome = prevChrome;
  }
});

test('resolveAssetUrl handles encoded backslashes, relative paths, queries/hashes, and Windows absolute paths', () => {
  const baseUrl = 'file:///D:/My%20Docs/sub/guide.md';
  assert.equal(
    resolveAssetUrl('images%5Cpic.png', baseUrl, null),
    'file:///D:/My%20Docs/sub/images/pic.png'
  );
  assert.equal(
    resolveAssetUrl('.%5Cimages%5Cpic.png', baseUrl, null),
    'file:///D:/My%20Docs/sub/images/pic.png'
  );
  assert.equal(
    resolveAssetUrl('images/item%20%231.png?v=2#top', baseUrl, null),
    'file:///D:/My%20Docs/sub/images/item%20%231.png?v=2#top'
  );
  assert.equal(
    resolveAssetUrl('C:%5Cdocs%5Cpic.png', baseUrl, null),
    'file:///C:/docs/pic.png'
  );
  assert.equal(
    resolveAssetUrl('D:/docs/my pic.png', baseUrl, null),
    'file:///D:/docs/my%20pic.png'
  );

  const assets = new Map([
    ['assets/pic.png', 'blob:root-pic'],
    ['docs/assets/pic.png', 'blob:docs-pic'],
    ['images/item #1.png', 'blob:hash-pic'],
    ['images/banner.svg', 'blob:svg-banner'],
  ]);
  assert.equal(resolveAssetUrl('images%5Cbanner.svg', '', assets), 'blob:svg-banner');
  assert.equal(resolveAssetUrl('.%5Cimages%5Cbanner.svg', '', assets), 'blob:svg-banner');
  assert.equal(resolveAssetUrl('././images/banner.svg?v=1#center', '', assets), 'blob:svg-banner');
  assert.equal(resolveAssetUrl('images/item%20%231.png#center', '', assets), 'blob:hash-pic');
  assert.equal(resolveAssetUrl('/assets/pic.png', '', assets, 'docs/guide.md'), 'blob:root-pic');
  assert.equal(resolveAssetUrl('./assets/pic.png', '', assets, 'docs/guide.md'), 'blob:docs-pic');
  assert.equal(resolveAssetUrl('../assets/pic.png', '', assets, 'docs/guide.md'), 'blob:root-pic');

  assert.equal(getImageMimeType('banner.SVG'), 'image/svg+xml');
  assert.equal(getImageMimeType('photo.webp'), 'image/webp');
  assert.equal(getImageMimeType('notes.md'), '');
});

test('print styles preserve theme colors and avoid giant table/code gaps', () => {
  const css = fs.readFileSync(path.join(DIST, 'styles.css'), 'utf8');
  const printStart = css.lastIndexOf('@media print');
  assert.ok(printStart >= 0, 'Missing @media print block in dist/styles.css');
  const printCss = css.slice(printStart);
  assert.ok(printCss.includes('print-color-adjust: exact'), 'Missing print-color-adjust: exact');
  assert.ok(!printCss.includes('#ffffff !important'), 'Print CSS must not hardcode white background');
  assert.ok(!printCss.includes('#000000 !important'), 'Print CSS must not hardcode black text');
  assert.ok(printCss.includes('display: table-header-group'), 'Table headers should repeat across pages');
  assert.ok(
    !printCss.match(/\.mdr-table-card[^}]*break-inside:\s*avoid/),
    '.mdr-table-card must not use break-inside: avoid (causes giant gaps)'
  );
  assert.ok(
    !printCss.match(/\.mdr-code-block[^}]*break-inside:\s*avoid/),
    '.mdr-code-block must not use break-inside: avoid (causes giant gaps)'
  );
  assert.ok(css.includes('@page mdr-print-dark'), 'Missing dark print page rule');
  assert.ok(css.includes('@page mdr-print-light'), 'Missing light print page rule');
});

console.log(`\nAll ${passed} smoke tests passed!`);
