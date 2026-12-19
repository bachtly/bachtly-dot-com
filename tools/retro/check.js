#!/usr/bin/env node
'use strict';
// Usage: node tools/retro/check.js <draft.md> [--allow "exact text"]...
// Exit 0 = no errors (warnings allowed), 1 = hits, 2 = cannot check (fails closed).
const fs = require('fs');
const { checkText, printReport } = require('./lib');
const args = process.argv.slice(2);
const allow = []; let file;
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--allow') allow.push(args[++i]);
  else if (!args[i].startsWith('--') && !file) file = args[i];
  else { console.error(`FAIL: unexpected argument ${args[i]}`); process.exit(2); }
}
try {
  if (!file) throw new Error('usage: check.js <draft.md>');
  const text = fs.readFileSync(file, 'utf8');
  const res = checkText(text, { allow });
  printReport(res);
  if (res.hits.length) { console.error(`FAIL: ${res.hits.length} problem(s). Reword in general terms and run again.`); process.exit(1); }
  console.log(`OK: no banned names, personal details, secrets or paths${res.warnings.length ? ` (${res.warnings.length} style warning(s))` : ''}.`);
} catch (e) { console.error(`FAIL (cannot check, treated as failure): ${e.message}`); process.exit(2); }
