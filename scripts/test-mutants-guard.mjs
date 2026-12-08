// Guards of the mutant runner (scripts/mutants.mjs): an argument it does not know, or a run that
// picks no mutant, exits 2 before anything is built. Without them a catalogue name dropped in a
// merge reads as Number('xx') = NaN, nothing is picked, and the runner prints `0 mutants` and exits 0.
//
// Nothing here builds or mutates src/: the real runner is called only with an argument it must
// refuse, and every other case runs a copy of it (in a temp directory, cwd = this repository) that
// prints what it picked and exits right after the selection. A copy whose anchor moved fails the
// check instead of testing nothing.
//
// Every check names, in the comment above it, the mutant that turns it red (MGD-* in
// scripts/mutants.mjs).
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const RUNNER = join(root, 'scripts', 'mutants.mjs');
let passed = 0;
let failed = 0;
const check = (name, cond, detail = '') => {
  if (cond) { passed++; console.log(`  ✓ ${name}`); } else { failed++; console.log(`  ✗ ${name}${detail ? ` — ${String(detail).slice(0, 300)}` : ''}`); }
};

// insert `text` before `anchor`, which must occur exactly once
const insert = (src, anchor, text) => (src.split(anchor).length === 2 ? src.replace(anchor, () => `${text}${anchor}`) : null);
const PROBE = 'console.log(JSON.stringify({ all: ALL.length, picked: picked.map((m) => m.id), suites: [...new Set(picked.map((m) => m.suite))] })); process.exit(0);\n';
const SELECTED = 'const rows = [];';
const ARGS = 'const args = process.argv.slice(2);';
const dir = mkdtempSync(join(tmpdir(), 'mutants-guard-'));
const copy = (name, { empty = false } = {}) => {
  let src = insert(readFileSync(RUNNER, 'utf8'), SELECTED, PROBE);
  if (src && empty) src = insert(src, ARGS, 'ALL.length = 0;\n');
  if (!src) return null;
  const file = join(dir, name);
  writeFileSync(file, src);
  return file;
};
const run = (file, args) => {
  const r = spawnSync('node', [file, ...args], { cwd: root, encoding: 'utf8', timeout: 60_000 });
  let out = null;
  try { out = JSON.parse(r.stdout.trim().split('\n').pop()); } catch { /* not a probe line */ }
  return { rc: r.status, out, err: r.stderr ?? '', stdout: r.stdout ?? '' };
};

try {
  const probe = copy('probe.mjs');
  const empty = copy('empty.mjs', { empty: true });
  check('the probe copies of the runner found their anchors', probe && empty, 'the selection lines of scripts/mutants.mjs moved: update the anchors');
  if (!probe || !empty) throw new Error('no probe copy: the selection checks cannot run');

  // MGD-1 (the unknown-argument refusal dropped): `zz` reads as NaN, so only the empty-run refusal
  // still answers, with the wrong message
  const zz = run(RUNNER, ['zz']);
  check('a catalogue name that does not exist is refused before anything is built',
    zz.rc === 2 && zz.err.includes('unknown argument: zz') && !/mutants:/.test(zz.stdout), `rc ${zz.rc}: ${zz.err.trim()}`);

  // MGD-1
  const nums = ['0', '99999', '-1', '1.5', ''].map((a) => [a, run(probe, [a])]);
  check('a number that names no ATQ-periferia mutant is refused',
    nums.every(([a, r]) => r.rc === 2 && r.err.includes(`unknown argument: ${a}`)), nums.map(([a, r]) => `${JSON.stringify(a)}: rc ${r.rc}`).join(', '));

  // MGD-1: `7` alone would be picked, so the mix runs ATQ-periferia-7 unless the name is refused
  const mix = run(probe, ['7', 'zz']);
  check('a known number next to an unknown name is still refused', mix.rc === 2 && mix.err.includes('unknown argument: zz'), `rc ${mix.rc}: ${mix.stdout.trim().slice(0, 120)}`);

  // MGD-2 (the empty-run refusal dropped): the probe then prints `picked: []` and exits 0
  const none = run(empty, []);
  check('an empty catalogue is refused: no run of 0 mutants', none.rc === 2 && none.err.includes('no mutant picked'), `rc ${none.rc}: ${none.stdout.trim().slice(0, 120)}`);

  // MGD-3 (a run with no argument picks nothing)
  const all = run(probe, []);
  check('no argument picks every mutant of every catalogue',
    all.rc === 0 && all.out && all.out.all > 0 && all.out.picked.length === all.out.all, `rc ${all.rc}: ${all.err.trim() || JSON.stringify(all.out)?.slice(0, 120)}`);

  // MGD-4 (a named catalogue picks the other catalogues)
  const tp = run(probe, ['tp']);
  check('tp picks the third_party_signals catalogue and nothing else',
    tp.rc === 0 && tp.out && tp.out.picked.length > 0 && tp.out.suites.join() === 'third-party', `rc ${tp.rc}: ${JSON.stringify(tp.out?.suites)}`);

  // MGD-5 (numbers pick every mutant but the ones named)
  const two = run(probe, ['7', '12']);
  check('numbers pick exactly those ATQ-periferia mutants',
    two.rc === 0 && two.out && two.out.picked.join() === 'ATQ-periferia-7,ATQ-periferia-12', `rc ${two.rc}: ${JSON.stringify(two.out?.picked)?.slice(0, 120)}`);
} catch (e) {
  check('the selection checks ran', false, e.message);
} finally {
  rmSync(dir, { recursive: true, force: true });
}

console.log(`mutants-guard: ${passed} passed, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
