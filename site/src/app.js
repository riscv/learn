/* Learn RISC-V: client for tech.riscv.org/learn/.
 *
 * Plain JavaScript, no build step and no dependencies. Data comes from the
 * JSON block build.mjs writes into index.html, so the page needs one request
 * for its content. Stars live in this browser's localStorage only: nothing
 * about a visitor leaves the page. */
(function () {
  'use strict';

  const DATA = JSON.parse(document.getElementById('learn-data').textContent);
  const R = DATA.resources;
  const byId = new Map(R.map((r) => [r.id, r]));
  const SITE = location.origin + location.pathname;
  const STAR_KEY = 'riscv-learn-stars';
  const $ = (s, el = document) => el.querySelector(s);
  const esc = (s) =>
    String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const sectionOf = Object.fromEntries(DATA.sections.map((s) => [s.id, s]));

  // ---- Icons ---------------------------------------------------------------
  const I = {
    star: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3.6l2.6 5.3 5.8.8-4.2 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8L3.6 9.7l5.8-.8z"/></svg>',
    share: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="18" cy="5" r="2.6"/><circle cx="6" cy="12" r="2.6"/><circle cx="18" cy="19" r="2.6"/><path d="M8.3 10.8l7.4-4.3M8.3 13.2l7.4 4.3"/></svg>',
    ext: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/></svg>',
    close: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>',
    link: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/></svg>',
    spark: '<svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true"><path fill="currentColor" d="M12 2l1.8 6.2L20 10l-6.2 1.8L12 18l-1.8-6.2L4 10l6.2-1.8zM19 15l.9 2.1L22 18l-2.1.9L19 21l-.9-2.1L16 18l2.1-.9z"/></svg>',
  };
  const askGlyph = $('.askai--inline svg').outerHTML;

  // ---- Stars ---------------------------------------------------------------
  let stars = new Set();
  try {
    stars = new Set((JSON.parse(localStorage.getItem(STAR_KEY)) || []).filter((id) => byId.has(id)));
  } catch (e) {}
  const saveStars = () => {
    try {
      localStorage.setItem(STAR_KEY, JSON.stringify([...stars]));
    } catch (e) {}
    const n = stars.size;
    $('#starsCount').textContent = n;
    $('#starsCount').hidden = n === 0;
    $('#starFilterCount').textContent = n;
  };
  function toggleStar(id) {
    if (stars.has(id)) {
      stars.delete(id);
      toast('Removed from your stars');
    } else {
      stars.add(id);
      toast('Starred. Find it under ★ Starred');
    }
    saveStars();
    document.querySelectorAll(`[data-star="${CSS.escape(id)}"]`).forEach((b) => {
      b.setAttribute('aria-pressed', String(stars.has(id)));
      b.setAttribute('aria-label', (stars.has(id) ? 'Unstar ' : 'Star ') + byId.get(id).name);
    });
    document.querySelectorAll(`.card[data-id="${CSS.escape(id)}"]`).forEach((c) => c.classList.toggle('is-starred', stars.has(id)));
    document.querySelectorAll(`.pill[data-open="${CSS.escape(id)}"]`).forEach((c) => c.classList.toggle('is-starred', stars.has(id)));
    if (state.starred) render();
  }

  // ---- State and URL ---------------------------------------------------------
  const params = new URLSearchParams(location.search);
  const state = {
    q: params.get('q') || '',
    section: params.get('section') || 'all',
    level: params.get('level') || '',
    tags: new Set((params.get('tags') || '').split(',').filter(Boolean)),
    starred: params.get('starred') === '1',
    sort: params.get('sort') || 'az',
    list: (params.get('list') || '').split(',').filter((id) => byId.has(id)),
  };
  function syncUrl(openId) {
    const p = new URLSearchParams();
    if (state.q) p.set('q', state.q);
    if (state.section !== 'all') p.set('section', state.section);
    if (state.level) p.set('level', state.level);
    if (state.tags.size) p.set('tags', [...state.tags].join(','));
    if (state.starred) p.set('starred', '1');
    if (state.sort !== 'az') p.set('sort', state.sort);
    if (state.list.length) p.set('list', state.list.join(','));
    if (openId) p.set('r', openId);
    const qs = p.toString();
    history.replaceState(null, '', location.pathname + (qs ? `?${qs}` : '') + location.hash);
  }
  const resourceUrl = (id) => `${SITE}?r=${encodeURIComponent(id)}`;

  // ---- Search ----------------------------------------------------------------
  const fold = (s) =>
    String(s || '')
      .normalize('NFKD')
      .replace(/[̀-ͯ]/g, '')
      .toLowerCase();
  const idx = R.map((r) => ({
    r,
    name: fold(r.name),
    author: fold(r.author),
    tags: fold(r.tags.join(' ') + ' ' + r.kinds.join(' ') + ' ' + (r.level || '') + ' ' + r.sectionLabel),
    desc: fold(
      [r.description, r.summary, r.links.map((l) => l.label).join(' '), r.hardware && Object.values(r.hardware).join(' ')].join(' '),
    ),
  }));
  function score(e, terms) {
    let s = 0;
    for (const t of terms) {
      let hit = 0;
      if (e.name.includes(t)) hit = e.name.startsWith(t) || e.name.includes(' ' + t) ? 10 : 6;
      else if (e.tags.includes(t)) hit = 4;
      else if (e.author.includes(t)) hit = 3;
      else if (e.desc.includes(t)) hit = 1.5;
      if (!hit) return 0;
      s += hit;
    }
    return s;
  }
  const terms = () => fold(state.q).split(/\s+/).filter(Boolean);
  function hl(text) {
    const ts = terms().filter((t) => t.length > 1);
    let out = esc(text);
    if (!ts.length) return out;
    const re = new RegExp(`(${ts.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})`, 'gi');
    return out.replace(re, '<mark>$1</mark>');
  }

  function filtered({ ignoreSection = false, ignoreTags = false } = {}) {
    const ts = terms();
    let list = idx
      .map((e) => ({ r: e.r, s: ts.length ? score(e, ts) : 1 }))
      .filter((x) => x.s > 0)
      .filter(({ r }) => ignoreSection || state.section === 'all' || r.section === state.section)
      .filter(({ r }) => !state.level || r.level === state.level)
      .filter(({ r }) => ignoreTags || [...state.tags].every((t) => r.tags.includes(t)))
      .filter(({ r }) => !state.starred || stars.has(r.id))
      .filter(({ r }) => !state.list.length || state.list.includes(r.id));
    const by = state.sort === 'new' ? (a, b) => (b.r.added || '').localeCompare(a.r.added || '') || a.r.name.localeCompare(b.r.name)
      : state.sort === 'match' && ts.length ? (a, b) => b.s - a.s || a.r.name.localeCompare(b.r.name)
      : (a, b) => a.r.name.localeCompare(b.r.name, 'en', { sensitivity: 'base' });
    return list.sort(by).map((x) => x.r);
  }

  // ---- Rendering -------------------------------------------------------------
  const lvlBadge = (r) =>
    r.level ? `<span class="lvl"><i class="dot ${r.level === 'Beginner' ? 'dot--b' : 'dot--i'}"></i>${r.level}</span>` : '';
  // "A, B, C and D" on a card reads "A et al."; the details panel keeps every name.
  const shortAuthor = (a) => {
    const names = a.split(/\s*,\s*|\s+and\s+/).filter(Boolean);
    return names.length > 2 ? `${names[0]} et al.` : a;
  };
  const descOf = (r) =>
    r.description ||
    (r.hardware ? [r.hardware.soc, r.hardware.core, r.hardware.frequency].filter(Boolean).join(' · ') : '') ||
    r.author;

  function card(r) {
    const sec = sectionOf[r.section];
    const starred = stars.has(r.id);
    const main = r.links[0];
    return `<article class="card${starred ? ' is-starred' : ''}" data-id="${esc(r.id)}">
      <div class="card__meta"><span>${sec.icon} ${esc(sec.label)}</span>${lvlBadge(r)}</div>
      <h3 class="card__title"><button type="button" data-open="${esc(r.id)}">${hl(r.name)}</button></h3>
      ${r.author || r.added ? `<div class="card__by">${r.author ? hl(shortAuthor(r.author)) : ''}${r.added ? `${r.author ? ' ' : ''}<time class="card__date" datetime="${esc(r.added)}">${r.author ? '· ' : ''}Added ${esc(r.added)}</time>` : ''}</div>` : ''}
      <p class="card__desc">${hl(r.short || descOf(r))}</p>
      <div class="card__tags">${r.tags.slice(0, 4).map((t) => `<span class="mini">${esc(t)}</span>`).join('')}</div>
      <div class="card__foot">
        ${main ? `<a class="open" href="${esc(main.url)}" target="_blank" rel="noopener" data-track="open"><span>${esc(main.label.length > 16 ? 'Open' : main.label)}</span>${I.ext}</a>` : ''}
        ${r.links.length > 1 ? `<span class="kinds" title="${r.links.length - 1} more link${r.links.length > 2 ? 's' : ''} in the details">+${r.links.length - 1}</span>` : ''}
        <span class="spacer"></span>

        <button type="button" class="cbtn" data-share="${esc(r.id)}" aria-label="Share ${esc(r.name)}" title="Share">${I.share}</button>
        <button type="button" class="cbtn cbtn--star" data-star="${esc(r.id)}" aria-pressed="${starred}" aria-label="${starred ? 'Unstar' : 'Star'} ${esc(r.name)}" title="Star">${I.star}</button>
      </div>
    </article>`;
  }

  function renderControls() {
    const pool = filtered({ ignoreSection: true });
    const counts = {};
    pool.forEach((r) => (counts[r.section] = (counts[r.section] || 0) + 1));
    $('#secSel').innerHTML =
      `<option value="all">All categories (${pool.length})</option>` +
      DATA.sections.map((s) => `<option value="${s.id}">${esc(s.label)} (${counts[s.id] || 0})</option>`).join('');
    $('#secSel').value = state.section;
    $('#lvlSel').value = state.level;
  }

  function renderTags() {
    const pool = filtered({ ignoreTags: true });
    const counts = {};
    pool.forEach((r) => r.tags.forEach((t) => (counts[t] = (counts[t] || 0) + 1)));
    for (const t of state.tags) counts[t] = counts[t] || 0;
    const tags = Object.entries(counts)
      .filter(([t, n]) => n > 0 || state.tags.has(t))
      .sort((a, b) => a[0].localeCompare(b[0]));
    $('#topicList').innerHTML = tags
      .map(([t, n]) => `<button type="button" class="opt" data-tag="${esc(t)}" aria-pressed="${state.tags.has(t)}"><i></i>${esc(t)}<small>${n}</small></button>`)
      .join('');
    const tc = $('#topicCount');
    tc.hidden = !state.tags.size;
    tc.textContent = state.tags.size;
  }

  function renderActive() {
    const chips = [];
    const x = (label, attr) => `<button type="button" class="achip" ${attr} aria-label="Remove filter ${esc(label)}">${esc(label)}<span aria-hidden="true">×</span></button>`;
    if (state.q) chips.push(x(`“${state.q}”`, 'data-clear="q"'));
    if (state.section !== 'all') chips.push(x(sectionOf[state.section].label, 'data-clear="section"'));
    if (state.level) chips.push(x(state.level, 'data-clear="level"'));
    for (const t of state.tags) chips.push(x(t, `data-tag="${esc(t)}"`));
    if (state.starred) chips.push(x('Starred', 'data-clear="starred"'));
    const row = $('#activeRow');
    row.hidden = !chips.length;
    row.innerHTML = chips.join('') + (chips.length > 1 ? '<button type="button" class="linkbtn" data-clear="all">Clear all</button>' : '');
  }

  function render() {
    const list = filtered();
    $('#grid').innerHTML = list.map(card).join('');
    $('#empty').hidden = list.length > 0;
    const active = state.q || state.section !== 'all' || state.level || state.tags.size || state.starred;
    $('#resultLine').textContent = `${list.length} of ${R.length} resources`;
    $('#starFilter').setAttribute('aria-pressed', String(state.starred));
    $('#sort').value = state.sort;
    renderControls();
    renderTags();
    renderActive();
    renderShared();
    syncUrl(currentOpen);
  }

  function renderShared() {
    const bar = $('#sharedBar');
    if (state.starred && stars.size) {
      bar.hidden = false;
      bar.innerHTML = `<span>★ Your starred list: <b>${stars.size}</b> resource${stars.size === 1 ? '' : 's'}, saved in this browser.</span>
        <button class="btn btn--sm" type="button" id="shareStars">${I.share} Share my list</button>`;
    } else if (state.starred) {
      bar.hidden = false;
      bar.innerHTML = '<span>Nothing starred yet. Press ☆ on any resource to keep it here; stars stay in this browser.</span>';
    } else if (state.list.length) {
      bar.hidden = false;
      bar.innerHTML = `<span>You are viewing a shared list of <b>${state.list.length}</b> resources.</span>
        <button class="btn btn--sm" type="button" id="saveList">★ Save all to my stars</button>
        <button class="linkbtn" type="button" id="exitList">Show everything</button>`;
    } else bar.hidden = true;
  }

  function renderStatic() {
    const counts = { paths: DATA.paths.length, sections: DATA.sections.length };
    const stampDate = (DATA.stamp || '').match(/\d{4}-\d{2}-\d{2}/);
    $('#stats').innerHTML =
      `<a href="#browse" data-browse-all><b>${R.length}</b> resources</a><a href="#browse" data-browse-all><b>${counts.sections}</b> categories</a><a href="#paths"><b>${counts.paths}</b> learning paths</a>` +
      (stampDate ? `<span>links checked <b>${stampDate[0]}</b></span>` : '') +
      `<a class="hero__all" href="#browse" data-browse-all>Browse everything →</a>`;
    {
      // The README stamp reads "Links last verified: DATE — OK: n, ...": keep it, minus the em dash.
      const st = (DATA.stamp || '').replace(/\s*\u2014\s*/g, ' · ');
      $('#stamp').textContent = (st ? `${st} · ` : '') + `Page built ${DATA.generated}`;
    }

    $('#freshList').innerHTML = R.filter((r) => r.added)
      .sort((a, b) => b.added.localeCompare(a.added) || a.name.localeCompare(b.name))
      .slice(0, 5)
      .map((r) => `<li><button type="button" data-open="${esc(r.id)}"><b>${esc(r.name)}</b><span>${esc(sectionOf[r.section].label)} · ${esc(r.added)}</span></button></li>`)
      .join('');

    $('#startHere').innerHTML = DATA.startHere
      .map((s) => `<a class="sh" href="${esc(s.url)}" target="_blank" rel="noopener"><b>${esc(s.name)}</b><span>${esc(s.description)}</span><em>${esc(new URL(s.url).host.replace(/^www\./, ''))} ↗</em></a>`)
      .join('');

    const accents = ['var(--gold)', 'var(--teal)', 'var(--violet)'];
    $('#pathsList').innerHTML = DATA.paths
      .map(
        (p, i) => `<article class="path" style="--accent:${accents[i % 3]}">
        <h3>${esc(p.title)}</h3><p class="path__sub">${esc(p.subtitle)}</p>
        <ol class="steps">${p.steps
          .map(
            (s) => `<li><b>${esc(s.label)}</b>
              ${s.resources.length ? `<div class="pills">${s.resources.map((id) => `<button type="button" class="pill${stars.has(id) ? ' is-starred' : ''}" data-open="${esc(id)}">${esc(shortName(byId.get(id).name))}</button>`).join('')}</div>` : `<div class="muted small">${esc(s.text)}</div>`}
            </li>`,
          )
          .join('')}</ol></article>`,
      )
      .join('');
  }
  // Path pills cite resources the way the path text does: the part before a
  // colon ("CS61C", "The RISC-V Reader"), without parenthetical editions.
  const shortName = (n) => {
    const [first, ...rest] = n.split(/:\s/);
    // "LinuxFoundationX: Building a RISC-V CPU Core": an edX publisher prefix,
    // not the title.
    const head = (/^\w+X$/.test(first) && rest.length ? rest.join(': ') : first).replace(/\s*\([^)]*\)/g, '').trim();
    return head.length >= 3 ? head : n;
  };

  // ---- Drawer ----------------------------------------------------------------
  let currentOpen = null;
  const drawer = $('#drawer');
  function pathsFor(id) {
    const out = [];
    DATA.paths.forEach((p) => p.steps.forEach((s, i) => s.resources.includes(id) && out.push(`${p.title} path, step ${i + 1}: ${s.label}`)));
    return out;
  }
  function related(r) {
    return R.filter((x) => x.id !== r.id && x.section === r.section)
      .map((x) => ({ x, s: x.tags.filter((t) => r.tags.includes(t)).length + (x.level === r.level ? 0.5 : 0) }))
      .filter((o) => o.s >= 1)
      .sort((a, b) => b.s - a.s || a.x.name.localeCompare(b.x.name))
      .slice(0, 4)
      .map((o) => o.x);
  }
  function openDrawer(id, push = true) {
    const r = byId.get(id);
    if (!r) return;
    currentOpen = id;
    const sec = sectionOf[r.section];
    const starred = stars.has(id);
    const hw = r.hardware
      ? `<dl class="d-hw">${[['SoC', r.hardware.soc], ['Core', r.hardware.core], ['Clock', r.hardware.frequency], ['Width', r.hardware.bits]]
          .filter(([, v]) => v)
          .map(([k, v]) => `<dt>${k}</dt><dd>${esc(v)}</dd>`)
          .join('')}</dl>`
      : '';
    const inPaths = pathsFor(id);
    const rel = related(r);
    $('#drawerBody').innerHTML = `
      <div class="d-top"><div class="card__meta"><span>${sec.icon} ${esc(sec.label)}</span>${lvlBadge(r)}${r.added ? `<span>added ${esc(r.added)}</span>` : ''}</div>
        <button class="iconbtn close" type="button" data-close aria-label="Close">${I.close}</button></div>
      <h2 class="d-title" id="dTitle">${esc(r.name)}</h2>
      ${r.author ? `<div class="d-by">${esc(r.author)}</div>` : ''}
      ${r.description ? `<p class="d-desc">${esc(r.description)}</p>` : ''}
      ${hw}
      ${r.summary ? `<section class="d-ai"><h3>${I.spark} What you will learn</h3><p>${esc(r.summary)}</p><small>AI-generated from this listing and the resource's own page. Check the resource itself for details.</small></section>` : ''}
      <div class="d-links">${r.links.map((l, i) => `<a class="${i ? 'btn btn--ghost' : 'btn'}" href="${esc(l.url)}" target="_blank" rel="noopener">${esc(l.label)} ${I.ext}</a>`).join('')}</div>
      <div class="d-actions">
        <button class="btn btn--ghost" type="button" data-star="${esc(id)}" aria-pressed="${starred}" aria-label="${starred ? 'Unstar' : 'Star'} ${esc(r.name)}">★ <span data-star-label>${starred ? 'Starred' : 'Star'}</span></button>
        <button class="askai" type="button" data-ask="${esc(id)}">${askGlyph}<span>Ask AI about this</span></button>
      </div>
      ${r.tags.length ? `<div class="d-sec"><h3>Topics</h3><div class="card__tags">${r.tags.map((t) => `<button type="button" class="tag" data-tag-go="${esc(t)}">${esc(t)}</button>`).join('')}</div></div>` : ''}
      ${inPaths.length ? `<div class="d-sec"><h3>On a learning path</h3>${inPaths.map((p) => `<div class="small muted">${esc(p)}</div>`).join('')}</div>` : ''}
      <div class="d-sec"><h3>Share</h3>${shareBlock(resourceUrl(id), `${r.name}: a RISC-V learning resource`)}</div>
      ${rel.length ? `<div class="d-sec"><h3>Related</h3><div class="related">${rel.map((x) => `<button type="button" data-open="${esc(x.id)}">${esc(x.name)}<small>${esc(x.author || '')}</small></button>`).join('')}</div></div>` : ''}
      <div class="d-sec small muted">Something wrong or outdated? <a href="https://github.com/riscv/learn/issues/new?title=${encodeURIComponent('Update: ' + r.name)}&body=${encodeURIComponent(resourceUrl(id) + '\n\nWhat should change:\n')}" target="_blank" rel="noopener">Tell us on GitHub</a>.</div>`;
    if (!drawer.open) drawer.showModal();
    drawer.scrollTop = 0;
    $('#drawerBody').scrollTop = 0;
    syncKapaButtons();
    syncUrl(id);
    document.title = `${r.name} · Learn RISC-V`;
  }
  drawer.addEventListener('close', () => {
    currentOpen = null;
    document.title = `Learn RISC-V · ${R.length} courses, books, tools, cores and boards`;
    syncUrl();
  });
  drawer.addEventListener('click', (e) => {
    if (e.target === drawer) drawer.close();
  });

  // ---- Share -----------------------------------------------------------------
  function shareBlock(url, title) {
    const u = encodeURIComponent(url);
    const t = encodeURIComponent(title);
    return `<div class="share">
      ${navigator.share ? `<button type="button" data-native="${esc(url)}" data-title="${esc(title)}">${I.share} Share…</button>` : ''}
      <button type="button" data-copy="${esc(url)}">${I.link} Copy link</button>
      <a href="https://www.linkedin.com/sharing/share-offsite/?url=${u}" target="_blank" rel="noopener">LinkedIn</a>
      <a href="https://x.com/intent/post?url=${u}&text=${t}" target="_blank" rel="noopener">X</a>
      <a href="https://bsky.app/intent/compose?text=${encodeURIComponent(title + ' ' + url)}" target="_blank" rel="noopener">Bluesky</a>
      <a href="https://www.reddit.com/submit?url=${u}&title=${t}" target="_blank" rel="noopener">Reddit</a>
      <a href="mailto:?subject=${t}&body=${u}">Email</a>
    </div>`;
  }
  async function quickShare(id) {
    const r = byId.get(id);
    const url = resourceUrl(id);
    if (navigator.share && matchMedia('(pointer: coarse)').matches) {
      try {
        await navigator.share({ title: r.name, text: `${r.name}: a RISC-V learning resource`, url });
        return;
      } catch (e) {
        if (e.name === 'AbortError') return;
      }
    }
    openDrawer(id);
    setTimeout(() => $('#drawerBody .share')?.scrollIntoView({ block: 'center', behavior: 'smooth' }), 60);
  }
  async function copy(text) {
    try {
      await navigator.clipboard.writeText(text);
      toast('Link copied');
    } catch (e) {
      prompt('Copy this link', text);
    }
  }

  // ---- Ask AI (kapa) ---------------------------------------------------------
  const kapaReady = () => typeof window.Kapa?.open === 'function';
  function syncKapaButtons() {
    document.querySelectorAll('[data-ask]').forEach((b) => {
      b.hidden = !kapaReady() && kapaGaveUp;
    });
  }
  let kapaGaveUp = false;
  const kapaPoll = setInterval(() => {
    if (kapaReady()) {
      clearInterval(kapaPoll);
      syncKapaButtons();
    }
  }, 300);
  setTimeout(() => {
    if (!kapaReady()) {
      kapaGaveUp = true;
      clearInterval(kapaPoll);
      syncKapaButtons();
    }
  }, 12000);
  function ask(id) {
    if (!kapaReady()) {
      toast('The assistant is still loading. Try again in a moment.');
      return;
    }
    const r = id ? byId.get(id) : null;
    let query = '';
    if (r) {
      // One clear intent per question, named the way people search for it.
      const what = r.section === 'boards' ? `the ${r.name} board` : r.section === 'cores' ? `the ${r.name} RISC-V core` : `"${r.name}"${r.author ? ` by ${r.author}` : ''}`;
      query = `What will I learn about RISC-V from ${what}, and what should I know before starting?`;
    } else if (state.q) query = state.q;
    if (drawer.open) drawer.close();
    window.Kapa.open(query ? { mode: 'ai', query, submit: Boolean(r) } : { mode: 'ai' });
  }

  // ---- GitHub stars in the header: built-in count, refreshed at most hourly -----
  (function () {
    const el = $('#ghStars');
    const show = (n) => {
      const short = n >= 1000 ? `${(n / 1000).toFixed(n >= 10000 ? 0 : 1).replace(/\.0$/, '')}k` : String(n);
      $('#ghStarsN').textContent = short;
      el.dataset.count = n;
      el.setAttribute('aria-label', `riscv/learn on GitHub, ${n.toLocaleString('en')} stars`);
      el.title = `${n.toLocaleString('en')} stars. Star riscv/learn on GitHub`;
    };
    if (Number(el.dataset.count)) show(Number(el.dataset.count));
    const KEY = 'riscv-learn-ghstars';
    try {
      const c = JSON.parse(localStorage.getItem(KEY) || 'null');
      if (c && Date.now() - c.t < 3600e3) return show(c.n);
    } catch (e) {}
    fetch('https://api.github.com/repos/riscv/learn')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!d || typeof d.stargazers_count !== 'number') return;
        show(d.stargazers_count);
        try {
          localStorage.setItem(KEY, JSON.stringify({ n: d.stargazers_count, t: Date.now() }));
        } catch (e) {}
      })
      .catch(() => {});
  })();

  // ---- Live: public reviews and ratifications ---------------------------------
  const DEV = 'https://tech.riscv.org/development/';
  fetch(DEV + 'public-reviews.json')
    .then((r) => r.json())
    .then((d) => {
      const open = (d.reviews || []).filter((x) => !x.done).sort((a, b) => (a.due || '').localeCompare(b.due || ''));
      $('#reviews').innerHTML = open.length
        ? open
            .map(
              (x) => `<a class="review" href="${esc(x.github || DEV + 'public-review/')}" target="_blank" rel="noopener"><b>${esc(x.summary)}</b><span>open until ${esc(x.due || '?')}</span></a>`,
            )
            .join('')
        : '<p class="muted small">No specification is open for public review right now. New reviews are announced on isa-dev and tech-announce.</p>';
    })
    .catch(() => {
      $('#reviews').innerHTML = '<p class="muted small">Open reviews are listed on the public review page.</p>';
    });
  fetch(DEV + 'ratified.json')
    .then((r) => r.json())
    .then((d) => {
      const specs = (d.specs || []).slice().sort((a, b) => b.date.localeCompare(a.date));
      if (!specs.length) return;
      $('#ratified').innerHTML = `<b>${d.count} ratified in ${d.year}</b>, most recent:<ul>${specs
        .slice(0, 4)
        .map((s) => `<li>${esc(s.summary)} <span class="muted">(${esc(s.date)})</span></li>`)
        .join('')}</ul>`;
    })
    .catch(() => {});

  // ---- Toast -----------------------------------------------------------------
  let toastT;
  function toast(msg) {
    const t = $('#toast');
    t.textContent = msg;
    t.hidden = false;
    clearTimeout(toastT);
    toastT = setTimeout(() => (t.hidden = true), 2200);
  }

  // ---- Events ----------------------------------------------------------------
  // Two search boxes, one query: the hero box invites (with a drop-down of
  // matches), the toolbar box sits over the results.
  const q = $('#q');
  const q2 = $('#q2');
  q.value = q2.value = state.q;
  let qT;
  function onQuery(src) {
    const other = src === q ? q2 : q;
    other.value = src.value;
    clearTimeout(qT);
    qT = setTimeout(() => {
      state.q = src.value.trim();
      if (state.q && state.sort === 'az') state.sort = 'match';
      if (!state.q && state.sort === 'match') state.sort = 'az';
      render();
    }, 90);
  }
  // The hero box stays where it is while the visitor types: a drop-down
  // under it shows the best matches, an "Ask AI" line and "See all results".
  // Only choosing "See all" (or Enter) moves the page to the results.
  const sug = $('#suggest');
  let sugItems = [];
  let sugActive = -1;
  function closeSuggest() {
    sug.hidden = true;
    q.setAttribute('aria-expanded', 'false');
    q.removeAttribute('aria-activedescendant');
    sugActive = -1;
  }
  function renderSuggest() {
    const text = q.value.trim();
    if (!text || document.activeElement !== q) return closeSuggest();
    const ts = fold(text).split(/\s+/).filter(Boolean);
    const all = idx.map((e) => ({ r: e.r, s: score(e, ts) })).filter((x) => x.s > 0);
    const top = all.sort((a, b) => b.s - a.s || a.r.name.localeCompare(b.r.name)).slice(0, 6).map((x) => x.r);
    sugItems = [
      ...top.map((r) => ({ kind: 'open', id: r.id })),
      ...(kapaReady() || !kapaGaveUp ? [{ kind: 'ask' }] : []),
      { kind: 'all' },
    ];
    const row = (it, i) => {
      const cls = `sug${i === sugActive ? ' is-active' : ''}`;
      if (it.kind === 'open') {
        const r = byId.get(it.id);
        return `<div class="${cls}" id="sug-${i}" role="option" data-i="${i}"><b>${hl(r.name)}</b><span>${esc(sectionOf[r.section].label)}${r.level ? ' · ' + r.level : ''}</span></div>`;
      }
      if (it.kind === 'ask')
        return `<div class="${cls} sug--ask" id="sug-${i}" role="option" data-i="${i}">${askGlyph}<b>Ask AI about “${esc(text)}”</b></div>`;
      return `<div class="${cls} sug--all" id="sug-${i}" role="option" data-i="${i}"><b>${all.length ? `See all ${all.length} result${all.length === 1 ? '' : 's'}` : 'No matching resources'}</b><span>→</span></div>`;
    };
    sug.innerHTML = (top.length ? '' : '<p class="sug__none">Nothing in the list matches yet.</p>') + sugItems.map(row).join('');
    sug.hidden = false;
    q.setAttribute('aria-expanded', 'true');
    if (sugActive >= 0) q.setAttribute('aria-activedescendant', `sug-${sugActive}`);
    else q.removeAttribute('aria-activedescendant');
  }
  function chooseSuggest(i) {
    const it = sugItems[i];
    if (!it) return;
    closeSuggest();
    if (it.kind === 'open') return openDrawer(it.id);
    if (it.kind === 'ask') return ask();
    $('#browse').scrollIntoView({ behavior: 'smooth' });
  }
  q.addEventListener('input', () => {
    onQuery(q);
    sugActive = -1;
    renderSuggest();
  });
  q.addEventListener('focus', renderSuggest);
  q.addEventListener('blur', () => setTimeout(closeSuggest, 150));
  q2.addEventListener('input', () => onQuery(q2));
  q.addEventListener('keydown', (e) => {
    const n = sugItems.length;
    if (e.key === 'ArrowDown' && !sug.hidden) {
      e.preventDefault();
      sugActive = (sugActive + 1) % n;
      renderSuggest();
    } else if (e.key === 'ArrowUp' && !sug.hidden) {
      e.preventDefault();
      sugActive = (sugActive - 1 + n) % n;
      renderSuggest();
    } else if (e.key === 'Escape') {
      closeSuggest();
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (sugActive >= 0 && !sug.hidden) chooseSuggest(sugActive);
      else {
        closeSuggest();
        $('#browse').scrollIntoView({ behavior: 'smooth' });
      }
    }
  });
  // mousedown, not click: it fires before the input's blur closes the list.
  sug.addEventListener('mousedown', (e) => {
    const el = e.target.closest('[data-i]');
    if (!el) return;
    e.preventDefault();
    chooseSuggest(Number(el.dataset.i));
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === '/' && !/input|textarea|select/i.test(document.activeElement.tagName) && !drawer.open) {
      e.preventDefault();
      const target = $('#browse').getBoundingClientRect().top < innerHeight ? q2 : q;
      target.focus();
      target.select();
    }
  });

  document.addEventListener('click', (e) => {
    const t = e.target.closest('button, a, .card');
    if (!t) return;
    const d = t.dataset;
    if (d.star) return e.stopPropagation(), toggleStar(d.star), updateDrawerStar(d.star);
    if (d.share) return quickShare(d.share);
    if (d.open) return openDrawer(d.open);
    if (d.ask !== undefined) return ask(d.ask);
    if (d.copy) return copy(d.copy);
    if (d.native) return navigator.share({ title: d.title, url: d.native }).catch(() => {});
    if (d.close !== undefined) return drawer.close();
    if (d.section) {
      state.section = d.section;
      return render();
    }
    if (d.tag) {
      state.tags.has(d.tag) ? state.tags.delete(d.tag) : state.tags.add(d.tag);
      return render();
    }
    if (d.tagGo) {
      drawer.close();
      state.tags = new Set([d.tagGo]);
      state.section = 'all';
      render();
      return $('#browse').scrollIntoView({ behavior: 'smooth' });
    }
    if (d.clear) {
      if (d.clear === 'q' || d.clear === 'all') { state.q = ''; q.value = q2.value = ''; }
      if (d.clear === 'section' || d.clear === 'all') state.section = 'all';
      if (d.clear === 'level' || d.clear === 'all') state.level = '';
      if (d.clear === 'starred' || d.clear === 'all') state.starred = false;
      if (d.clear === 'all') state.tags = new Set();
      return render();
    }
    if (t.classList.contains('card') && !e.target.closest('a')) return openDrawer(t.dataset.id);
  });
  function updateDrawerStar(id) {
    const lab = $('#drawerBody [data-star-label]');
    if (lab && currentOpen === id) lab.textContent = stars.has(id) ? 'Starred' : 'Star';
  }

  $('#starFilter').addEventListener('click', () => {
    state.starred = !state.starred;
    state.list = [];
    render();
  });
  $('#starsBtn').addEventListener('click', () => {
    state.starred = true;
    state.list = [];
    render();
    $('#browse').scrollIntoView({ behavior: 'smooth' });
  });
  $('#sort').addEventListener('change', (e) => {
    state.sort = e.target.value;
    render();
  });
  $('#secSel').addEventListener('change', (e) => {
    state.section = e.target.value;
    render();
  });
  $('#lvlSel').addEventListener('change', (e) => {
    state.level = e.target.value;
    render();
  });
  // Topics menu: close on outside click or Escape.
  const pop = $('#topicPop');
  document.addEventListener('click', (e) => { if (pop.open && !e.composedPath().includes(pop)) pop.open = false; });
  pop.addEventListener('keydown', (e) => { if (e.key === 'Escape') { pop.open = false; pop.querySelector('summary').focus(); } });
  // "Browse everything": the whole list, no filters, then scroll to it.
  $('#stats').addEventListener('click', (e) => {
    if (!e.target.closest('[data-browse-all]')) return;
    e.preventDefault();
    Object.assign(state, { q: '', section: 'all', level: '', tags: new Set(), starred: false, list: [], sort: 'az' });
    q.value = q2.value = '';
    render();
    $('#browse').scrollIntoView({ behavior: 'smooth' });
  });
  $('#freshAll').addEventListener('click', () => {
    Object.assign(state, { section: 'all', sort: 'new' });
    render();
    $('#browse').scrollIntoView({ behavior: 'smooth' });
  });
  $('#emptyAsk').addEventListener('click', () => ask());
  $('#sharedBar').addEventListener('click', (e) => {
    const id = e.target.closest('button')?.id;
    if (id === 'shareStars') {
      const url = `${SITE}?list=${[...stars].join(',')}`;
      if (navigator.share && matchMedia('(pointer: coarse)').matches)
        navigator.share({ title: 'My RISC-V learning list', url }).catch(() => {});
      else copy(url);
    } else if (id === 'saveList') {
      state.list.forEach((x) => stars.add(x));
      saveStars();
      toast(`Saved ${state.list.length} resources to your stars`);
      state.list = [];
      state.starred = true;
      render();
    } else if (id === 'exitList') {
      state.list = [];
      render();
    }
  });
  // Same three themes and order as the ISA Explorer.
  const THEMES = ['dark', 'dusk', 'light'];
  const THEME_LABEL = { dark: 'Dark', dusk: 'Dusk', light: 'Light' };
  const themeBtn = $('#themeBtn');
  const labelTheme = (t) => {
    themeBtn.title = `Theme: ${THEME_LABEL[t]}`;
    themeBtn.setAttribute('aria-label', `Theme: ${THEME_LABEL[t]}. Switch theme`);
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', getComputedStyle(document.documentElement).getPropertyValue('--bg').trim());
  };
  labelTheme(document.documentElement.getAttribute('data-theme'));
  themeBtn.addEventListener('click', () => {
    const cur = document.documentElement.getAttribute('data-theme');
    const next = THEMES[(THEMES.indexOf(cur) + 1) % THEMES.length];
    document.documentElement.setAttribute('data-theme', next);
    labelTheme(next);
    try {
      localStorage.setItem('riscv-learn-theme', next);
    } catch (e) {}
  });
  window.addEventListener('storage', (e) => {
    if (e.key === STAR_KEY) {
      try {
        stars = new Set(JSON.parse(e.newValue) || []);
      } catch (err) {}
      saveStars();
      render();
    }
  });

  // ---- Boot ------------------------------------------------------------------
  saveStars();
  renderStatic();
  render();
  const openId = params.get('r');
  if (openId && byId.has(openId)) openDrawer(openId, false);
  if (state.list.length || state.starred) $('#browse').scrollIntoView();
})();
