/**
 * tools/lib/article-postprocess.js — dipakai generate-articles.js DAN revise-articles.js.
 *   postProcess(body, {titles})  → { text, fixes[] }   perbaiki kebocoran link (leak-guard) lalu rapikan struktur Markdown (md-lint)
 *   issues(body, {titles})       → string[]            peringatan yang tidak diperbaiki otomatis (untuk log validasi)
 */
'use strict';
const LG = require('./leak-guard.js');
const MD = require('./md-lint.js');

function postProcess(body, opts = {}) {
  const a = LG.repairLeaks(body, opts);
  const m = MD.fixMarkdown(a.text);
  return { text: m.text, fixes: [...a.fixes, ...m.fixes.map(f => `markdown: ${f}`)] };
}
function issues(body, opts = {}) {
  return [...LG.leakIssues(body, opts), ...MD.mdIssues(body, opts.md || {})];
}
module.exports = { postProcess, issues };
