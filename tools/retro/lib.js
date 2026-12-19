'use strict';
// Shared helpers for the nightly retro tools. No npm dependencies.
const fs = require('fs');
const path = require('path');

const TZ = 'Australia/Sydney';
const NAMES_FILE = path.join(__dirname, 'names.txt');

// ---------- Sydney day window (DST-safe, via Intl) ----------
function sydneyParts(date) {
  const f = new Intl.DateTimeFormat('en-CA', {
    timeZone: TZ, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit',
  });
  const o = {};
  for (const p of f.formatToParts(date)) o[p.type] = p.value;
  return { y: +o.year, m: +o.month, d: +o.day, h: +o.hour, mi: +o.minute, s: +o.second };
}
function offsetMs(date) {
  const p = sydneyParts(date);
  return Date.UTC(p.y, p.m - 1, p.d, p.h, p.mi, p.s) - Math.floor(date.getTime() / 1000) * 1000;
}
// UTC instant of local Sydney midnight for the given calendar date.
function sydneyMidnight(y, m, d) {
  const wall = Date.UTC(y, m - 1, d);
  let guess = wall - offsetMs(new Date(wall));
  guess = wall - offsetMs(new Date(guess));
  return new Date(guess);
}
function pad(n) { return String(n).padStart(2, '0'); }
function ymd(y, m, d) { return `${y}-${pad(m)}-${pad(d)}`; }
// "The day": Sydney calendar date; before 4 am Sydney counts as the previous day.
function sydneyDay(now = new Date(), dateArg) {
  if (dateArg) {
    const t = /^\d{4}-\d{2}-\d{2}$/.test(dateArg) ? new Date(dateArg + 'T00:00:00Z') : new Date(NaN);
    if (Number.isNaN(+t) || t.toISOString().slice(0, 10) !== dateArg) throw new Error('--date must be a real date, YYYY-MM-DD');
    return dateArg;
  }
  const p = sydneyParts(now);
  if (p.h < 4) {
    const prev = new Date(Date.UTC(p.y, p.m - 1, p.d) - 86400000);
    return ymd(prev.getUTCFullYear(), prev.getUTCMonth() + 1, prev.getUTCDate());
  }
  return ymd(p.y, p.m, p.d);
}
function dayWindow(day) {
  const [y, m, d] = day.split('-').map(Number);
  const next = new Date(Date.UTC(y, m - 1, d) + 86400000);
  return {
    start: sydneyMidnight(y, m, d),
    end: sydneyMidnight(next.getUTCFullYear(), next.getUTCMonth() + 1, next.getUTCDate()),
  };
}

// ---------- Text normalisation for name matching ----------
const CONFUSABLES = {
  // Cyrillic
  'а': 'a', 'в': 'b', 'с': 'c', 'е': 'e', 'н': 'h', 'к': 'k', 'м': 'm', 'о': 'o', 'р': 'p', 'т': 't', 'х': 'x', 'у': 'y', 'і': 'i', 'ј': 'j', 'ѕ': 's', 'ԁ': 'd', 'ӏ': 'l',
  // Greek
  'α': 'a', 'β': 'b', 'ε': 'e', 'ι': 'i', 'κ': 'k', 'ν': 'v', 'ο': 'o', 'ρ': 'p', 'τ': 't', 'υ': 'u', 'χ': 'x', 'η': 'n', 'μ': 'm',
  // misc
  'ı': 'i', 'ø': 'o', 'đ': 'd', 'ł': 'l', 'ß': 's', 'ѵ': 'v', 'ɑ': 'a', 'ɡ': 'g', 'ⅼ': 'l', 'ⅰ': 'i',
  'һ': 'h', 'օ': 'o', 'ᴋ': 'k', 'ʜ': 'h', 'ᴏ': 'o', 'ʀ': 'r', 'ꜱ': 's', 'ɪ': 'i', 'ᴛ': 't', 'ʟ': 'l',
};
// Greek capitals whose lowercase form no longer looks like the Latin letter.
const CAPITALS = { 'Η': 'H', 'Ν': 'N', 'Υ': 'Y', 'Ζ': 'Z' };
const INVISIBLE = /[\u00AD\u034F\u061C\u115F\u1160\u17B4\u17B5\u180B-\u180F\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFE00-\uFE0F\uFEFF\u{E0000}-\u{E007F}]/gu;

function decodeLayers(s) {
  let out = s;
  out = out.replace(/&#x([0-9a-f]+);?/gi, (_, h) => safeChr(parseInt(h, 16)));
  out = out.replace(/&#(\d+);?/g, (_, n) => safeChr(+n));
  out = out.replace(/&(amp|lt|gt|quot|apos|nbsp);/gi, (_, n) => ({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' }[n.toLowerCase()]));
  out = out.replace(/\\u\{?([0-9a-f]{4,6})\}?/gi, (_, h) => safeChr(parseInt(h, 16)));
  out = out.replace(/&(shy|zwj|zwnj|lrm|rlm|ZeroWidthSpace|NoBreak);/gi, '');
  // Each run on its own, so one invalid escape cannot hide the others.
  out = out.replace(/(?:%[0-9a-f]{2})+/gi, (r) => { try { return decodeURIComponent(r).replace(/[\r\n]/g, ' '); } catch { return r.replace(/%([2-7][0-9a-f])/gi, (_, h) => safeChr(parseInt(h, 16))); } });
  return out;
}
// Never yields a line break: line numbers must stay true to the draft.
function safeChr(n) { if (n === 10 || n === 13) return ' '; try { return String.fromCodePoint(n); } catch { return ''; } }

// Normalised copy: lowercase, accents stripped, look-alikes folded.
function norm(s) {
  let t = decodeLayers(s).replace(INVISIBLE, '');
  t = t.normalize('NFKD').replace(/\p{M}/gu, '').replace(/[ΗΝΥΖ]/g, (c) => CAPITALS[c]);
  t = t.toLowerCase();
  let out = '';
  for (const ch of t) out += CONFUSABLES[ch] || ch;
  return out.normalize('NFKC');
}
const squash = (s) => norm(s).replace(/[^\p{L}\p{N}]/gu, '');

function loadNames(file = NAMES_FILE) {
  let raw;
  try { raw = fs.readFileSync(file, 'utf8'); } catch (e) { throw new Error(`banned-names list unreadable (${file}): ${e.code || e.message}`); }
  const names = raw.split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith('#'));
  if (names.length === 0) throw new Error(`banned-names list is empty (${file}); refusing to pass anything`);
  return names;
}

// ---------- Detectors ----------
const SECRET_PATTERNS = [
  ['private key', /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
  ['GitHub token', /\b(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})/],
  ['AWS access key', /\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/],
  ['Anthropic/OpenAI key', /\bsk-[A-Za-z0-9_-]{16,}/],
  ['Slack token', /\bxox[abprs]-[A-Za-z0-9-]{10,}/],
  ['Google API key', /\bAIza[0-9A-Za-z_-]{30,}/],
  ['JWT', /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{4,}/],
  ['Stripe key', /\b[sr]k_(?:live|test)_[A-Za-z0-9]{10,}/],
  ['password/key assignment', /\b(?:pass(?:word|wd|phrase)?|pwd)\b["']?\s*[:=]\s*["']?[^\s"',;]{6,}/i],
  // A digit is required here, so prose such as "the secret: practising" passes.
  ['password/key assignment', /(?:\b|_)(?:secret|api[_-]?key|access[_-]?key|token|private[_-]?key)\b["']?\s*[:=]\s*["']?(?=[^\s"',;]*\d)[^\s"',;]{6,}/i],
  ['password in prose', /\b(?:password|passcode|passphrase|pin)\s+(?:is|was)\s+["'`]?(?=\S*\d)\S{4,}/i],
  ['credentials in URL', /\b[a-z][a-z0-9+.-]*:\/\/[^\s/:@]+:[^\s/@]{3,}@/i],
];
const PII_PATTERNS = [
  ['email address', /[A-Za-z0-9._%+-]+\s?(?:@|\[at\]|\(at\))\s?[A-Za-z0-9-]+(?:\.|\s?\[dot\]\s?)[A-Za-z]{2,}(?:\.[A-Za-z]{2,})*/i],
  ['phone number', /(?:\+\d[\d\s().-]{7,}\d|\b0\d(?:[\s.-]?\d){8,10}\b|\(\d{2,4}\)\s?\d{3,4}[\s.-]?\d{3,4}\b|\b\d{3}[\s.-]\d{3}[\s.-]\d{4}\b)/],
  ['AU mobile', /\b04\d{2}[\s.-]?\d{3}[\s.-]?\d{3}\b/],
  ['street address', /\b\d{1,5}[A-Za-z]?\s+(?:[A-Z][a-z]+\s+){1,3}(?:St|Street|Rd|Road|Ave|Avenue|Dr|Drive|Ln|Lane|Ct|Court|Pl|Place|Cres|Crescent|Hwy|Highway|Blvd|Way|Tce|Terrace)\b\.?/],
  ['AU postcode with state', /\b(?:NSW|VIC|QLD|SA|WA|TAS|ACT|NT)\s+\d{4}\b/],
  ['street address', /\b\d{1,4}[a-z]?\s+(?!(?:the|a|this|that|my|blocks?|minutes?|metres?|hours?)\b)[a-z]+\s+(?:street|road|avenue)\b|\b(?:nsw|vic|qld)\s+\d{4}\b/i],
  ['student/visa/ID number', /\b(?:student|visa|passport|licen[cs]e|tfn|tax file|medicare|id|customer|grant|trn|file)\s*(?:no\.?|number|num|#|id)?\s*[:#]?\s*[A-Z]{0,3}\d{6,}\b/i],
  ['bank/card number', /\b(?:\d[ -]?){13,19}\b/],
  ['visa subclass detail', /\bsubclass\s*\d{3}\b/i],
];
const PATH_PATTERNS = [
  ['local path', /\b[A-Za-z]:[\\/](?!\/)[^\s]*/],
  ['local path', /(?:^|[\s"'(`])(?:\/Users\/|\/home\/|~\/|\/mnt\/c\/|\/c\/Users\/)[^\s]*/],
  ['local path', /\\\\[A-Za-z0-9_.-]+\\[^\s]*/],
];
const FILLER = ['delve', 'seamless', 'seamlessly', 'leverage', 'leveraging', 'robust', 'elevate', 'unlock', 'tapestry', 'testament', 'cutting-edge', 'synergy', 'spearhead', 'along the way', 'in today\'s world', 'at the end of the day', 'game-changer', 'passionate'];

function entropy(s) {
  const f = {};
  for (const c of s) f[c] = (f[c] || 0) + 1;
  let h = 0;
  for (const k in f) { const p = f[k] / s.length; h -= p * Math.log2(p); }
  return h;
}

// Every name is matched over the whole text, so line breaks do not hide it:
// its letters in order, with any non-letters between them, as whole words
// ("A.B.C", "Acme-Corp's", "Ac\nme"). Names of 6+ letters also match when
// glued inside a longer word ("myInitechApp"). A list entry starting with "="
// is case-sensitive, for names that are also ordinary words ("=Apple").
const lineAt = (text, i) => text.slice(0, i).split('\n').length;
const stripMarkup = (t) => t.replace(/<!--.*?-->|<\/?[a-z][^>\n]*>|[*`]/gi, '');
const LEET = { 0: 'o', 3: 'e', 4: 'a', 5: 's', 7: 't', '@': 'a', $: 's' };
const unleet = (t, one) => t.replace(/[03457@$]/g, (c) => LEET[c]).replace(/1/g, one);
function nameHits(text, names) {
  const hits = []; const seen = new Set();
  const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const lines = text.split('\n');
  const bare = stripMarkup(text);
  const folded = [norm(text), norm(bare)];
  const digits = folded.flatMap((t) => [unleet(t, 'l'), unleet(t, 'i')]);
  const cased = [text, bare].map((t) => decodeLayers(t).replace(INVISIBLE, '').normalize('NFKD').replace(/\p{M}/gu, ''));
  for (const entry of names) {
    const exact = entry.startsWith('=');
    const raw = exact ? entry.slice(1).trim() : entry;
    const key = exact ? raw : squash(raw);
    if (!key) continue;
    const gap = exact ? '' : '[^\\p{L}\\p{N}]*';
    const res = [new RegExp(`(?<![\\p{L}\\p{N}])${[...key].map(esc).join(gap)}s?(?![\\p{L}\\p{N}])`, 'gu')];
    if (!exact && key.length >= 6) res.push(new RegExp(esc(key), 'gu'));
    const texts = exact ? cased : /\d/.test(key) ? folded : [...folded, ...digits];
    for (const t of texts) for (const re of res) for (const m of t.matchAll(re)) {
      const line = lineAt(t, m.index);
      if (seen.has(`${line}|${raw}`)) continue;
      seen.add(`${line}|${raw}`);
      hits.push({ line, kind: 'banned name', raw, match: lines[line - 1].trim().slice(0, 80), detail: `"${raw}"`, severity: 'error', allowable: true });
    }
  }
  return hits;
}

function runPatterns(text, defs, allowable) {
  const hits = [];
  const decoded = decodeLayers(text).replace(INVISIBLE, '').normalize('NFKC');
  for (const t of new Set([text, decoded, stripMarkup(decoded)])) {
    for (const [kind, re] of defs) {
      for (const m of t.matchAll(new RegExp(re.source, [...new Set(re.flags + 'gm')].join('')))) {
        const raw = m[0].trim();
        hits.push({ line: lineAt(t, m.index + m[0].search(/\S/)), kind, raw, match: allowable ? raw : redact(raw), severity: 'error', allowable });
      }
    }
  }
  return hits;
}
// Words mixing Latin with another alphabet: look-alike letters we may not know.
const MIXED = [['mixed alphabets in one word', /(?=[\p{L}]*\p{Script=Latin})(?=[\p{L}]*[\p{Script=Cyrillic}\p{Script=Greek}\p{Script=Armenian}\p{Script=Cherokee}\p{Script=Coptic}])\p{L}+/u]];
function redact(s) { const t = s.trim(); return t.length <= 8 ? '***' : t.slice(0, 4) + '***' + t.slice(-2); }

function entropyHits(lines) {
  const hits = [];
  lines.forEach((ln, i) => {
    for (const tok of ln.replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, ' ').match(/[A-Za-z0-9+=_-]{32,}/g) || []) {
      if (tok.split(/[-_]/).every((w) => /^(?:[a-z]*|[A-Z]+|[A-Z][a-z]+|\d{1,8})$/.test(w))) continue; // plain words and post slugs
      if (!/\d/.test(tok) || !/[A-Za-z]/.test(tok)) continue;
      if (/^[0-9a-f]{40}$/i.test(tok)) { continue; } // git commit hash
      if (entropy(tok) >= 3.8) hits.push({ line: i + 1, kind: 'high-entropy string', match: redact(tok), severity: 'error', allowable: false });
    }
  });
  return hits;
}

function warnings(lines) {
  const w = [];
  let inFence = false;
  lines.forEach((ln, i) => {
    if (/^\s*```/.test(ln)) { inFence = !inFence; return; }
    if (inFence || /^---\s*$/.test(ln)) return;
    if (/[\u2014\u2013]/.test(ln)) w.push({ line: i + 1, kind: 'dash (em/en)', match: '', severity: 'warning' });
    if (/(^|[^-])--+(?!-)(?=\s|\w)/.test(ln.replace(/`[^`]*`/g, '')) && !/^\s*[-*]\s/.test(ln)) w.push({ line: i + 1, kind: 'double hyphen', match: '', severity: 'warning' });
    const low = ln.toLowerCase();
    for (const f of FILLER) if (new RegExp(`(^|[^a-z])${f.replace(/[' ]/g, '[\\s\']')}([^a-z]|$)`).test(low)) w.push({ line: i + 1, kind: 'filler word', match: f, severity: 'warning' });
    if (/not only\b.*\bbut also\b/i.test(ln) || /not just\b.*\b(it'?s|but)\b/i.test(ln)) w.push({ line: i + 1, kind: '"not only X but also Y" pattern', match: '', severity: 'warning' });
  });
  return w;
}

// Main entry. Throws (fails closed) when the text or list is unusable.
function checkText(text, opts = {}) {
  if (typeof text !== 'string' || text.trim() === '') throw new Error('draft is empty or unreadable; refusing to pass');
  const names = opts.names || loadNames(opts.namesFile);
  const lines = text.split(/\r?\n/);
  const flat = lines.join('\n');
  let hits = [
    ...nameHits(flat, names),
    ...runPatterns(flat, SECRET_PATTERNS, false),
    ...entropyHits(lines),
    ...runPatterns(flat, PII_PATTERNS, true),
    ...runPatterns(flat, PATH_PATTERNS, true),
    ...runPatterns(flat, MIXED, true),
  ];
  const seen = new Set();
  hits = hits.filter((h) => { const k = `${h.line}|${h.kind}|${h.match}|${h.raw}`; if (seen.has(k)) return false; seen.add(k); return true; });
  // Allow-list: must equal the whole flagged name or text, so a common word or an
  // empty string allows nothing, and other hits on the line stay. Never secrets.
  const allowed = [];
  hits = hits.filter((h) => {
    const a = h.allowable && (opts.allow || []).find((x) => x && x === h.raw);
    if (a) allowed.push({ ...h, allowedBy: a });
    return !a;
  });
  return { hits, warnings: warnings(lines), allowed };
}

// ---------- Draft parsing ----------
function parseDraft(text) {
  const m = /^\uFEFF?---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(text);
  if (!m) throw new Error('draft needs frontmatter (--- title/date/status --- ) at the top');
  const fm = {};
  for (const l of m[1].split(/\r?\n/)) {
    const k = /^([A-Za-z_]+):\s*(.*)$/.exec(l);
    if (k) fm[k[1]] = k[2].trim().replace(/^["'](.*)["']$/, '$1');
  }
  return { fm, body: m[2].replace(/^\s+/, ''), rawFrontmatter: m[1] };
}
function slugify(title) {
  return title.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
}
function printReport(res, out = console.error) {
  for (const h of res.hits) out(`ERROR   line ${h.line}: ${h.kind}${h.detail ? ' ' + h.detail : ''}${h.match ? ' [' + h.match + ']' : ''}`);
  for (const h of res.warnings) out(`warning line ${h.line}: ${h.kind}${h.match ? ' (' + h.match + ')' : ''}`);
}

module.exports = { PII_PATTERNS, TZ, sydneyParts, sydneyDay, dayWindow, sydneyMidnight, norm, squash, loadNames, checkText, parseDraft, slugify, printReport, redact, NAMES_FILE, SECRET_PATTERNS };
