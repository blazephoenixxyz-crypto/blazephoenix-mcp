// Redaction by the configured secret (src/redact.ts) against the vectors shared with the Hermes
// plugin: scripts/fixtures/scrub-vectors.json holds the same bytes as the plugin's
// tests/fixtures/scrub-vectors.json. The oracle is the fixture, not the code under test.
// Every check is paired with a mutant in scripts/mutants.mjs (SCR-*) that must turn it red.
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';

const here = dirname(fileURLToPath(import.meta.url));
const { redact, seal, sealer, rpcSecrets, SHORT, MARK } = await import(join(here, '..', 'dist', 'redact.js'));
const { stringify } = await import(join(here, '..', 'dist', 'text.js'));
const RAW = readFileSync(join(here, 'fixtures', 'scrub-vectors.json'));
const V = JSON.parse(RAW.toString('utf8'));
// The same sha256 is pinned in the Hermes plugin (tests/test_offline.py): a case added on one side only turns both red.
const FIXTURE_SHA256 = '1127bf7ae5b274824cc695a2046ed255e86821edcf34e2a09494d02dbceb7182';

let passed = 0;
let failed = 0;
const check = (name, cond, detail = '') => {
  if (cond) { passed++; console.log(`  ✓ ${name}`); }
  else { failed++; console.log(`  ✗ ${name} ${String(detail).slice(0, 300)}`); }
};

console.log('scrub vectors (shared with the Hermes plugin)');
check('scrub: the fixture bytes are the Hermes plugin\'s (sha256)', createHash('sha256').update(RAW).digest('hex') === FIXTURE_SHA256);
check('scrub: the fixture holds 57 cases, 44 redact and 13 seal',
  V.cases.length === 57 && V.cases.filter((c) => c.layer === 'redact').length === 44 && V.cases.filter((c) => c.layer === 'seal').length === 13,
  `${V.cases.length}`);
check('scrub: the short length and the mark are the fixture\'s', SHORT === V.short && MARK === V.mark, `${SHORT} ${MARK}`);
for (const c of V.cases) {
  const got = c.layer === 'seal' ? seal(c.text, c.secrets) : redact(c.text, c.secrets);
  check(`scrub ${c.layer}: ${c.name}`, got === c.expect, `${JSON.stringify(c.text)} -> ${JSON.stringify(got)}, expected ${JSON.stringify(c.expect)}`);
}

// MCP-local vector for F1 (percent-decoded): no shared case needs F1 alone, because F3 and F4 also
// carry the decoded piece. A decoded '"' is rewritten by both JSON (\") and HTML (&quot;), so only F1
// writes it as the node does. The expectation is the Hermes plugin's bp._redact output for the same
// input (measured on blazephoenix-hermes-plugin a5092b2), not this code's.
console.log('percent-decoded form (MCP-local, oracle = Hermes bp._redact)');
const F1URL = ['https://rpc.example.org/v2/k3y%22s3cr3tAb'];
for (const [text, expect] of [['GET /v2/k3y"s3cr3tAb', 'GET [redacted]'], ['node rpc.example.org/v2/k3y"s3cr3tAb ok', 'node [redacted] ok']]) {
  const got = redact(text, F1URL);
  check(`scrub F1: a decoded quote in the path is redacted whole: ${text}`, got === expect, `${JSON.stringify(text)} -> ${JSON.stringify(got)}, expected ${JSON.stringify(expect)}`);
}

// MCP-local vector for a character skipped when text is compared, with a literal expectation:
// U+FFF9 is Cf but not default-ignorable. U+2065 (default-ignorable but neither Cf nor Cc, red at
// 824ac44) is in the shared fixture: 'key split by U+2065' and 'seal: url split by U+2065'.
console.log('characters skipped when text is compared (MCP-local)');
const KEY_URL = ['https://rpc.example.org/v2/k3yS3cr3tAbCdEf'];
for (const [name, layer, text, expect] of [
  ['key split by U+FFF9 (format, not default-ignorable)', 'redact', 'key k3yS3cr￹3tAbCdEf', 'key [redacted]'],
]) {
  const got = layer === 'seal' ? seal(text, KEY_URL) : redact(text, KEY_URL);
  check(`scrub gap ${layer}: ${name}`, got === expect, `${JSON.stringify(text)} -> ${JSON.stringify(got)}, expected ${JSON.stringify(expect)}`);
}

console.log('the seal on every answer');
const URL1 = 'https://rpc.example.org/v2/k3yS3cr3tAbCdEf';
const s = sealer([URL1]);
const out = stringify({ result: { note: 'node rpc.example.org/v2/k3yS3cr3tAbCdEf', deep: [{ x: 'https:\\/\\/rpc.example.org\\/v2\\/k3yS3cr3tAbCdEf' }], symbol: 'rpc.example.org/v2/k3yS3cr3tAbCdEf' } }, s);
check('stringify: the configured URL is sealed in every string, at any depth and under any key', !/k3ys3cr3t/i.test(out), out);
const plain = { ok: true, result: { chain: 'base', amountOut: 1500000000000000000n, path: '/v2/' } };
check('stringify: an answer without the URL comes back unchanged under the seal', stringify(plain, s) === stringify(plain), stringify(plain, s));
check('stringify: without secrets the seal changes nothing', stringify({ a: URL1 }, sealer([])) === stringify({ a: URL1 }), '');

console.log('the secrets the server knows');
const cfg = { 8453: 'https://a.example/k1', 1: ['https://b.example/k2', 'wss://c.example/k3'] };
const got = rpcSecrets(cfg).sort().join(' ');
check('rpcSecrets: every URL of a per-chain config, lists included', got === 'https://a.example/k1 https://b.example/k2 wss://c.example/k3', got);
check('rpcSecrets: one URL', rpcSecrets('https://a.example/k1').join() === 'https://a.example/k1', '');
check('rpcSecrets: no configuration, no secret', rpcSecrets(undefined).length === 0, '');

console.log(failed === 0 ? `\nscrub: ${passed} passed, 0 failed` : `\nscrub: ${passed} passed, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
