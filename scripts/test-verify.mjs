// verify_calldata: swapExactIn calldata that came from outside this server, checked against the
// request before anyone signs it.
//
// Red first: on eebf308 there is no verify_calldata tool and no dist/verify.js, so every check
// below is red there (the module is absent and the tool is not listed).
//
// Oracle: scripts/fixtures/verify-vectors.json, bytes built and judged by the Hermes plugin's
// bp.verify_swap (its own Python ABI codec, fixed `now`), pinned by sha256. Verdicts are compared
// by accept/refuse and by the fields named, never by message text. One case is MCP-local and
// labelled as such in the fixture (the zero-address recipient). Every check is paired with a
// VC-n mutant in scripts/mutants.mjs that must turn it red.
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { BASE_BUILDER_SUFFIX } from '@blazephoenix/sdk';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const server = join(here, '..', 'dist', 'server.js');
const FIXTURE = join(here, 'fixtures', 'verify-vectors.json');
const FIXTURE_SHA256 = '6f09783c14c82dc5596428a44f9571fd2feabfb9905075bcb6c316efac9c06dd';
const mod = await import(pathToFileURL(join(here, '..', 'dist', 'verify.js')).href).catch(() => undefined);

let passed = 0;
let failed = 0;
const check = (name, cond, detail = '') => {
  if (cond) { passed++; console.log(`  ✓ ${name}`); }
  else { failed++; console.log(`  ✗ ${name} ${String(detail).slice(0, 300)}`); }
};

const raw = readFileSync(FIXTURE);
const fx = JSON.parse(raw.toString('utf8'));
check('verify fixture sha256', createHash('sha256').update(raw).digest('hex') === FIXTURE_SHA256);
check('verify: the Base Builder Code suffix is the same bytes in the SDK and in Hermes',
  BASE_BUILDER_SUFFIX.toLowerCase() === fx.baseBuilderSuffix.toLowerCase(), `${BASE_BUILDER_SUFFIX} vs ${fx.baseBuilderSuffix}`);

/** The field a refusal names: the first word of a mismatch, the deadline split into its two
 *  rules, and the two ways the bytes themselves are refused. Applied to Hermes text and to ours. */
const field = (m) => (m.startsWith('deadline') ? (m.includes('!=') ? 'deadline exact' : 'deadline window')
  : m.startsWith('not swapExactIn') ? 'selector' : m.startsWith('calldata does not decode') ? 'decode' : m.split(' ')[0]);
const verdictOf = (fn) => {
  try {
    fn();
    return { ok: true, fields: [] };
  } catch (e) {
    const fields = e?.mismatches?.length ? e.mismatches.map(field) : [field(String(e?.message))];
    return { ok: false, code: e?.code, fields };
  }
};

for (const c of fx.cases) {
  const name = `verify vector: ${c.name}`;
  if (!mod) { check(name, false, 'dist/verify.js is absent'); continue; }
  const w = c.want;
  const got = verdictOf(() => mod.verifyCalldata(c.chainId, fx.routers[String(c.chainId)], c.tx, {
    tokenIn: w.tokenIn, tokenOut: w.tokenOut, amountIn: BigInt(w.amountIn), recipient: w.recipient,
    minOut: BigInt(w.minOut), deadline: w.deadline === undefined ? undefined : BigInt(w.deadline),
  }, BigInt(fx.now)));
  const h = c.hermes;
  const want = c.mcpLocal ? { ok: false, code: 'calldata_mismatch', fields: ['recipient'] }
    : h.ok ? { ok: true, fields: [] }
    : { ok: false, code: h.code, fields: h.mismatches.length ? h.mismatches.map(field) : [field(h.error)] };
  check(name, got.ok === want.ok && got.code === want.code && got.fields.join('|') === want.fields.join('|'),
    `got ${JSON.stringify(got)} want ${JSON.stringify(want)}`);
}

// MCP-local: a refusal before the fields are read (selector, decode, canonical encoding) still names
// the mismatches already found, in the message too (the tool answers with the message). Red at
// 824ac44: only the selector or the decode error was named. The fixture's vectors keep their shape
// (no early refusal there has a wrong to or value). VC-34 turns these red.
for (const [name, rule] of [['another selector', 'selector'], ['truncated by one byte', 'decode'], ['one trailing byte', 'decode']]) {
  const c = fx.cases.find((x) => x.name === name);
  const w = c?.want;
  let msg = '';
  const got = !mod || !c ? { fields: [] } : verdictOf(() => {
    try {
      mod.verifyCalldata(c.chainId, fx.routers[String(c.chainId)], { ...c.tx, to: '0x00000000000000000000000000000000000000aa', value: '1' }, {
        tokenIn: w.tokenIn, tokenOut: w.tokenOut, amountIn: BigInt(w.amountIn), recipient: w.recipient, minOut: BigInt(w.minOut),
      }, BigInt(fx.now));
    } catch (e) { msg = String(e?.message); throw e; }
  });
  check(`verify early refusal: ${name} also names to and value`,
    got.code === 'calldata_mismatch' && got.fields.join('|') === `${rule}|to|value` && /\bto 0x0+aa is not the Router/.test(msg) && msg.includes('value must be 0'),
    `${JSON.stringify(got)} ${msg}`);
}

// Over stdio: the tool is there, reads its Router from the SDK registry for the chain and version
// (never from the transaction), reads the clock, and needs no RPC (the node below does not exist).
// The registry would fetch its remote document once (SDK Registry.ready, mode 'auto'): the server
// runs with fetch off, so it answers from the embedded snapshot and the checks do not depend on
// what the remote document says on the day (version 2 gains addresses when it ships).
const NETWORK_OFF = "data:text/javascript,globalThis.fetch=async()=>{throw new Error('network is off in this test')}";
const mcp = new Client({ name: 'bp-mcp-verify', version: '0.0.0' });
// Node 18.0-18.17 has no --import: load the preload, then the server (it starts on import), from -e.
await mcp.connect(new StdioClientTransport({ command: process.execPath,
  args: ['--input-type=module', '-e', `await import(${JSON.stringify(NETWORK_OFF)}); await import(${JSON.stringify(pathToFileURL(server).href)});`], env: { PATH: process.env.PATH ?? '', BLAZEPHOENIX_RPC_BASE: 'http://127.0.0.1:9' } }));
const call = async (args) => {
  let r;
  try { r = await mcp.callTool({ name: 'verify_calldata', arguments: args }); } catch (e) { return { isError: true, text: String(e?.message ?? e) }; }
  const text = r.content[0].text;
  let body;
  try { body = JSON.parse(text); } catch { body = undefined; }
  return { isError: r.isError === true, text, body };
};
try {
  const tools = (await mcp.listTools()).tools;
  const tool = tools.find((t) => t.name === 'verify_calldata');
  check('verify stdio: the tool is listed, read-only', tool?.annotations?.readOnlyHint === true && tool?.annotations?.destructiveHint === false,
    tools.map((t) => t.name).join(','));

  // the plain Base vector with its deadline word (the 5th head word) moved to the real clock
  const base = fx.cases.find((c) => c.name === 'plain swapExactIn on Base');
  const at = (dl) => base.tx.data.slice(0, 10 + 64 * 4) + dl.toString(16).padStart(64, '0') + base.tx.data.slice(10 + 64 * 5);
  const now = Math.floor(Date.now() / 1000);
  const args = (over = {}) => ({ chain: 'base', to: fx.routers['8453'], data: at(now + 120), tokenIn: base.want.tokenIn, tokenOut: base.want.tokenOut,
    amountIn: base.want.amountIn, recipient: base.want.recipient, minOut: base.want.minOut, ...over });

  const good = await call(args());
  check('verify stdio: fresh calldata to the Base Router is accepted', !good.isError && good.body?.ok === true && good.body?.result?.function === 'swapExactIn', good.text);
  const other = '0x00000000000000000000000000000000000000aa';
  const lied = await call(args({ to: other }));
  check('verify stdio: the Router comes from the registry, not from the transaction', lied.isError && lied.body?.code === 'calldata_mismatch' && /\bto 0x0+aa is not the Router/i.test(lied.text), lied.text);
  const both = await call(args({ to: other, data: '0xdeadbeef' }));
  check('verify stdio: a refusal by selector also names the fields already found wrong',
    both.isError && both.body?.code === 'calldata_mismatch' && both.text.includes('not swapExactIn calldata') && /\bto 0x0+aa is not the Router/i.test(both.text), both.text);
  const v2 = await call(args({ version: '2' }));
  check('verify stdio: the version selects the deployment (2 is not live)', v2.isError && v2.body?.code === 'not_deployed', v2.text);
  const expired = await call(args({ data: at(now - 10) }));
  check('verify stdio: an expired deadline is refused against the clock', expired.isError && /deadline \d+ is not within/.test(expired.text), expired.text);
  const amt = await call(args({ amountIn: '1e18' }));
  check('verify stdio: the schema names a malformed amount', amt.isError && amt.text.includes('expected an integer string in base units'), amt.text);
  const odd = await call(args({ data: '0x123' }));
  check('verify stdio: the schema names malformed data', odd.isError && odd.text.includes('expected 0x-prefixed hex bytes'), odd.text);
  const neg = await call(args({ value: '-1' }));
  check('verify stdio: the schema names a malformed value', neg.isError && neg.text.includes('expected a decimal or 0x hex integer'), neg.text);
} finally {
  await mcp.close();
}

console.log(`\nverify: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
