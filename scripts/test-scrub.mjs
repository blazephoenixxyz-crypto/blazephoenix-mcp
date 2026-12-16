// Redaction by the configured secret (src/redact.ts) against the vectors shared with the Hermes
// plugin: scripts/fixtures/scrub-vectors.json holds the same bytes as the plugin's
// tests/fixtures/scrub-vectors.json. The oracle is the fixture, not the code under test.
// Every check is paired with a mutant in scripts/mutants.mjs (SCR-*) that must turn it red.
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join } from 'node:path';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';

const here = dirname(fileURLToPath(import.meta.url));
const { redact, seal, sealer, rpcSecrets, SHORT, MARK } = await import(pathToFileURL(join(here, '..', 'dist', 'redact.js')).href);
const { stringify } = await import(pathToFileURL(join(here, '..', 'dist', 'text.js')).href);
const RAW = readFileSync(join(here, 'fixtures', 'scrub-vectors.json'));
const V = JSON.parse(RAW.toString('utf8'));
// The same sha256 is pinned in the Hermes plugin (tests/test_offline.py): a case added on one side only turns both red.
const FIXTURE_SHA256 = '736aea8c016dd516b733442597f876614125e9dbdd0e8f79594f9c92b28ea74e';

let passed = 0;
let failed = 0;
const check = (name, cond, detail = '') => {
  if (cond) { passed++; console.log(`  ✓ ${name}`); }
  else { failed++; console.log(`  ✗ ${name} ${String(detail).slice(0, 300)}`); }
};

console.log('scrub vectors (shared with the Hermes plugin)');
check('scrub: the fixture bytes are the Hermes plugin\'s (sha256)', createHash('sha256').update(RAW).digest('hex') === FIXTURE_SHA256);
check('scrub: the fixture holds 92 cases, 77 redact and 15 seal',
  V.cases.length === 92 && V.cases.filter((c) => c.layer === 'redact').length === 77 && V.cases.filter((c) => c.layer === 'seal').length === 15,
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

// The Authorization header viem itself sends (captured on a loopback node), echoed back by the node:
// redact must take it out whatever bytes the user info holds. Red on 70f65f7 for every latin-1 row (the
// client sends the user info byte-wise, the redactor looked for its UTF-8 base64 only). Mutants: SCR-17
// (redact returns the text) turns every row red; SCR-48 (no latin-1 form) the split latin-1 rows, which
// only the derived form takes out whole. Above U+00FF the client sends no request (the shared vector
// 'basic auth password above U+00FF' holds the UTF-8 form).
console.log('the header the client sends (MCP-local, viem on a loopback node)');
{
  const http = await import('node:http');
  const viem = await import('viem');
  const seen = [];
  const node = http.createServer((q, r) => { q.resume(); q.on('end', () => { seen.push(q.headers.authorization ?? null); r.writeHead(401); r.end('{}'); }); });
  await new Promise((r) => node.listen(0, '127.0.0.1', r));
  for (const [name, info] of [
    ['latin-1 password', 'user9:t\u00f8ken12345'],
    ['latin-1 password percent-encoded as UTF-8', 'user9:p%C3%A9ssW0rd'],
    ['latin-1 user', 'us\u00e9r12345:pa55w0rdXYZ'],
    ['ASCII', 'user9:pa55w0rdXYZ'],
  ]) {
    seen.length = 0;
    const url = `http://${info}@127.0.0.1:${node.address().port}/rpc`;
    try { await viem.createPublicClient({ transport: viem.http(url, { retryCount: 0 }) }).getChainId(); } catch { /* the 401 */ }
    const sent = seen[0] ?? '';
    const got = redact(`node answered 401: got Authorization: ${sent} end`, [url]);
    check(`header on the wire: ${name} is taken out`, /^Basic \S{8,}$/.test(sent) && got === 'node answered 401: got Authorization: Basic [redacted] end', `${sent} -> ${got}`);
    const bare = sent.slice(6);
    check(`header on the wire: ${name}, its base64 alone and split, is taken out`, redact(`auth ${bare.slice(0, 10)}\u200b${bare.slice(10)} end`, [url]) === 'auth [redacted] end', bare);
  }
  node.close();
}

// Authorization values and Basic tokens, shared with the SDK and the Hermes plugin: scripts/fixtures/auth-vectors.json
// holds the same bytes as the SDK's test/fixtures/auth-vectors.json and the plugin's tests/fixtures/auth-vectors.json
// (same sha256 pinned in each). Red on f3416e9 except the four controls and a cut piece glued before Basic: one quoted auth-param, spaces around '=',
// a list then a bare token, JSON-escaped quotes, punctuation after a Basic token, a cut piece that took the header
// name or split a token. The header pass runs twice: a cut piece glued before Basic, or a Basic token ending where
// the next begins, leaves its boundary only in the joined text. Mutants: SCR-59..SCR-66, SCR-68..SCR-71.
console.log('auth vectors (shared with the SDK and the Hermes plugin)');
{
  const raw = readFileSync(join(here, 'fixtures', 'auth-vectors.json'));
  const A = JSON.parse(raw.toString('utf8'));
  check('auth: the fixture bytes are the SDK\'s and the Hermes plugin\'s (sha256)',
    createHash('sha256').update(raw).digest('hex') === '9a24632f55d0d37b985fea76b2d949d6264f02369cc6a4dc74a8ff1c51713f0f');
  check('auth: the fixture holds 24 cases and the mark', A.cases.length === 24 && A.mark === MARK, `${A.cases.length}`);
  for (const c of A.cases) {
    const got = redact(c.text, c.secrets);
    check(`auth: ${c.name}`, got === c.expect, `${JSON.stringify(c.text)} -> ${JSON.stringify(got)}, expected ${JSON.stringify(c.expect)}`);
  }
}

// A 150,000-character password: a spread of its bytes into String.fromCharCode threw RangeError. Red on
// f3416e9 (RangeError). Mutant: SCR-67 (utf8 back to the spread).
console.log('a long credential');
{
  const pw = 'p'.repeat(150_000);
  let got;
  try {
    got = redact(`node said ${pw} end`, [`https://user9:${pw}@rpc.example.org/`]);
  } catch (e) {
    got = `threw ${e.name}`;
  }
  check('long: a 150,000-character password is taken out', got === 'node said [redacted] end', String(got).slice(0, 80));
}

console.log(failed === 0 ? `\nscrub: ${passed} passed, 0 failed` : `\nscrub: ${passed} passed, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
