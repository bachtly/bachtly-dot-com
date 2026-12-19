#!/usr/bin/env node
'use strict';
// Usage: node tools/retro/publish.js <draft.md> [--label Extra]... [--allow "exact text"]... [--publish --approve CODE] [--no-verify]
// Default is a DRY RUN: prints exactly what would go out and an approval code for it.
// --publish needs that code, so any later change to the text, labels or allows is refused.
// Env RETRO_GH names a script run with node instead of gh (used by tests).
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { spawnSync } = require('child_process');
const https = require('https');
const { checkText, parseDraft, slugify, printReport } = require('./lib');

const REPO = 'bachtly/bachtly-dot-com';
const SITE = 'https://www.bachtly.com/posts/';

function parseArgs(argv) {
  const o = { labels: [], allow: [], publish: false, verify: true };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const value = () => { const v = argv[++i]; if (!v) throw new Error(`${a} needs a value`); return v; };
    if (a === '--publish') o.publish = true;
    else if (a === '--approve') o.approve = value();
    else if (a === '--label') o.labels.push(value());
    else if (a === '--allow') o.allow.push(value());
    else if (a === '--no-verify') o.verify = false;
    else if (!a.startsWith('--') && !o.file) o.file = a;
    else throw new Error(`unexpected argument ${a}`);
  }
  return o;
}

function fetchStatus(url) {
  return new Promise((res) => { https.get(url, { timeout: 10000 }, (r) => { r.resume(); res(r.statusCode); }).on('error', () => res(0)).on('timeout', function () { this.destroy(); res(0); }); });
}

// Returns the draft text with a new status (and url) in its frontmatter.
function withStatus(raw, status, url) {
  return raw.replace(/^(\uFEFF?---\r?\n)([\s\S]*?)(\r?\n---)/, (m, a, b, c) => {
    const kept = b.split(/\r?\n/).filter((l) => !/^(status|url):/i.test(l));
    return a + [...kept, `status: ${status}`, ...(url ? [`url: ${url}`] : [])].join('\n') + c;
  });
}

// Another draft in the same folder with this title that already went out.
function publishedTwin(file, title) {
  const dir = path.dirname(path.resolve(file));
  for (const f of fs.readdirSync(dir)) {
    if (!f.endsWith('.md') || path.join(dir, f) === path.resolve(file)) continue;
    try { const { fm } = parseDraft(fs.readFileSync(path.join(dir, f), 'utf8')); if (fm.url && slugify(fm.title || '') === slugify(title)) return f; } catch { /* not a draft */ }
  }
  return null;
}

async function main(argv, env = process.env, log = console.log, err = console.error) {
  const o = parseArgs(argv);
  if (!o.file) throw new Error('usage: publish.js <draft.md> [--publish --approve CODE]');
  const raw = fs.readFileSync(o.file, 'utf8'); // read once: what we check is what we send
  const { fm, body } = parseDraft(raw);
  if (!fm.title) throw new Error('draft has no title in frontmatter');
  if (!body.trim()) throw new Error('draft body is empty');
  if (fm.url || /^published$/i.test(fm.status || '')) throw new Error(`already published (${fm.url || 'status: published'}); refusing to publish twice`);
  if (fm.status && !/^draft$/i.test(fm.status)) throw new Error(`status is "${fm.status}", not "draft". If it says "publishing", an earlier try did not finish: look at the issues in ${REPO} first, then set it back to draft if the post is not there`);
  const twin = publishedTwin(o.file, fm.title);
  if (twin) throw new Error(`a post with this title was already published from ${twin}`);
  for (const l of o.labels) if (/^publish$/i.test(l.trim()) || l.includes(',')) throw new Error('give one extra label per --label, without commas; "Publish" is added automatically');

  // Check the whole file, then the exact payload (title, labels, body) that would be sent.
  for (const [name, text] of [['file', raw], ['payload', [fm.title, ...o.labels, '', body].join('\n')]]) {
    const res = checkText(text, { allow: o.allow });
    if (res.hits.length) { printReport(res, err); err(`REFUSED: ${res.hits.length} problem(s) in ${name}. Nothing was sent.`); return 1; }
    if (name === 'file') {
      printReport(res, log);
      for (const a of res.allowed) log(`ALLOWED by you: line ${a.line} ${a.kind} "${a.allowedBy}"`);
    }
  }

  const labels = ['Publish', ...o.labels];
  const slug = slugify(fm.title);
  if (!slug) throw new Error('title has no usable characters');
  const code = crypto.createHash('sha256').update(JSON.stringify([REPO, fm.title, body, labels, o.allow])).digest('hex').slice(0, 10);
  if (!o.publish) {
    log(`DRY RUN (nothing sent). Would create a public issue in ${REPO}`);
    log(`labels: ${labels.join(', ')}`);
    log(`URL   : ${SITE}<issue-number>-${slug}/`);
    log(`title : ${fm.title}`);
    log(`--- exact body, ${body.trim().split(/\s+/).length} words ---\n${body.trimEnd()}\n--- end ---`);
    log(`After the author says yes to this exact text: same command plus --publish --approve ${code}`);
    return 0;
  }
  if (o.approve !== code) throw new Error('approval code is missing or does not match this text. Run the dry run again, show the text, and ask for a new yes');

  const args = ['issue', 'create', '--repo', REPO, `--title=${fm.title}`, '--body-file', '-', ...labels.map((l) => `--label=${l}`)];
  const [exe, pre] = env.RETRO_GH ? [process.execPath, [env.RETRO_GH]] : ['gh', []];
  // Marked first, so a crash in the middle can never lead to a second post.
  fs.writeFileSync(o.file, withStatus(raw, 'publishing'));
  const r = spawnSync(exe, [...pre, ...args], { input: body, encoding: 'utf8' }); // no shell: title and labels are plain arguments
  const num = (/https:\/\/github\.com\/\S+\/issues\/(\d+)/.exec(r.stdout || '') || [])[1];
  if (!num) {
    if (r.error || r.status > 0) fs.writeFileSync(o.file, raw); // gh said no, so the draft stays a draft
    err(`gh failed: ${(r.error && r.error.message) || r.stderr || 'no issue URL in its output'}`);
    err(`Look at https://github.com/${REPO}/issues before trying again.`);
    return 3;
  }
  const postUrl = `${SITE}${num}-${slug}/`;
  fs.writeFileSync(o.file, withStatus(raw, 'published', postUrl));
  log(`Created issue: https://github.com/${REPO}/issues/${num}`);
  log(`Post URL: ${postUrl}`);
  if (o.verify) {
    log('Waiting for the site to rebuild (up to 3 minutes)...');
    for (let i = 0; i < 18; i++) {
      if (await fetchStatus(postUrl) === 200) { log('LIVE: ' + postUrl); return 0; }
      await new Promise((s) => setTimeout(s, 10000));
    }
    log('Not live yet. Check again in a minute: ' + postUrl);
  }
  return 0;
}

if (require.main === module) main(process.argv.slice(2)).then((c) => process.exit(c), (e) => { console.error(`REFUSED (error): ${e.message}`); process.exit(2); });
module.exports = { main };
