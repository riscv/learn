#!/usr/bin/env node
// build.mjs: builds the Learn site (tech.riscv.org/learn/) from README.md.
//
//   node site/build.mjs            -> site/dist/
//   node site/build.mjs --check    -> parse only, fail on problems (CI on PRs)
//
// No dependencies: Node's standard library only, so the site cannot break on
// an npm update and a contributor never has to install anything.

import { readFileSync, writeFileSync, mkdirSync, rmSync, copyFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { parseReadme, linkPathSteps, SECTIONS, SECTION_ORDER } from './lib/parse.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..');
const out = join(here, 'dist');
const SITE_URL = 'https://tech.riscv.org/learn/';
const check = process.argv.includes('--check');

// GitHub star count for the header, fetched at build time (the page refreshes
// it live too). Offline or rate-limited builds just show the pill without a number.
const shortCount = (n) => (n >= 1000 ? `${(n / 1000).toFixed(n >= 10000 ? 0 : 1).replace(/\.0$/, '')}k` : String(n));
let ghStars = null;
if (!check) {
  try {
    const headers = { 'User-Agent': 'learn-site-build', Accept: 'application/vnd.github+json' };
    if (process.env.GITHUB_TOKEN) headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
    const res = await fetch('https://api.github.com/repos/riscv/learn', { headers, signal: AbortSignal.timeout(8000) });
    if (res.ok) ghStars = (await res.json()).stargazers_count ?? null;
  } catch {
    /* keep null */
  }
}

const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

const md = readFileSync(join(root, 'README.md'), 'utf8');
const data = parseReadme(md);
linkPathSteps(data.paths, data.resources);

// AI summaries are generated offline (site/scripts/summarize.py) and kept in
// the repo, keyed by resource id with a hash of the text they were made from.
// A summary whose source text has changed since is dropped, not shown stale.
const sumPath = join(here, 'data', 'summaries.json');
const summaries = existsSync(sumPath) ? JSON.parse(readFileSync(sumPath, 'utf8')) : { items: {} };
const sourceHash = (r) =>
  createHash('sha256')
    .update(JSON.stringify([r.name, r.author, r.description, r.links.map((l) => l.url)]))
    .digest('hex')
    .slice(0, 16);
// Short card text depends only on the description, so a link fix keeps it.
const descHash = (r) => createHash('sha256').update(r.description || '').digest('hex').slice(0, 16);
let withSummary = 0;
// Short card text for long README descriptions (site/data/card-text.json); the
// full description still shows in the details panel. Dropped once the row changes.
const cardPath = join(here, 'data', 'card-text.json');
const cardText = existsSync(cardPath) ? JSON.parse(readFileSync(cardPath, 'utf8')).items || {} : {};
const CARD_MAX = 100;
const longNoShort = [];
// Rows in tables without a "Date Added" column get the date the row first
// appeared in README.md's git history (needs a full clone; skipped otherwise).
const firstSeen = (needle) => {
  try {
    const out = execFileSync('git', ['log', '--reverse', '--format=%as', `-S${needle}`, '--', 'README.md'], { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    return out.split('\n')[0] || null;
  } catch {
    return null;
  }
};
for (const r of data.resources) {
  if (!r.added) r.added = firstSeen(r.links[0]?.url || r.name) || firstSeen(r.name);
}
for (const r of data.resources) {
  r.hash = sourceHash(r);
  r.descHash = descHash(r);
  const c = cardText[r.id];
  if (c && c.hash === r.descHash && c.text) r.short = c.text;
  else if ((r.description || '').length > CARD_MAX) longNoShort.push(r.id);
  const s = summaries.items?.[r.id];
  if (s && s.hash === r.hash && s.summary) {
    r.summary = s.summary;
    withSummary++;
  }
}

// ---- Checks (run on every PR) ------------------------------------------------
const problems = [];
const ids = new Set();
for (const r of data.resources) {
  if (ids.has(r.id)) problems.push(`duplicate id ${r.id}`);
  ids.add(r.id);
  if (!r.links.length) problems.push(`${r.name}: no link`);
  for (const l of r.links) if (!/^(https?:\/\/|articles\/)/.test(l.url)) problems.push(`${r.name}: odd link ${l.url}`);
}
for (const sec of SECTION_ORDER)
  if (!data.resources.some((r) => r.section === sec)) problems.push(`section ${sec} parsed no rows (README layout changed?)`);
if (data.resources.length < 100) problems.push(`only ${data.resources.length} resources parsed`);

console.log(
  `parsed ${data.resources.length} resources, ${data.paths.length} paths, ${data.startHere.length} start-here links; ${withSummary} AI summaries current`,
);
// A warning, not a failure: a long new row still builds, and the card clamps it.
if (longNoShort.length)
  console.warn(`  note: ${longNoShort.length} description(s) over ${CARD_MAX} characters have no short card text yet (the main-branch workflow writes one): ${longNoShort.join(', ')}`);
if (problems.length) {
  console.error(problems.map((p) => `  ! ${p}`).join('\n'));
  process.exit(1);
}
if (check) process.exit(0);

// ---- Output ----------------------------------------------------------------
// Links to files in this repo (articles/*.pdf) become absolute GitHub links,
// since the site is served from a different path than the README.
for (const r of data.resources)
  for (const l of r.links) if (l.url.startsWith('articles/')) l.url = `https://github.com/riscv/learn/blob/main/${l.url}`;

const sections = SECTION_ORDER.map((id) => {
  const s = Object.values(SECTIONS).find((x) => x.id === id);
  return { id, label: s.label, icon: s.icon, count: data.resources.filter((r) => r.section === id).length };
});
const payload = {
  generated: new Date().toISOString().slice(0, 10),
  stamp: data.stamp,
  sections,
  startHere: data.startHere,
  paths: data.paths,
  resources: data.resources,
};

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });

// Static fallback: every resource as a plain list, so the page reads without
// JavaScript and search engines see the content. app.js replaces it.
const fallback = sections
  .map(
    (s) =>
      `<h2>${esc(s.label)}</h2><ul>` +
      data.resources
        .filter((r) => r.section === s.id)
        .map(
          (r) =>
            `<li><a href="${esc(r.links[0]?.url)}">${esc(r.name)}</a>${r.author ? ` (${esc(r.author)})` : ''}${r.description ? `: ${esc(r.description)}` : ''}</li>`,
        )
        .join('') +
      '</ul>',
  )
  .join('');

const tpl = readFileSync(join(here, 'src', 'index.html'), 'utf8');
const version = createHash('sha256')
  .update(readFileSync(join(here, 'src', 'app.js')))
  .update(readFileSync(join(here, 'src', 'styles.css')))
  .digest('hex')
  .slice(0, 10);
const html = tpl
  .replaceAll('{{SITE_URL}}', SITE_URL)
  .replaceAll('{{COUNT}}', String(data.resources.length))
  .replaceAll('{{VERSION}}', version)
    .replaceAll('{{GH_STARS}}', ghStars == null ? '' : String(ghStars))
    .replaceAll('{{GH_STARS_SHORT}}', ghStars == null ? '' : shortCount(ghStars))
  .replace('{{FALLBACK}}', fallback)
  // JSON inside <script>: neutralise "</" so a description can never close it.
  .replace('{{DATA}}', JSON.stringify(payload).replace(/<\//g, '<\\/'));
writeFileSync(join(out, 'index.html'), html);
copyFileSync(join(here, 'src', 'app.js'), join(out, 'app.js'));
copyFileSync(join(here, 'src', 'styles.css'), join(out, 'styles.css'));
if (existsSync(join(here, 'src', 'og.png'))) copyFileSync(join(here, 'src', 'og.png'), join(out, 'og.png'));
writeFileSync(join(out, 'resources.json'), JSON.stringify({ license: 'CC0-1.0', source: 'https://github.com/riscv/learn', ...payload }, null, 1));
writeFileSync(
  join(out, 'llms.txt'),
  `# Learn RISC-V\n\n> ${data.resources.length} community-curated RISC-V learning resources from https://github.com/riscv/learn (CC0). Machine-readable: ${SITE_URL}resources.json\n\n` +
    sections
      .map(
        (s) =>
          `## ${s.label}\n\n` +
          data.resources
            .filter((r) => r.section === s.id)
            .map((r) => `- [${r.name}](${r.links[0]?.url})${r.level ? ` (${r.level})` : ''}: ${r.description || r.author}`)
            .join('\n'),
      )
      .join('\n\n') +
    '\n',
);
writeFileSync(join(out, '.nojekyll'), '');
console.log(`wrote ${out}`);
