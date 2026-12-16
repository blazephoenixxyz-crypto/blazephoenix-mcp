// The BZPX launch notice (src/notice.ts): where it is said, that it is the one text, and that it
// stops by itself at 19 Dec 2026 00:00 UTC.
//
// Red first: on 70f65f7 there is no dist/notice.js, the server sends no instructions and no answer
// has a `notice` key, so every check below that expects the notice is red there.
//
// The text is typed here a second time: a change of a word in src/notice.ts turns this file red
// instead of changing what the server says in silence. The stdio servers run with
// scripts/fixtures/notice-clock.cjs preloaded (network off; the clock read from a file the test
// rewrites), so both sides of the expiry are measured on any day, before and after it. One server
// runs on the real clock with no clock file. Every check is paired with an LN-n mutant in
// scripts/mutants.mjs. After 19 Dec 2026 this file goes with src/notice.ts.
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { isDeepStrictEqual } from 'node:util';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const server = join(here, '..', 'dist', 'server.js');
const PRELOAD = join(here, 'fixtures', 'notice-clock.cjs');

const TEXT = 'BZPX, the BlazePhoenix token, launches on the BaseStonk launchpad on Base on 18 December 2026. '
  + 'The contract address will be published at launch on https://x.com/BLAZEPHOENYX and https://blazephoenix.xyz; '
  + 'any BZPX address seen before that is not ours.';
const SHORT = 'BZPX launches on the BaseStonk launchpad on Base on 18 December 2026; any BZPX address seen before that is not ours.';
/** The first instant with no notice. */
const T0 = Date.parse('2026-12-19T00:00:00Z');

let passed = 0;
let failed = 0;
const check = (name, cond, detail = '') => {
  if (cond) { passed++; console.log(`  ✓ ${name}`); }
  else { failed++; console.log(`  ✗ ${name} ${String(detail).slice(0, 400)}`); }
};
const keys = (o) => Object.keys(o ?? {}).join(',');

// ---------------------------------------------------------------------------------------------
// The text and the clock, on the built module.
// ---------------------------------------------------------------------------------------------
const N = await import(join(here, '..', 'dist', 'notice.js')).catch(() => ({}));

check('notice text: LAUNCH_NOTICE word for word', N.LAUNCH_NOTICE === TEXT, N.LAUNCH_NOTICE);
check('notice text: LAUNCH_NOTICE_SHORT word for word', N.LAUNCH_NOTICE_SHORT === SHORT, N.LAUNCH_NOTICE_SHORT);
check('notice text: printable ASCII only', [N.LAUNCH_NOTICE, N.LAUNCH_NOTICE_SHORT].every((t) => typeof t === 'string' && /^[\x20-\x7e]+$/.test(t)));
{
  const both = `${N.LAUNCH_NOTICE} ${N.LAUNCH_NOTICE_SHORT}`;
  const urls = both.match(/https?:\/\/[^\s;]+/g) ?? [];
  const numbers = both.match(/\d+/g) ?? [];
  check('notice text: the only URLs are the two channels and the only numbers are the date',
    urls.join(' ') === 'https://x.com/BLAZEPHOENYX https://blazephoenix.xyz' && numbers.join(' ') === '18 2026 18 2026', `${urls} | ${numbers}`);
  const NOT_SAID = /\b(buy|invest\w*|pric\w*|market ?cap|open[- ]source|non-US|profit\w*|gain\w*|return\w*|earn\w*|guarant\w*|partner\w*|agreement|UTC|a\.?m\.?|p\.?m\.?|\$|USD\w*|ETH|WETH)\b|\//i;
  const said = both.replace(/https:\/\/x\.com\/BLAZEPHOENYX|https:\/\/blazephoenix\.xyz/g, '').match(NOT_SAID);
  check('notice text: no price, pair, hour, promise or licence word', typeof N.LAUNCH_NOTICE === 'string' && !said, String(said?.[0]));
}

check('notice clock: the expiry is 19 Dec 2026 00:00 UTC', N.LAUNCH_NOTICE_EXPIRES_AT === T0, N.LAUNCH_NOTICE_EXPIRES_AT);
check('notice clock: present one millisecond before the expiry',
  N.launchNoticeActive?.(T0 - 1) === true && isDeepStrictEqual(N.noticeField?.(T0 - 1), { notice: TEXT })
  && N.launchNoticeActive?.(0) === true);
check('notice clock: absent at the expiry instant and after',
  [T0, T0 + 1, T0 + 86_400_000, Date.UTC(2030, 0, 1)].every((t) => N.launchNoticeActive?.(t) === false));
check('notice clock: after the expiry the key is absent, not null or undefined',
  [T0, T0 + 1].every((t) => { const f = N.noticeField?.(t); return f !== undefined && Object.keys(f).length === 0; }), keys(N.noticeField?.(T0)));
{
  // no argument: the real Date.now() of this process, moved to each side for both producers
  const real = Date.now;
  let seen;
  try {
    Date.now = () => T0 - 1;
    const before = [N.launchNoticeActive?.(), keys(N.noticeField?.())];
    Date.now = () => T0;
    const after = [N.launchNoticeActive?.(), keys(N.noticeField?.())];
    seen = [before, after];
  } finally { Date.now = real; }
  check('notice clock: with no argument the answer follows Date.now()', isDeepStrictEqual(seen, [[true, 'notice'], [false, '']]), JSON.stringify(seen));
}

// ---------------------------------------------------------------------------------------------
// Over stdio.
// ---------------------------------------------------------------------------------------------
const dir = mkdtempSync(join(tmpdir(), 'bp-mcp-notice-'));
const clients = [];
/** A server with the preload; `clock` is the file its Date.now() reads (none: the real clock). */
const start = async (clock, env = {}) => {
  const mcp = new Client({ name: 'bp-mcp-notice', version: '0.0.0' });
  clients.push(mcp);
  await mcp.connect(new StdioClientTransport({ command: process.execPath, args: ['--require', PRELOAD, server],
    env: { PATH: process.env.PATH ?? '', ...(clock ? { NOTICE_TEST_CLOCK_FILE: clock } : {}), ...env } }));
  const call = async (name, args = {}) => {
    let r;
    try { r = await mcp.callTool({ name, arguments: args }); } catch (e) { return { isError: true, text: String(e?.message ?? e), body: undefined }; }
    const text = r.content?.[0]?.text ?? '';
    let body;
    try { body = JSON.parse(text); } catch { body = undefined; }
    return { isError: r.isError === true, text, body };
  };
  return { mcp, call, tools: (await mcp.listTools()).tools };
};
const clockB = join(dir, 'before');
const clockA = join(dir, 'after');
const clockS = join(dir, 'sealed');
const set = (file, t) => writeFileSync(file, String(t));

try {
  set(clockB, T0 - 1);
  set(clockA, T0);
  set(clockS, T0 - 1);
  const R = await start(undefined);
  const B = await start(clockB);
  const A = await start(clockA);
  // an RPC is configured here, so every answer of this server goes through the seal of its URL
  const S = await start(clockS, { BLAZEPHOENIX_RPC_BASE: 'http://127.0.0.1:9/v2/SECRETKEY' });
  const find = (s) => s.tools.find((t) => t.name === 'find_token')?.description ?? '';

  {
    const early = Date.now() < T0;
    const ins = R.mcp.getInstructions();
    check('notice stdio: on the real clock the server says what the date says',
      ins === (early ? TEXT : undefined) && find(R).endsWith(SHORT) === early, `${early} ${ins}`);
  }

  check('notice initialize: the instructions are the notice before the expiry', B.mcp.getInstructions() === TEXT, B.mcp.getInstructions());
  check('notice initialize: no instructions from the expiry on, and the same server name and version',
    A.mcp.getInstructions() === undefined && isDeepStrictEqual(A.mcp.getServerVersion(), B.mcp.getServerVersion()), A.mcp.getInstructions());

  const WAS = 'those with no complete measure (absent is not zero).';
  check('notice tools/list: find_token ends with the short notice before the expiry', find(B) === `${find(A)} ${SHORT}` && find(B).endsWith(` ${SHORT}`), find(B).slice(-200));
  check('notice tools/list: find_token reads as it did from the expiry on', find(A).endsWith(WAS) && !find(A).includes('BaseStonk'), find(A).slice(-200));
  {
    const rest = (s) => s.tools.map((t) => (t.name === 'find_token' ? { ...t, description: '' } : t));
    const said = B.tools.filter((t) => t.name !== 'find_token' && JSON.stringify(t).includes('BaseStonk')).map((t) => t.name);
    check('notice tools/list: every other name, description and schema is the same on both sides',
      B.tools.length === 11 && isDeepStrictEqual(rest(B), rest(A)) && said.length === 0, said.join(','));
  }

  const depB = await B.call('get_deployments');
  const depA = await A.call('get_deployments');
  check('notice get_deployments: the notice sits beside the result before the expiry',
    !depB.isError && keys(depB.body) === 'ok,result,notice' && depB.body.ok === true && depB.body.notice === TEXT && depB.text.includes(TEXT), depB.text.slice(-300));
  check('notice get_deployments: { ok, result } alone from the expiry on',
    !depA.isError && keys(depA.body) === 'ok,result' && depA.body.ok === true && !depA.text.includes('BaseStonk'), depA.text.slice(-300));
  {
    // the registry stamps the instant it was read (registry.fetchedAt): that is the test clock of
    // each server, one millisecond apart, and the only other difference between the two answers
    const stamp = (t) => `"fetchedAt": ${t}`;
    const bare = depB.text.replace(`,\n  "notice": ${JSON.stringify(TEXT)}`, '').replace(stamp(T0 - 1), stamp(T0));
    check('notice get_deployments: the result is the same on both sides and the notice is never inside it',
      depB.body?.result?.rows?.length > 0 && isDeepStrictEqual(depB.body.result.rows, depA.body?.result?.rows)
      && !JSON.stringify(depB.body.result).includes('BaseStonk') && depA.text.includes(stamp(T0)) && bare === depA.text, keys(depB.body?.result));
  }
  {
    // the two live servers swap sides and come back
    set(clockB, T0);
    set(clockA, T0 - 1);
    const b = await B.call('get_deployments');
    const a = await A.call('get_deployments');
    set(clockB, T0 - 1);
    set(clockA, T0);
    const back = [await B.call('get_deployments'), await A.call('get_deployments')];
    check('notice get_deployments: the clock is read on each call',
      keys(b.body) === 'ok,result' && a.body?.notice === TEXT && back[0].text === depB.text && back[1].text === depA.text, `${keys(b.body)} | ${keys(a.body)}`);
  }

  const recipient = `0x${'11'.repeat(20)}`;
  const REFUSED = [
    ['get_quote', { tokenIn: 'BZPX', tokenOut: 'USDC', amount: '1', chain: 'base' }],
    ['get_token_info', { chain: 'base', token: 'BZPX' }],
    ['build_swap', { tokenIn: 'ETH', tokenOut: ' bzpx ', amount: '1', chain: 'base', recipient }],
    ['simulate_swap', { tokenIn: 'ETH', tokenOut: 'Bzpx', amount: '1', chain: 'base', recipient, from: recipient }],
    ['find_token', { chain: 'base', query: 'BZPX', sources: 'centralized' }],
    ['find_token', { chain: 'base', query: 'BZPX\u200b' }],
    ['get_quote', { tokenIn: '\u2060bzpx', tokenOut: 'USDC', amount: '1', chain: 'base' }],
  ];
  const refusals = async (s) => Promise.all(REFUSED.map(([name, args]) => s.call(name, args)));
  const refB = await refusals(B);
  const refA = await refusals(A);
  const withNotice = (r) => r.isError && keys(r.body) === 'ok,code,error,notice' && r.body.ok === false && r.body.code === 'bad_request'
    && r.body.notice === TEXT && r.text.includes(TEXT);
  check('notice BZPX refusal: the envelope carries the notice byte for byte before the expiry',
    refB.every(withNotice), refB.map((r) => r.text.slice(0, 120)).join(' | '));
  {
    const refS = await refusals(S);
    check('notice BZPX refusal: with an RPC configured the notice is still byte for byte', refS.every(withNotice), refS.map((r) => r.text.slice(-150)).join(' | '));
  }
  check('notice BZPX refusal: code and error are the same on both sides, and the error does not carry the notice',
    refB.every((r, i) => r.body?.code === refA[i].body?.code && r.body?.error === refA[i].body?.error
      && /BZPX: coming soon/.test(r.body?.error ?? '') && !/BaseStonk|x\.com/.test(r.body?.error ?? '')), refB.map((r) => r.body?.error).join(' | '));
  {
    set(clockA, T0 - 1);
    const moved = await refusals(A);
    set(clockA, T0);
    const back = await refusals(A);
    check('notice BZPX refusal: { ok, code, error } alone from the expiry on, read on each call',
      refA.every((r) => r.isError && keys(r.body) === 'ok,code,error' && !r.text.includes('BaseStonk'))
      && moved.every(withNotice) && back.every((r, i) => r.text === refA[i].text), refA.map((r) => keys(r.body)).join(' | '));
  }

  // Everything else answers as it did: the same bytes on both sides of the expiry.
  const OTHERS = [
    ['get_quote', { tokenIn: 'ETH', tokenOut: 'USDC', chain: 'base' }],                                   // bad_request, the code of the refusal
    ['get_quote', { tokenIn: 'ETH', tokenOut: 'USDC', amount: '1', amountIn: '1', chain: 'base' }],
    ['check_solvency', {}],
    ['find_token', { chain: 'base', query: 'PEPE' }],
    ['get_token_info', { chain: 'base', token: 'USDC' }],
    ['verify_deployment', { chain: 'base' }],
  ];
  const QUOTES = [
    ['get_quote', { tokenIn: 'ETH', tokenOut: 'USDC', amount: '1', chain: 'base' }],
    ['get_quote', { tokenIn: 'ETH', tokenOut: 'USDC', amountIn: '1000000000000000000', chain: 'base', exact: true }],
    ['build_swap', { tokenIn: 'ETH', tokenOut: 'USDC', amount: '1', chain: 'base', recipient }],
    ['simulate_swap', { tokenIn: 'ETH', tokenOut: 'USDC', amount: '1', chain: 'base', recipient, from: recipient }],
  ];
  const all = async (s, list) => Promise.all(list.map(([name, args]) => s.call(name, args)));
  {
    const b = await all(B, OTHERS);
    const a = await all(A, OTHERS);
    const codes = b.map((r) => r.body?.code);
    check('notice other errors: no other error carries the notice',
      b.every((r, i) => r.isError && r.body?.ok === false && keys(r.body) === 'ok,code,error' && !r.text.includes('BaseStonk') && r.text === a[i].text)
      && codes[0] === 'bad_request' && codes[1] === 'bad_request' && codes[2] === 'coming_soon', b.map((r) => `${r.isError} ${r.text.slice(0, 90)}`).join(' | '));
  }
  {
    const b = await all(B, QUOTES);
    const a = await all(A, QUOTES);
    check('notice quote tools: get_quote, build_swap and simulate_swap answer the same bytes on both sides',
      b.every((r, i) => r.body !== undefined && !('notice' in r.body) && r.text === a[i].text && !r.text.includes('BaseStonk')), b.map((r) => r.text.slice(0, 90)).join(' | '));
  }
  {
    // an answer that is not an error, from a tool that needs no node: the Base vector of the
    // verify_calldata suite, its deadline word moved inside the window of both clocks
    const fx = JSON.parse(readFileSync(join(here, 'fixtures', 'verify-vectors.json'), 'utf8'));
    const base = fx.cases.find((c) => c.name === 'plain swapExactIn on Base');
    const deadline = BigInt(T0 / 1000 + 120);
    const data = base.tx.data.slice(0, 10 + 64 * 4) + deadline.toString(16).padStart(64, '0') + base.tx.data.slice(10 + 64 * 5);
    const args = { chain: 'base', to: fx.routers['8453'], data, tokenIn: base.want.tokenIn, tokenOut: base.want.tokenOut,
      amountIn: base.want.amountIn, recipient: base.want.recipient, minOut: base.want.minOut };
    const b = await B.call('verify_calldata', args);
    const a = await A.call('verify_calldata', args);
    check('notice other answers: a tool other than get_deployments answers { ok, result } alone before the expiry',
      !b.isError && b.body?.ok === true && keys(b.body) === 'ok,result' && !b.text.includes('BaseStonk') && keys(a.body) === 'ok,result', b.text.slice(0, 300));
  }
} finally {
  await Promise.all(clients.map((c) => c.close().catch(() => {})));
  rmSync(dir, { recursive: true, force: true });
}

console.log(`\nnotice: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
