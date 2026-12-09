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
const PROBE = 'console.log(JSON.stringify({ all: ALL.length, picked: picked.map((m) => m.id), suites: [...new Set(picked.map((m) => m.suite))], used, credited: credited.map((m) => m.id), measured: ALL.filter((m) => m.opt?.measure).map((m) => m.id) })); process.exit(0);\n';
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

  // MGD-13 (the mixed refusal dropped): `scr 7` picks the SCR catalogue only, yet the 7 turns the
  // clean-baseline and completeness checks off, which `scr` alone runs
  const mixed = [['scr', '7'], ['7', 'tp'], ['vc', '12', 'shard=1/2']].map((a) => [a.join(' '), run(probe, a)]);
  check('a catalogue name next to a number is refused before anything is built',
    mixed.every(([, r]) => r.rc === 2 && r.err.includes('mixed selection')), mixed.map(([a, r]) => `${a}: rc ${r.rc}`).join(', '));

  // MGD-14 (the refusal widened to any second argument): a name with a shard is a CI job
  const scrShard = run(probe, ['scr', 'shard=1/2']);
  check('a catalogue name with a shard is still accepted',
    scrShard.rc === 0 && scrShard.out && scrShard.out.picked.length > 0 && scrShard.out.used.join() === 'scrub', `rc ${scrShard.rc}: ${scrShard.err.trim() || JSON.stringify(scrShard.out?.used)}`);

  // MGD-2: a shard past the end of the catalogue picks nothing
  const past = run(probe, [`shard=${all.out.all + 1}/${all.out.all + 1}`]);
  check('a shard that picks no mutant is refused', past.rc === 2 && past.err.includes('no mutant picked'), `rc ${past.rc}: ${past.err.trim()}`);

  // MGD-7 (every shard keeps the same slice): shards repeat some mutants and never run others
  const ids = all.out.picked;
  const split = [1, 2, 3, 4, 5].map((n) => [n, Array.from({ length: n }, (_, k) => run(probe, [`shard=${k + 1}/${n}`]))]);
  const bad = split.filter(([, rs]) => {
    const got = rs.flatMap((r) => (r.rc === 0 && r.out ? r.out.picked : []));
    return rs.some((r) => r.rc !== 0) || got.length !== ids.length || new Set(got).size !== ids.length || !ids.every((i) => got.includes(i));
  });
  check('the shards of N partition the selection: every mutant in exactly one shard', ids.length > 0 && bad.length === 0, `N = ${bad.map(([n]) => n).join(', ')}`);

  // MGD-8 (the refusal dropped), MGD-9 (K > N accepted), MGD-10 (a second shard ignored)
  const specs = [['shard=0/4'], ['shard=5/4'], ['shard=1/0'], ['shard=a/4'], ['shard=1/4x'], ['shard='], ['shard=1/2', 'shard=2/2']];
  const refused = specs.map((a) => [a.join(' '), run(probe, a)]);
  check('a malformed or repeated shard is refused before anything is built',
    refused.every(([, r]) => r.rc === 2 && r.err.includes('bad shard')), refused.map(([a, r]) => `${a}: rc ${r.rc}`).join(', '));

  // MGD-11 (a measured mutant's checks credited): it may live and pass, so its shard could not
  // fail for it, and a check only it pairs would pass in a shard and fail in the full run
  const four = Array.from({ length: 4 }, (_, k) => run(probe, [`shard=${k + 1}/4`]));
  const measured = all.out.measured;
  const wrong = four.filter((r) => !r.out || r.out.credited.join() !== ids.filter((i) => !r.out.picked.includes(i) && !measured.includes(i)).join());
  check('a shard credits the checks of the other shards\' mutants, never of a measured one',
    measured.length > 0 && four.every((r) => r.rc === 0) && wrong.length === 0, `measured ${measured.length}; wrong shards ${wrong.length}`);

  // MGD-12 (completeness on the shard's own suites): a shard of one properties mutant would never
  // run the clean third_party_signals suite, and no check of it would ever count as an orphan
  const one = run(probe, [`shard=1/${all.out.all}`]);
  check('a shard measures completeness on every suite of the selection',
    one.rc === 0 && one.out && one.out.picked.length === 1 && one.out.used.join() === all.out.suites.join(), `rc ${one.rc}: ${JSON.stringify(one.out?.used)}`);
} catch (e) {
  check('the selection checks ran', false, e.message);
} finally {
  rmSync(dir, { recursive: true, force: true });
}

console.log(`mutants-guard: ${passed} passed, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
