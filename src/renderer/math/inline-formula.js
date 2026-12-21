import katex from 'katex';

const STANDALONE_MATH_VAR_RE = /^[a-zA-Zα-ωΑ-Ωℝℕℤℚℂ𝔼ℙℓ][\u0302\u0303\u0304\u0307\u0308]?(?:(?:_(?:\([^()]+\)|\{[^{}]+\}|[0-9]{1,3}|[a-zA-Z]|ij|jk|kl|mn|pq|xh|hh|hy|ih|fh|oh|ch|hx|hz|xz|yz))|(?:\^(?:\([^()]+\)|\{[^{}]+\}|[+-]?[a-zA-Z0-9*]+))|['′]|[⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻ⁿᵀⁱ₀₁₂₃₄₅₆₇₈₉₊₋ₜᵢⱼₖₙₘ]+){1,3}$/;
const STANDALONE_VAR_EXTRA_RE = /^(?:[a-zA-Zα-ωΑ-Ω][\u0302\u0303\u0304\u0307\u0308]?(?:_[a-zA-Z0-9])?['′]|\u0394[a-zA-Zα-ωΑ-Ω]|\u2207[a-zA-Zα-ωΑ-Ω])$/;
const UNICODE_MATH_SYMBOLS_RE = /[·⋅×÷±∓≈≠≤≥∝∞∑∏∫∬∮∂∇√∈∉⊂⊃⊆⊇∪∩∀∃→←↔⇒⇔⊙⊗⊕∥⊥⟨⟩‖∗−≡∼⌈⌉⌊⌋ℝℕℤℚℂ𝔼ℙℓαβγδεϵζηθικλμνξπρσςτυφϕχψωΓΔΘΛΞΣΦΨΩ\u0302\u0303\u0304\u0307\u0308]/;
const UNICODE_SCRIPT_RE = /[⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻ⁿᵀⁱ₀₁₂₃₄₅₆₇₈₉₊₋ₜᵢⱼₖₙₘ]/;
const CODE_REJECT_RE = /(?:=>|->|===|!==|==|!=|&&|\|\||::|\/\*|\/\/|["'`$#;]|\\[\[\]()]|\+=|-=|\*=|\/=|\+\+|--|<<|>>|https?:|\.\.\.)/;
const CODE_KEYWORD_RE = /\b(?:const|let|var|def|return|function|class|import|export|from|for|while|if|elif|else|try|catch|except|true|false|null|None|undefined|print|console|SELECT|FROM|WHERE|INSERT|UPDATE|DELETE|CREATE|TABLE|npm|node|git|pip|python|curl|cd|ls|echo)\b/;
const IDENT_DOT_RE = /[a-zA-Z_]\w*\.[a-zA-Z_]/;
const FILE_PATH_RE = /(?:^|[\s(])(?:\.\/|\.\.\/|[a-zA-Z0-9_-]+\/[a-zA-Z0-9_.-]+\.[a-zA-Z0-9]+)/;
const SNAKE_CASE_RE = /[a-z]{2,}_[a-z]{2,}/;
const GROUPED_SCRIPT_RE = /[a-zA-Zα-ωΑ-Ω]\s*[_^]\([^()]+\)/;
const MATH_SUB_OR_SUP_RE = /\b[a-zA-Zα-ωΑ-Ω](?:_[a-zA-Z0-9]{1,2}\b|\^(?:\([^()]+\)|[a-zA-Z0-9+-]+))/;
const MATH_FUNC_RE = /\b(?:tanh|sinh|cosh|coth|arcsin|arccos|arctan|sin|cos|tan|cot|sec|csc|log|ln|lg|exp|sqrt|softmax|sigmoid|relu|leakyrelu|gelu|silu|elu|argmax|argmin)\s*\(/;

const UNICODE_SUP_MAP = {
  '⁰': '0', '¹': '1', '²': '2', '³': '3', '⁴': '4',
  '⁵': '5', '⁶': '6', '⁷': '7', '⁸': '8', '⁹': '9',
  '⁺': '+', '⁻': '-', 'ⁿ': 'n', 'ᵀ': 'T', 'ⁱ': 'i',
};

const UNICODE_SUB_MAP = {
  '₀': '0', '₁': '1', '₂': '2', '₃': '3', '₄': '4',
  '₅': '5', '₆': '6', '₇': '7', '₈': '8', '₉': '9',
  '₊': '+', '₋': '-', 'ₜ': 't', 'ᵢ': 'i', 'ⱼ': 'j',
  'ₖ': 'k', 'ₙ': 'n', 'ₘ': 'm',
};

const UNICODE_TO_LATEX = {
  '·': ' \\cdot ',
  '⋅': ' \\cdot ',
  '×': ' \\times ',
  '÷': ' \\div ',
  '±': ' \\pm ',
  '∓': ' \\mp ',
  '−': '-',
  '∗': '*',
  '≈': ' \\approx ',
  '≠': ' \\neq ',
  '≤': ' \\le ',
  '≥': ' \\ge ',
  '≡': ' \\equiv ',
  '∼': ' \\sim ',
  '∝': ' \\propto ',
  '∞': ' \\infty ',
  '∑': ' \\sum ',
  '∏': ' \\prod ',
  '∫': ' \\int ',
  '∬': ' \\iint ',
  '∮': ' \\oint ',
  '∂': ' \\partial ',
  '∇': ' \\nabla ',
  '⊙': ' \\odot ',
  '⊗': ' \\otimes ',
  '⊕': ' \\oplus ',
  '∈': ' \\in ',
  '∉': ' \\notin ',
  '⊂': ' \\subset ',
  '⊃': ' \\supset ',
  '⊆': ' \\subseteq ',
  '⊇': ' \\supseteq ',
  '∪': ' \\cup ',
  '∩': ' \\cap ',
  '∀': ' \\forall ',
  '∃': ' \\exists ',
  '→': ' \\to ',
  '←': ' \\leftarrow ',
  '↔': ' \\leftrightarrow ',
  '⇒': ' \\Rightarrow ',
  '⇔': ' \\Leftrightarrow ',
  '∥': ' \\| ',
  '‖': ' \\| ',
  '⊥': ' \\perp ',
  '⟨': ' \\langle ',
  '⟩': ' \\rangle ',
  '⌈': ' \\lceil ',
  '⌉': ' \\rceil ',
  '⌊': ' \\lfloor ',
  '⌋': ' \\rfloor ',
  'ℝ': '\\mathbb{R}',
  'ℕ': '\\mathbb{N}',
  'ℤ': '\\mathbb{Z}',
  'ℚ': '\\mathbb{Q}',
  'ℂ': '\\mathbb{C}',
  '𝔼': '\\mathbb{E}',
  'ℙ': '\\mathbb{P}',
  'ℓ': '\\ell ',
  'α': '\\alpha ',
  'β': '\\beta ',
  'γ': '\\gamma ',
  'δ': '\\delta ',
  'ε': '\\varepsilon ',
  'ϵ': '\\varepsilon ',
  'ζ': '\\zeta ',
  'η': '\\eta ',
  'θ': '\\theta ',
  'ι': '\\iota ',
  'κ': '\\kappa ',
  'λ': '\\lambda ',
  'μ': '\\mu ',
  'ν': '\\nu ',
  'ξ': '\\xi ',
  'π': '\\pi ',
  'ρ': '\\rho ',
  'σ': '\\sigma ',
  'ς': '\\sigma ',
  'τ': '\\tau ',
  'υ': '\\upsilon ',
  'φ': '\\phi ',
  'ϕ': '\\phi ',
  'χ': '\\chi ',
  'ψ': '\\psi ',
  'ω': '\\omega ',
  'Γ': '\\Gamma ',
  'Δ': '\\Delta ',
  'Θ': '\\Theta ',
  'Λ': '\\Lambda ',
  'Ξ': '\\Xi ',
  'Φ': '\\Phi ',
  'Ψ': '\\Psi ',
  'Ω': '\\Omega ',
};

const COMBINING_ACCENTS = {
  '\u0302': '\\hat',
  '\u0303': '\\tilde',
  '\u0304': '\\bar',
  '\u0307': '\\dot',
  '\u0308': '\\ddot',
};

const BUILTIN_LATEX_FUNCS = new Set([
  'tanh', 'sinh', 'cosh', 'coth', 'arcsin', 'arccos', 'arctan',
  'sin', 'cos', 'tan', 'cot', 'sec', 'csc', 'log', 'ln', 'lg',
  'exp', 'lim', 'min', 'max', 'sup', 'inf', 'det', 'dim', 'ker',
  'deg', 'gcd', 'Pr', 'arg',
]);

const OPERATORNAME_FUNCS = new Set([
  'softmax', 'sigmoid', 'relu', 'leakyrelu', 'gelu', 'silu',
  'elu', 'argmax', 'argmin', 'sgn', 'sign', 'diag', 'Cov', 'Var',
  'MSE', 'MAE', 'RMSE', 'BCE', 'CCE',
]);

/**
 * Checks whether an inline code span (`...`) is actually a plain/Unicode math formula
 * (e.g. `h_t = tanh( W·x_t + U·h_(t-1) + b )`) while keeping real code spans untouched.
 */
export function isInlineCodeFormula(raw) {
  const s = String(raw || '').trim();
  if (s.length < 2 || s.length > 240) return false;
  if (s.includes('\n')) return false;
  if (CODE_REJECT_RE.test(s)) return false;
  if (CODE_KEYWORD_RE.test(s)) return false;
  if (IDENT_DOT_RE.test(s)) return false;
  if (FILE_PATH_RE.test(s)) return false;
  if (/^\s*--[a-zA-Z]/.test(s)) return false;
  if (/[{}]/.test(s) && /:\s/.test(s)) return false; // JSON/CSS object literal

  const nfd = s.normalize('NFD');
  // Standalone subscripted/superscripted math symbols like `i_t`, `h_t`, `W_f`, `h_(t-1)`, `C̃_t`, `x^2`, `W^T`, `x²`.
  if (STANDALONE_MATH_VAR_RE.test(nfd) || STANDALONE_VAR_EXTRA_RE.test(nfd)) {
    return true;
  }

  const hasUnicodeMath = UNICODE_MATH_SYMBOLS_RE.test(nfd) || UNICODE_SCRIPT_RE.test(s);
  const hasEquals = /(?:^|[^<>!])=(?:[^=]|$)/.test(s);
  const hasMathFunc = MATH_FUNC_RE.test(s);
  const hasGroupedScript = GROUPED_SCRIPT_RE.test(s);
  const hasMathScript = MATH_SUB_OR_SUP_RE.test(s);

  // Reject multi-char snake_case identifiers (e.g. `user_id = 42`) unless accompanied
  // by strong Unicode math notation (e.g. `σ(w·x_in + b_out)` or `√d_model`).
  if (!hasUnicodeMath && SNAKE_CASE_RE.test(s)) {
    return false;
  }

  // Must contain a clear math signal (never treat plain `a = b`, `O(n)`, or `tanh(x)` alone as math).
  if (hasUnicodeMath && (hasEquals || hasMathFunc || hasGroupedScript || hasMathScript || /[+\-*/^_()[\]]/.test(s))) {
    return true;
  }
  if (hasEquals && (hasGroupedScript || hasMathScript || hasMathFunc)) {
    return true;
  }
  if (hasGroupedScript && /[+\-*/()]/.test(s)) {
    return true;
  }
  return false;
}

function replaceBalancedScript(str) {
  let out = '';
  let i = 0;
  while (i < str.length) {
    const ch = str[i];
    if ((ch === '_' || ch === '^') && str[i + 1] === '(') {
      let depth = 1;
      let j = i + 2;
      while (j < str.length && depth > 0) {
        if (str[j] === '(') depth++;
        else if (str[j] === ')') depth--;
        j++;
      }
      if (depth === 0) {
        const inner = replaceBalancedScript(str.slice(i + 2, j - 1));
        out += `${ch}{${inner}}`;
        i = j;
        continue;
      }
    }
    out += ch;
    i++;
  }
  return out;
}

function replaceUnicodeScripts(str) {
  let out = '';
  let i = 0;
  while (i < str.length) {
    if (UNICODE_SUP_MAP[str[i]] !== undefined) {
      let buf = '';
      while (i < str.length && UNICODE_SUP_MAP[str[i]] !== undefined) {
        buf += UNICODE_SUP_MAP[str[i]];
        i++;
      }
      out += `^{${buf}}`;
      continue;
    }
    if (UNICODE_SUB_MAP[str[i]] !== undefined) {
      let buf = '';
      while (i < str.length && UNICODE_SUB_MAP[str[i]] !== undefined) {
        buf += UNICODE_SUB_MAP[str[i]];
        i++;
      }
      out += `_{${buf}}`;
      continue;
    }
    out += str[i];
    i++;
  }
  return out;
}

function replaceSqrt(str) {
  let out = '';
  let i = 0;
  while (i < str.length) {
    if (str[i] === '√') {
      if (str[i + 1] === '(') {
        let depth = 1;
        let j = i + 2;
        while (j < str.length && depth > 0) {
          if (str[j] === '(') depth++;
          else if (str[j] === ')') depth--;
          j++;
        }
        if (depth === 0) {
          out += `\\sqrt{${replaceSqrt(str.slice(i + 2, j - 1))}}`;
          i = j;
          continue;
        }
      }
      const match = /^([a-zA-Z0-9]+(?:_(?:\{[^{}]*\}|[a-zA-Z0-9]+))?)/.exec(str.slice(i + 1));
      if (match) {
        out += `\\sqrt{${match[1]}}`;
        i += 1 + match[1].length;
        continue;
      }
      out += '\\sqrt ';
      i++;
      continue;
    }
    out += str[i];
    i++;
  }
  return out;
}

/**
 * Converts plain/Unicode/AsciiMath-style inline formulas into KaTeX-compatible LaTeX.
 */
export function asciiMathToLatex(raw) {
  // 1. Decompose precomposed accents (e.g. `ŷ`, `C̃`, `x̄`) into LaTeX accent commands.
  let s = String(raw || '')
    .trim()
    .normalize('NFD')
    .replace(/([a-zA-Zα-ωΑ-Ω])([\u0302\u0303\u0304\u0307\u0308])/g, (_, base, mark) => {
      return `${COMBINING_ACCENTS[mark]}{${base}}`;
    });

  // 2. Replace Unicode superscripts/subscripts (e.g. `x²` -> `x^{2}`, `xᵢ` -> `x_{i}`).
  s = replaceUnicodeScripts(s);

  // 3. Replace parenthesized sub/superscripts (e.g. `h_(t-1)` -> `h_{t-1}`, `e^(-x)` -> `e^{-x}`).
  s = replaceBalancedScript(s);

  // 4. Replace `√(...)` and `√term` with `\sqrt{...}`.
  s = replaceSqrt(s);

  // 5. Treat capital Greek Σ as `\sum` when used in summation context (`Σ_j`, `Σ y_i`), else `\Sigma`.
  s = s.replace(/Σ(?=\s*(?:[_^(]|[a-zA-Z\\]))/g, ' \\sum ');
  s = s.replace(/Σ/g, '\\Sigma ');

  // 6. Replace remaining Unicode math symbols & Greek letters.
  let mapped = '';
  for (const ch of s) {
    mapped += Object.prototype.hasOwnProperty.call(UNICODE_TO_LATEX, ch)
      ? UNICODE_TO_LATEX[ch]
      : ch;
  }
  s = mapped;

  // 7. Convert known math function names when not already escaped with `\`.
  s = s.replace(/(?<!\\)\b([a-zA-Z]+)\b(?=\s*\()/g, (whole, name) => {
    if (BUILTIN_LATEX_FUNCS.has(name)) return `\\${name}`;
    if (OPERATORNAME_FUNCS.has(name)) return `\\operatorname{${name}}`;
    return whole;
  });

  // Also allow standalone `sqrt(...)` if already missed, or `tanh` without space before `(`.
  s = s.replace(/(?<!\\)\bsqrt\s*\(([^()]+)\)/g, '\\sqrt{$1}');

  return s.replace(/ {2,}/g, ' ').trim();
}

/**
 * Attempts to render a backtick inline code span as inline KaTeX math.
 * Returns null if the span looks like code or if KaTeX rejects the expression.
 */
export function tryRenderInlineCodeFormula(raw) {
  if (!isInlineCodeFormula(raw)) return null;
  const latex = asciiMathToLatex(raw);
  if (!latex) return null;
  try {
    const html = katex.renderToString(latex, {
      displayMode: false,
      throwOnError: true,
      strict: 'ignore',
      trust: false,
      output: 'htmlAndMathml',
    });
    return `<span class="mdr-math-inline">${html}</span>`;
  } catch {
    return null;
  }
}
