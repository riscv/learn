// node --test site/tests/*.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { parseReadme, linkPathSteps, links, slugify, tagsFor, SECTION_ORDER } from '../lib/parse.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const md = readFileSync(join(root, 'README.md'), 'utf8');
const data = parseReadme(md);
linkPathSteps(data.paths, data.resources);

test('every README section yields resources', () => {
  for (const s of SECTION_ORDER) assert.ok(data.resources.some((r) => r.section === s), `no rows for ${s}`);
});

test('row count matches the README tables', () => {
  // Every table row that starts with "| **" or "| [**" is one resource,
  // except the Start Here table, which is shown separately.
  const start = md.indexOf('<a id="start-here">');
  const startEnd = md.indexOf('<a id="find-resources">');
  const rows = md
    .split('\n')
    .filter((l, i, all) => /^\|\s*\[?\*\*/.test(l))
    .filter((l) => !md.slice(start, startEnd).includes(l));
  assert.equal(data.resources.length, rows.length);
});

test('ids are unique and URL-safe', () => {
  const ids = data.resources.map((r) => r.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const id of ids) assert.match(id, /^[a-z0-9-]+$/);
});

test('every resource has a link; boards keep their hardware columns', () => {
  for (const r of data.resources) assert.ok(r.links.length, r.name);
  const board = data.resources.find((r) => r.section === 'boards');
  assert.ok(board.hardware?.soc && board.hardware?.bits);
});

test('levels come from the Beginner and Intermediate tables', () => {
  const learn = data.resources.filter((r) => r.section === 'learn');
  assert.ok(learn.every((r) => r.level === 'Beginner' || r.level === 'Intermediate'));
  assert.ok(data.resources.filter((r) => r.section !== 'learn').every((r) => r.level === null));
});

test('learning paths parse and most steps link to resources', () => {
  assert.equal(data.paths.length, 3);
  const steps = data.paths.flatMap((p) => p.steps);
  const linked = steps.filter((s) => s.resources.length);
  assert.ok(linked.length >= steps.length - 2, `${linked.length}/${steps.length} steps linked`);
  const hw = data.paths.find((p) => p.title === 'Hardware');
  assert.ok(hw.steps[0].resources.includes('digital-design-and-computer-architecture-risc-v-edition'));
  // A shorter name inside a longer one must not match as well.
  assert.ok(!hw.steps[0].resources.includes('computer-architecture-a-quantitative-approach-6th-edition'));
});

test('helpers', () => {
  assert.deepEqual(links('[A](https://a.org) · [B](https://b.org/x)'), [
    { label: 'A', url: 'https://a.org' },
    { label: 'B', url: 'https://b.org/x' },
  ]);
  assert.equal(slugify('Digital Design & Computer Architecture (RISC-V Edition)'), 'digital-design-and-computer-architecture-risc-v-edition');
  assert.ok(tagsFor('Write RISC-V assembly in the browser').includes('Assembly'));
  assert.ok(!tagsFor('Packed SIMD for DSP').includes('Vector'));
});

test('build --check passes and the built page cannot be broken out of', () => {
  execFileSync(process.execPath, [join(root, 'site', 'build.mjs'), '--check'], { stdio: 'pipe' });
  execFileSync(process.execPath, [join(root, 'site', 'build.mjs')], { stdio: 'pipe' });
  const html = readFileSync(join(root, 'site', 'dist', 'index.html'), 'utf8');
  const json = html.split('<script id="learn-data" type="application/json">')[1].split('</script>')[0];
  assert.ok(!json.includes('</'), 'a closing tag inside the data block would end the script');
  const payload = JSON.parse(json);
  assert.equal(payload.resources.length, data.resources.length);
  assert.ok(!/\{\{[A-Z]+\}\}/.test(html), 'unfilled template placeholder');
});

test('short card texts fit in three lines (100 characters)', () => {
  // A long README description without a short text is allowed: the build notes
  // it, the card clamps it, and the main-branch workflow writes one with Bedrock.
  execFileSync(process.execPath, [join(root, 'site', 'build.mjs')], { stdio: 'pipe' });
  const built = JSON.parse(readFileSync(join(root, 'site', 'dist', 'resources.json'), 'utf8')).resources;
  const long = built.filter((r) => r.short && r.short.length > 100).map((r) => r.id);
  assert.deepEqual(long, []);
});
