/**
 * tools/lib/leak-guard.js — penjaga kebocoran link/penanda pada artikel (deterministik, tanpa AI).
 *
 *   repairLeaks(body, {titles})  perbaikan AMAN yang hasilnya pasti benar:
 *       · kurung siku bocoran yang membungkus link:  "[Baca juga ... [Teks](/url/)] lanjut"  →  "Baca juga ... [Teks](/url/) lanjut"
 *       · kurung siku bocoran tanpa link:             "[internal link ke ...]"                 →  dibuang
 *       · target placeholder:                          "[Hubungi Kami](/[URL_KONTAK])"          →  teks biasa
 *       · halaman kontak yang tidak ada:               "[Hubungi](/kontak)"                     →  teks biasa
 *       · link ke domain sendiri:                      "https://domain-sendiri/x"               →  "/x/"
 *       · anchor = judul penuh artikel tujuan          →  dipersingkat jadi bagian judul sebelum ":" (bila titles diberikan)
 *   leakIssues(body, {titles})   PERINGATAN untuk yang tidak diperbaiki otomatis (penanda sisa, anchor bocoran, anchor panjang, dll.)
 * Bagian yang tidak disentuh: blok kode (```), baris shortcode Hugo ({{< >}}), dan baris HTML (<...>).
 */
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');
function readOwnDomain() {
  for (const f of ['hugo.toml', 'config.toml']) {
    try {
      const m = fs.readFileSync(path.join(ROOT, f), 'utf8').match(/^\s*baseURL\s*=\s*"https?:\/\/(?:www\.)?([^\/"]+)/m);
      if (m) return m[1].toLowerCase();
    } catch { /* coba file berikutnya */ }
  }
  return 'creativedesigninterior.com';
}
const OWN_DOMAIN = readOwnDomain();
const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const OWN_ABS_RE = new RegExp(`^(?:https?:)?\\/\\/(?:www\\.)?${esc(OWN_DOMAIN)}(?::\\d+)?(\\/[^\\s]*)?$`, 'i');

const LEAK_ANCHOR_RE = /(internal\s*link|link\s+ke\b|anchor\s*text|teks\s+tautan|\[\[|LINK:\d|klik\s+di\s+sini|baca\s+juga|artikel\s+nomor|link\s+artikel)/i;
const CONTACT_PATH_RE = /^\/(kontak|contact|hubungi(-kami)?|whatsapp|wa|telepon|telp)\/?$/i;
const PLACEHOLDER_TARGET_RE = /^\/?\[.*\]|^(url|link|#|\.\.\.|\/url|\/link)$|^$|placeholder|^\{\{/i;
const NESTED_RE = /\[([^\[\]\n]*?)\[([^\[\]\n]+)\]\(([^)\s\n]+)\)([^\[\]\n]*)\](?!\()/g;
const BRACKET_LEAK_RE = /[ \t]?\[((?:internal\s*link|link\s+ke|anchor\s*text)[^\]\n]*)\](?!\()/gi;
const LINK_RE = /(?<!!)\[([^\]\n]*)\]\(([^)\n]*)\)/g;
const MARKER_RE = /\[\[\[PLACEHOLDER_[^\]]*\]\]\]|\[\[(?:TABEL_|LINK:|KONTAK)[^\]]*\]\]/g;

const isPlaceholderTarget = t => PLACEHOLDER_TARGET_RE.test(t);
const norm = s => String(s || '').toLowerCase().replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
const headOf = t => String(t || '').split(/\s*[:|–—]\s+/)[0].trim();

// Baris yang boleh disentuh: bukan blok kode, bukan shortcode, bukan HTML.
function* editableLines(lines) {
  let fence = null;
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    const f = l.match(/^\s*(```+|~~~+)/);
    if (fence) { if (f && l.trim().startsWith(fence)) fence = null; continue; }
    if (f) { fence = f[1].slice(0, 3); continue; }
    if (/^\s*\{\{[<%]/.test(l) || /^\s*</.test(l)) continue;
    yield i;
  }
}

function repairLeaks(body, opts = {}) {
  const titles = opts.titles || new Map();
  const fixes = [];
  const note = m => { if (!fixes.includes(m)) fixes.push(m); };
  const lines = String(body || '').split('\n');

  for (const i of editableLines(lines)) {
    const before = lines[i];
    let out = before;

    out = out.replace(NESTED_RE, (m, pre, text, url, post) => {
      if (/!$/.test(pre)) return m;
      note('kurung siku bocoran yang membungkus link dibuka');
      return `${pre}[${text}](${url})${post}`;
    });
    out = out.replace(BRACKET_LEAK_RE, () => { note('kurung siku bocoran instruksi dibuang'); return ''; });
    out = out.replace(LINK_RE, (m, anchor, target) => {
      const t = (target.trim().split(/\s+/)[0] || '');
      if (isPlaceholderTarget(t)) { note('link dengan target placeholder dijadikan teks biasa'); return anchor; }
      if (CONTACT_PATH_RE.test(t)) { note('link ke halaman kontak yang tidak ada dijadikan teks biasa'); return anchor; }
      let url = t;
      const own = t.match(OWN_ABS_RE);
      if (own) {
        const mm = (own[1] || '/').match(/^([^?#]*)(.*)$/);
        let base = mm[1];
        if (!base.endsWith('/') && !/\.[a-z0-9]{2,5}$/i.test(base)) base += '/';
        url = base + mm[2];
        note('link ke domain sendiri dijadikan relatif');
      }
      let a = anchor;
      const title = titles.get(url.split(/[?#]/)[0]);
      if (title && norm(a) === norm(title)) {
        const h = headOf(title);
        if (h && h !== title && h.split(/\s+/).length >= 2) { a = h; note('anchor berupa judul penuh dipersingkat'); }
      }
      return (a === anchor && url === t) ? m : `[${a}](${url})`;
    });

    if (out !== before) lines[i] = out.replace(/(\S)[ \t]{2,}(?=\S)/g, '$1 ').replace(/[ \t]+$/, '');
  }
  return { text: lines.join('\n'), fixes };
}

function leakIssues(body, opts = {}) {
  const titles = opts.titles || new Map();
  const issues = [];
  const lines = String(body || '').split('\n');
  const idx = [...editableLines(lines)];
  const text = idx.map(i => lines[i]).join('\n');
  const short = s => String(s).replace(/\s+/g, ' ').slice(0, 60);

  const markers = text.match(MARKER_RE);
  if (markers) issues.push(`penanda sisa di teks: ${[...new Set(markers)].slice(0, 3).join(', ')}`);
  if (new RegExp(NESTED_RE.source).test(text)) issues.push('kurung siku bocoran membungkus link');
  if (new RegExp(BRACKET_LEAK_RE.source, 'i').test(text)) issues.push('kurung siku bocoran instruksi (mis. [internal link ke ...])');
  const noLinks = text.replace(LINK_RE, ' ');
  if (/\banchor text\b/i.test(noLinks)) issues.push('kata "anchor text" tertinggal di teks');

  const seen = new Map();
  for (const m of text.matchAll(LINK_RE)) {
    const anchor = m[1].trim(), t = (m[2].trim().split(/\s+/)[0] || '');
    if (LEAK_ANCHOR_RE.test(anchor)) issues.push(`anchor bocoran instruksi: "${short(anchor)}"`);
    if (isPlaceholderTarget(t)) issues.push(`target placeholder: (${short(t)})`);
    if (CONTACT_PATH_RE.test(t)) issues.push(`link ke halaman kontak yang tidak ada: (${t})`);
    if (OWN_ABS_RE.test(t)) issues.push('link absolut ke domain sendiri (sebaiknya path relatif)');
    if (anchor.split(/\s+/).filter(Boolean).length > 12) issues.push(`anchor terlalu panjang (>12 kata): "${short(anchor)}…"`);
    const title = titles.get(t.split(/[?#]/)[0]);
    if (title && norm(anchor) === norm(title)) issues.push(`anchor sama persis dengan judul tujuan: "${short(anchor)}"`);
    if (t.startsWith('/') && !t.startsWith('//')) { const k = t.split(/[?#]/)[0].replace(/\/?$/, '/'); seen.set(k, (seen.get(k) || 0) + 1); }
  }
  for (const [k, n] of seen) if (n > 1) issues.push(`link ke ${k} muncul ${n} kali`);
  return [...new Set(issues)];
}

module.exports = { repairLeaks, leakIssues, isPlaceholderTarget, headOf, LEAK_ANCHOR_RE, CONTACT_PATH_RE, OWN_ABS_RE, OWN_DOMAIN, MARKER_RE, NESTED_RE, BRACKET_LEAK_RE, LINK_RE };
