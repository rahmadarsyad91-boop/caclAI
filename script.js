/* =============================================
   CalcAI — NLP Calculator Engine
   Model: Rule-based NLP + Regex + AI API (Claude)
   ============================================= */

// ---- State ----
let currentExpression = '';
let history = [];

// ---- DOM refs ----
const exprEl      = document.getElementById('expression');
const resultEl    = document.getElementById('result');
const aiNoteEl    = document.getElementById('aiNote');
const historyList = document.getElementById('historyList');
const aiThinking  = document.getElementById('aiThinking');
const nlpInput    = document.getElementById('nlpInput');

// =============================================
// KEYPAD FUNCTIONS
// =============================================

function appendKey(val) {
  currentExpression += val;
  updateDisplay();
}

function deleteLast() {
  currentExpression = currentExpression.slice(0, -1);
  updateDisplay();
}

function clearAll() {
  currentExpression = '';
  exprEl.textContent  = '—';
  resultEl.textContent = '0';
  aiNoteEl.textContent = '';
  resultEl.classList.remove('flash');
}

function calculate() {
  if (!currentExpression) return;
  try {
    const safeExpr = sanitizeExpression(currentExpression);
    // eslint-disable-next-line no-new-func
    const res = Function('"use strict"; return (' + safeExpr + ')')();
    const rounded = roundResult(res);
    pushHistory(currentExpression, rounded);
    exprEl.textContent   = humanizeExpr(currentExpression) + ' =';
    resultEl.textContent = rounded;
    aiNoteEl.textContent = '';
    flashResult();
    currentExpression = String(rounded);
  } catch (e) {
    resultEl.textContent = 'Error';
    aiNoteEl.textContent = '⚠ Ekspresi tidak valid';
  }
}

function updateDisplay() {
  exprEl.textContent   = humanizeExpr(currentExpression) || '—';
  resultEl.textContent = liveEval(currentExpression);
}

function liveEval(expr) {
  try {
    if (!expr) return '0';
    const safeExpr = sanitizeExpression(expr);
    // eslint-disable-next-line no-new-func
    const r = Function('"use strict"; return (' + safeExpr + ')')();
    return isFinite(r) ? roundResult(r) : '…';
  } catch { return '…'; }
}

// =============================================
// NLP ENGINE
// =============================================

async function processNLP() {
  const raw = nlpInput.value.trim();
  if (!raw) return;

  // Try local NLP first (fast, no API needed)
  const localResult = localNLP(raw);

  if (localResult.success) {
    applyNLPResult(localResult, raw);
  } else {
    // Fallback to Claude AI for complex queries
    await callClaudeNLP(raw);
  }
}

/**
 * Local NLP — rule-based pattern matching
 * Handles common Indonesian & English math phrases
 */
function localNLP(text) {
  let t = text.toLowerCase().trim();

  // --- Normalize language tokens ---
  const replacements = [
    [/\bdikali\b|\btimes\b|\bkali\b/g,       '*'],
    [/\bdibagi\b|\bdivided by\b|\bbagi\b/g,   '/'],
    [/\bditambah\b|\bplus\b|\btambah\b/g,     '+'],
    [/\bdikurang\b|\bminus\b|\bkurang\b/g,    '-'],
    [/\bpangkat\b|\bto the power of\b|\bpow\b/g, '**'],
    [/\bpersen\b|\bpercent\b/g,               '%'],
    [/\bdan\b|\band\b/g,                      '+'],

    // Numbers (Indonesian)
    [/\bnol\b/g,    '0'], [/\bsatu\b/g,   '1'], [/\bdua\b/g,    '2'],
    [/\btiga\b/g,   '3'], [/\bempat\b/g,  '4'], [/\blima\b/g,   '5'],
    [/\benam\b/g,   '6'], [/\btujuh\b/g,  '7'], [/\bdelapan\b/g,'8'],
    [/\bsembilan\b/g,'9'],[/\bsepuluh\b/g,'10'],[/\bseratus\b/g,'100'],
    [/\bseribu\b/g, '1000'],
  ];

  for (const [pat, rep] of replacements) t = t.replace(pat, rep);

  // --- Special cases ---

  // Percentage: "X% dari Y" → X/100 * Y
  let m = t.match(/(\d+\.?\d*)\s*%\s*(dari|of)\s*(\d+\.?\d*)/);
  if (m) {
    const expr = `(${m[1]}/100)*${m[3]}`;
    return evalExpr(expr, `${m[1]}% dari ${m[3]}`);
  }

  // Square root: "akar dari X" / "sqrt X"
  m = t.match(/(?:akar(?:\s*dari)?|sqrt\s*(?:of)?|√)\s*(\d+\.?\d*)/);
  if (m) return evalExpr(`Math.sqrt(${m[1]})`, `√${m[1]}`);

  // Circle area: "luas lingkaran r=X" / "jari-jari X"
  m = t.match(/luas\s+lingkaran.*?(?:r\s*=\s*|jari[- ]jari\s*)(\d+\.?\d*)/);
  if (m) return evalExpr(`Math.PI*(${m[1]}**2)`, `π × ${m[1]}²`);

  // Circle circumference: "keliling lingkaran r=X"
  m = t.match(/keliling\s+lingkaran.*?(?:r\s*=\s*|jari[- ]jari\s*)(\d+\.?\d*)/);
  if (m) return evalExpr(`2*Math.PI*${m[1]}`, `2π × ${m[1]}`);

  // Power: "X pangkat Y" already handled by token replacement, try again
  m = t.match(/(\d+\.?\d*)\s*\*\*\s*(\d+\.?\d*)/);
  if (m) return evalExpr(`${m[1]}**${m[2]}`, `${m[1]}^${m[2]}`);

  // Log base 10
  m = t.match(/(?:log|logaritma)\s+(?:dari\s+)?(\d+\.?\d*)/);
  if (m) return evalExpr(`Math.log10(${m[1]})`, `log(${m[1]})`);

  // Factorial
  m = t.match(/(\d+)\s*[!]|faktorial\s+(\d+)/);
  if (m) {
    const n = parseInt(m[1] || m[2]);
    if (n <= 20) return evalExpr(String(factorial(n)), `${n}!`);
  }

  // Try to evaluate what's left as a math expression
  const cleaned = t.replace(/[^0-9+\-*/().\s%]/g, '').trim();
  if (cleaned && /\d/.test(cleaned)) {
    return evalExpr(cleaned, cleaned);
  }

  return { success: false };
}

function evalExpr(expr, label) {
  try {
    // eslint-disable-next-line no-new-func
    const res = Function('"use strict"; return (' + expr + ')')();
    if (isFinite(res)) {
      return { success: true, expr, label, result: roundResult(res) };
    }
  } catch {}
  return { success: false };
}

function applyNLPResult(r, originalText) {
  currentExpression    = r.expr;
  exprEl.textContent   = r.label + ' =';
  resultEl.textContent = r.result;
  aiNoteEl.textContent = `✓ Dipahami: "${originalText}"`;
  flashResult();
  pushHistory(r.label, r.result);
}

/**
 * Claude AI fallback for complex / ambiguous queries
 */
async function callClaudeNLP(text) {
  showThinking(true);

  const systemPrompt = `You are a math expression parser. The user will give you a math question in Indonesian or English. 
Your job is to:
1. Understand what calculation they want
2. Return ONLY a JSON object (no markdown, no explanation) in this exact format:
{"expr": "<valid JavaScript math expression>", "label": "<human readable description>", "note": "<brief explanation in Indonesian>"}

Rules:
- expr must be valid JavaScript (use Math.sqrt, Math.PI, Math.sin, etc.)
- If the question cannot be understood as math, return {"error": "Tidak dapat dipahami sebagai perhitungan matematika"}
- Never include any text outside the JSON object`;

  try {
    const response = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: 'claude-sonnet-4-20250514',
        max_tokens: 300,
        system: systemPrompt,
        messages: [{ role: 'user', content: text }]
      })
    });

    const data = await response.json();
    const raw  = data.content?.map(b => b.text || '').join('') || '';
    const clean = raw.replace(/```json|```/g, '').trim();
    const parsed = JSON.parse(clean);

    if (parsed.error) {
      aiNoteEl.textContent = '⚠ ' + parsed.error;
      resultEl.textContent = '?';
    } else {
      // eslint-disable-next-line no-new-func
      const res = Function('"use strict"; return (' + parsed.expr + ')')();
      const rounded = roundResult(res);
      currentExpression    = parsed.expr;
      exprEl.textContent   = parsed.label + ' =';
      resultEl.textContent = rounded;
      aiNoteEl.textContent = '✦ ' + (parsed.note || 'Dihitung oleh AI');
      flashResult();
      pushHistory(parsed.label, rounded);
    }
  } catch (e) {
    aiNoteEl.textContent = '⚠ Tidak dapat terhubung ke AI. Coba format lebih sederhana.';
    resultEl.textContent = 'Error';
  } finally {
    showThinking(false);
  }
}

// =============================================
// HISTORY
// =============================================

function pushHistory(expr, result) {
  history.unshift({ expr, result });
  if (history.length > 20) history.pop();
  renderHistory();
}

function renderHistory() {
  if (!history.length) {
    historyList.innerHTML = '<div class="history-empty">Belum ada perhitungan</div>';
    return;
  }
  historyList.innerHTML = history.map((h, i) => `
    <div class="history-item" onclick="recallHistory(${i})">
      <span class="h-expr">${escHtml(h.expr)}</span>
      <span class="h-result">${escHtml(String(h.result))}</span>
    </div>
  `).join('');
}

function recallHistory(i) {
  const h = history[i];
  currentExpression    = String(h.result);
  exprEl.textContent   = h.expr + ' =';
  resultEl.textContent = h.result;
  aiNoteEl.textContent = '';
}

// =============================================
// UTILITIES
// =============================================

function sanitizeExpression(expr) {
  // Block dangerous keywords
  const blocked = /\b(window|document|fetch|eval|Function|setTimeout|setInterval|import|require|process|global)\b/i;
  if (blocked.test(expr)) throw new Error('Blocked');
  return expr.replace(/÷/g, '/').replace(/×/g, '*').replace(/−/g, '-');
}

function humanizeExpr(expr) {
  return expr
    .replace(/Math\.sqrt\(/g,  '√(')
    .replace(/Math\.PI/g,      'π')
    .replace(/Math\.sin\(/g,   'sin(')
    .replace(/Math\.cos\(/g,   'cos(')
    .replace(/Math\.tan\(/g,   'tan(')
    .replace(/Math\.log10\(/g, 'log(')
    .replace(/Math\.abs\(/g,   '|')
    .replace(/\*\*/g,          '^')
    .replace(/\*/g,            '×')
    .replace(/\//g,            '÷');
}

function roundResult(n) {
  if (!isFinite(n)) return n;
  return parseFloat(n.toPrecision(12));
}

function factorial(n) {
  if (n <= 1) return 1;
  return n * factorial(n - 1);
}

function flashResult() {
  resultEl.classList.add('flash');
  setTimeout(() => resultEl.classList.remove('flash'), 600);
}

function showThinking(on) {
  aiThinking.classList.toggle('visible', on);
}

function fillHint(el) {
  nlpInput.value = el.textContent;
  nlpInput.focus();
}

function escHtml(str) {
  return str.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
}

// ---- Keyboard support ----
document.addEventListener('keydown', e => {
  if (document.activeElement === nlpInput) return;
  if (e.key >= '0' && e.key <= '9') appendKey(e.key);
  else if (['+','-','*','/','%','(',')'].includes(e.key)) appendKey(e.key);
  else if (e.key === '.') appendKey('.');
  else if (e.key === 'Enter') calculate();
  else if (e.key === 'Backspace') deleteLast();
  else if (e.key === 'Escape') clearAll();
});

// Enter in textarea triggers NLP
nlpInput.addEventListener('keydown', e => {
  if (e.key === 'Enter' && !e.shiftKey) {
    e.preventDefault();
    processNLP();
  }
});
