// parse.mjs: turns README.md into structured data for the Learn site.
//
// README.md stays the single source of truth. Contributors keep editing one
// row in one table; this parser reads every table under "Resources" and
// "Community", the Start Here table and the Learning Paths, and the site is
// rebuilt from them. Nothing here is hand-maintained.

/** Sections, keyed by the README anchor that precedes each table. */
export const SECTIONS = {
  'beginner-level-resources': { id: 'learn', label: 'Courses & Books', level: 'Beginner', icon: '🟢' },
  'intermediate-level-resources': { id: 'learn', label: 'Courses & Books', level: 'Intermediate', icon: '🔵' },
  'specifications-and-reference': { id: 'specs', label: 'Specifications & Reference', icon: '📐' },
  'software-and-tools': { id: 'tools', label: 'Software & Tools', icon: '🛠️' },
  'software-ecosystem-and-porting': { id: 'ecosystem', label: 'Ecosystem & Porting', icon: '📦' },
  'open-risc-v-implementations': { id: 'cores', label: 'Open Implementations', icon: '🧩' },
  'verification-and-compliance': { id: 'verification', label: 'Verification & Compliance', icon: '✅' },
  'available-risc-v-boards-development-kits-tablets-and-laptops': { id: 'boards', label: 'Boards & Hardware', icon: '💻' },
  'articles-and-presentations': { id: 'articles', label: 'Articles & Talks', icon: '📄' },
  '32-bit-hardware': { id: 'boards', label: 'Boards & Hardware', icon: '💻', bits: '32-bit' },
  '64-bit-hardware': { id: 'boards', label: 'Boards & Hardware', icon: '💻', bits: '64-bit' },
  community: { id: 'community', label: 'Community', icon: '🤝' },
};

/** Section order on the page (ids from SECTIONS). */
export const SECTION_ORDER = ['learn', 'specs', 'tools', 'ecosystem', 'cores', 'verification', 'boards', 'articles', 'community'];

const COL = {
  name: ['resource', 'tool', 'name', 'specification', 'board or dev kit', 'where'],
  author: ['author(s)', 'maintainer', 'company'],
  description: ['description', 'what'],
  access: ['access'],
  added: ['date added'],
  soc: ['soc'],
  core: ['risc-v core'],
  frequency: ['frequency'],
};

/**
 * Keyword tags. Each tag lists word patterns matched against the name,
 * description and link labels. Keep them few and useful for filtering: a tag
 * that matches almost everything, or almost nothing, does not help anyone.
 */
export const TAG_RULES = [
  ['Assembly', /\bassembl(y|er)\b|\basm\b/i],
  ['Vector', /\bvector\b|\bRVV\b/i],
  ['Operating systems', /\boperating system|\bxv6\b|\bkernel\b|\bOS\b|\bunix\b/i],
  ['Linux', /\blinux\b|\bdebian\b|\bfedora\b|\bubuntu\b|\barch linux\b|\bopenEuler\b|\bgentoo\b/i],
  ['Embedded', /\bembedded\b|\bmicrocontroller|\bMCU\b|\bRTOS\b|\bzephyr\b|\bfreertos\b|\bbare[- ]metal\b/i],
  ['FPGA', /\bFPGA\b/i],
  ['Simulator', /\bsimulat(or|ion|ed)\b|\bemulat(or|ion)\b|\bQEMU\b|\bspike\b|\brenode\b/i],
  ['Compilers', /\bcompiler|\btoolchain|\bLLVM\b|\bGCC\b|\bGNU\b/i],
  ['CPU design', /\bpipelin|\bdatapath\b|\bCPU core\b|\bbuild(ing)? a (RISC-V )?(CPU|core|processor)|\bmicroarchitecture\b|\bSoC design\b/i],
  ['HDL', /\bverilog\b|\bsystemverilog\b|\bVHDL\b|\bchisel\b|\bspinalhdl\b|\bHDL\b/i],
  ['Security', /\bsecurity\b|\bsecure\b|\bcrypto|\breturn-oriented\b|\bCHERI\b|\bTEE\b/i],
  ['Privileged', /\bprivileged\b|\bSBI\b|\bfirmware\b|\bboot\b|\binterrupt|\bhypervisor\b/i],
  ['Testing', /\btest(s|ing)?\b|\bverification\b|\bcompliance\b|\bformal\b|\bRISCOF\b/i],
  ['HPC', /\bHPC\b|\bhigh[- ]performance\b|\bsupercomput/i],
  ['AI / ML', /\bmachine learning\b|\bML\b|\bAI\b|\bneural\b|\bLLM\b|\bTinyML\b/i],
  ['Video', /\bvideo|\byoutube\b|\bbilibili\b|\blectures?\b/i],
  ['Hands-on labs', /\blabs?\b|\bexercises?\b|\bprojects?\b|\bhands[- ]on\b|\bplayground\b|\binteractive\b/i],
  ['In browser', /\bbrowser\b|\bweb-based\b|\bonline (simulator|editor)\b/i],
  ['Chinese', /\(chinese\)|\bchinese\b/i],
  ['Free', /\bfree\b|\bopen educational\b|\bOER\b/i],
];

/** The kind of thing a link points at, from its label and host. */
export function linkKind(label, url) {
  const l = `${label} ${url}`.toLowerCase();
  if (/github\.com|gitlab|codeberg/.test(l)) return 'Code';
  if (/\.pdf\b|\bpdf\b/.test(l)) return 'PDF';
  if (/youtube|youtu\.be|bilibili|video/.test(l)) return 'Video';
  if (/amazon|a\.co\/|book/.test(l)) return 'Book';
  if (/arxiv|doi\.org|mdpi|ieee|acm\.org|article|paper/.test(l)) return 'Paper';
  if (/edx|coursera|udemy|training\.linuxfoundation|course/.test(l)) return 'Course';
  return 'Website';
}

const stripMd = (s) =>
  String(s ?? '')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/__([^_]+)__/g, '$1')
    .replace(/(^|\s)\*([^*]+)\*/g, '$1$2')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/<[^>]+>/g, '')
    .replace(/\s+/g, ' ')
    .trim();

export const plain = stripMd;

/** Markdown links in a cell, in order. */
export function links(cell) {
  const out = [];
  const re = /\[([^\]]+)\]\(([^)\s]+)\)/g;
  let m;
  while ((m = re.exec(cell))) out.push({ label: stripMd(m[1]), url: m[2] });
  return out;
}

export function slugify(s) {
  return stripMd(s)
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
}

function cells(row) {
  let r = row.trim();
  if (r.startsWith('|')) r = r.slice(1);
  if (r.endsWith('|')) r = r.slice(0, -1);
  // Pipes never appear inside link targets in this README; split plainly.
  return r.split('|').map((c) => c.trim());
}

function columnIndex(header) {
  const idx = {};
  header.forEach((h, i) => {
    const k = stripMd(h).toLowerCase();
    for (const [field, names] of Object.entries(COL)) if (names.includes(k) && !(field in idx)) idx[field] = i;
  });
  return idx;
}

export function tagsFor(text) {
  return TAG_RULES.filter(([, re]) => re.test(text)).map(([t]) => t);
}

/**
 * Parse the README.
 * @param {string} md README.md contents
 * @returns {{resources: object[], startHere: object[], paths: object[], stamp: string|null}}
 */
export function parseReadme(md) {
  const lines = md.split(/\r?\n/);
  const resources = [];
  const startHere = [];
  const seen = new Map();
  let anchor = null;
  let subLabel = null;
  let stamp = null;

  const stampLine = lines.find((l) => /Links last verified/.test(l));
  if (stampLine) stamp = stripMd(stampLine.replace(/^>\s*/, '')).replace(/^\S+\s+/, '');

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const a = line.match(/<a id="([^"]+)"><\/a>/);
    if (a) {
      anchor = a[1];
      subLabel = null;
      continue;
    }
    const h = line.match(/^#{2,4}\s+(.*)$/);
    if (h) {
      const text = stripMd(h[1]);
      if (/32-bit hardware/i.test(text)) subLabel = '32-bit';
      else if (/64-bit hardware/i.test(text)) subLabel = '64-bit';
      continue;
    }
    if (!line.startsWith('|') || !lines[i + 1] || !/^\|?\s*:?-{3,}/.test(lines[i + 1])) continue;

    // A table starts here.
    const header = cells(line);
    const idx = columnIndex(header);
    let j = i + 2;
    const rows = [];
    while (j < lines.length && lines[j].trim().startsWith('|')) rows.push(cells(lines[j++]));
    i = j - 1;

    if (anchor === 'start-here') {
      for (const c of rows) {
        const l = links(c[2] || '')[0];
        startHere.push({ name: stripMd(c[0]), description: stripMd(c[1]), url: l?.url, linkLabel: l?.label });
      }
      continue;
    }
    const sec = SECTIONS[anchor];
    if (!sec || idx.name === undefined) continue;
    if (sec.bits) subLabel = sec.bits;

    for (const c of rows) {
      const nameCell = c[idx.name] || '';
      const name = stripMd(nameCell);
      if (!name) continue;
      const access = [...links(nameCell), ...links(c[idx.access] ?? '')].filter(
        (l, k, all) => all.findIndex((x) => x.url === l.url) === k,
      );
      const description = stripMd(c[idx.description] ?? '');
      const author = idx.author !== undefined ? stripMd(c[idx.author]) : '';
      const added = idx.added !== undefined ? (stripMd(c[idx.added]).match(/\d{4}-\d{2}-\d{2}/) || [null])[0] : null;
      const hardware = {};
      for (const f of ['soc', 'core', 'frequency']) if (idx[f] !== undefined && stripMd(c[idx[f]])) hardware[f] = stripMd(c[idx[f]]);
      if (subLabel) hardware.bits = subLabel;

      let slug = slugify(name) || `item-${resources.length + 1}`;
      if (seen.has(slug)) slug = `${slug}-${seen.get(slug) + 1}`;
      seen.set(slugify(name), (seen.get(slugify(name)) || 0) + 1);

      const text = `${name} ${description} ${access.map((l) => l.label).join(' ')}`;
      const kinds = [...new Set(access.map((l) => linkKind(l.label, l.url)))];
      const tags = tagsFor(text);
      if (subLabel) tags.unshift(subLabel);
      resources.push({
        id: slug,
        name,
        author,
        description,
        section: sec.id,
        sectionLabel: sec.label,
        level: sec.level || null,
        tags,
        kinds,
        links: access.map((l) => ({ ...l, kind: linkKind(l.label, l.url) })),
        added,
        ...(Object.keys(hardware).length ? { hardware } : {}),
      });
    }
  }

  return { resources, startHere, paths: parsePaths(lines), stamp };
}

/** The Learning Paths: bold title lines followed by numbered steps. */
export function parsePaths(lines) {
  const start = lines.findIndex((l) => /<a id="learning-paths">/.test(l));
  if (start < 0) return [];
  const paths = [];
  let cur = null;
  for (let i = start + 1; i < lines.length; i++) {
    const l = lines[i];
    if (/^---\s*$/.test(l) || /^<a id=/.test(l)) {
      if (paths.length) break;
      continue;
    }
    const t = l.match(/^\*\*(.+?)\*\*\s*$/);
    if (t) {
      const [title, subtitle] = stripMd(t[1]).split(/:\s*/, 2);
      cur = { id: slugify(title), title, subtitle: subtitle || '', steps: [] };
      paths.push(cur);
      continue;
    }
    const s = l.match(/^\d+\.\s+(.*)$/);
    if (s && cur) {
      const [label, ...rest] = s[1].split(/:\s+/);
      cur.steps.push({ label: stripMd(label), text: stripMd(rest.join(': ')), raw: s[1] });
    }
  }
  return paths;
}

/**
 * Link each Learning Path step to the resources it names. The steps cite
 * resources by title in prose ("*The RISC-V Reader*, with the ISA Explorer"),
 * so match on names that appear in the step text, longest first, so that
 * "Introduction to RISC-V (LFD110)" wins over a shorter overlapping name.
 */
export function linkPathSteps(paths, resources) {
  const norm = (s) => ` ${String(s).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()} `;
  // Every way a step may cite a resource: its full name, the halves around a
  // colon ("LinuxFoundationX: Building a RISC-V CPU Core"), the name without
  // "RISC-V " or a trailing "episode ..." and an acronym in parentheses
  // ("Boot and Runtime Services (BRS)").
  const variants = [];
  for (const r of resources) {
    const base = r.name.replace(/\s*\(([^)]*)\)\s*/g, ' ').trim();
    const v = new Set([r.name, base, ...base.split(/:\s+/), base.replace(/^RISC-V\s+/i, ''), base.replace(/\s+episode\b.*$/i, '')]);
    for (const m of r.name.matchAll(/\(([A-Z][A-Za-z0-9-]{1,10})\)/g)) v.add(m[1]);
    for (const x of v) {
      const n = norm(x);
      if (n.trim().length >= 3 && !/^ (risc v|the|course|book) $/.test(n)) variants.push({ id: r.id, n });
    }
  }
  variants.sort((a, b) => b.n.length - a.n.length);
  for (const p of paths)
    for (const st of p.steps) {
      let hay = norm(st.text || st.raw);
      const ids = [];
      for (const { id, n } of variants) {
        if (!hay.includes(n)) continue;
        // Consume the matched words so a shorter name inside a longer one
        // ("Computer Architecture" in "Digital Design & Computer
        // Architecture") does not match twice.
        hay = hay.split(n).join(' \u0000 ');
        if (!ids.includes(id)) ids.push(id);
      }
      st.resources = ids;
    }
  return paths;
}
