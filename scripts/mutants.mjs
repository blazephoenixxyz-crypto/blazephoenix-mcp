#!/usr/bin/env node
// Mutation catalogue for scripts/test-properties.mjs, scripts/test-thirdparty.mjs and scripts/test-mutants-guard.mjs — every check
// there names the mutant that must turn it red. A check that stays green on its mutant proves nothing.
//
//   node scripts/mutants.mjs            run all (one at a time; never alongside `npm test`)
//   node scripts/mutants.mjs 7 12       run ATQ-periferia-7 and -12
//   node scripts/mutants.mjs tp         run the third_party_signals catalogue (TPM-*) only
//   node scripts/mutants.mjs mg         run the runner's own guards (MGD-*) only
//   node scripts/mutants.mjs shard=K/N  run shard K of N of the selection (CI runs N shards in a matrix)
// Any other argument, or a run that picks no mutant, exits 2 before anything is built
// (scripts/test-mutants-guard.mjs; CI runs every catalogue in its own job).
//
// The tests run against dist/, so every mutant is compiled (tsc) before the suite runs and
// dist/ is rebuilt from the restored source at the end.
// Verdict is by the NAME of the paired check, not by the exit code:
//   KILLED        every paired check printed ✗
//   SURVIVED      the suite reached its summary line and a paired check stayed green
//   INCONCLUSIVE  the build failed, or the suite crashed or timed out before the summary
//   STALE         `old` does not occur exactly once in the file (the source moved)
// The source file is restored after every run; the script fails if src/ is left dirty.
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';

const BUILD = ['npx', 'tsc'];
const T = 'src/text.ts';
const S = 'src/server.ts';
const CC = 'tokenText: every control character (Unicode Cc)';
const DIR = 'tokenText: every direction mark, embedding, override and isolate';
const ZW = 'tokenText: the zero-width space, joiners';
const TAG = 'tokenText: every tag character';
const BIDI = 'tokenText: every bidirectional control';
const DIN = 'tokenText: every default-ignorable code point';
const CFN = 'tokenText: every format character (Unicode Cf)';
const HAND = 'tokenText: the invisible characters of the hand table';
const SIM = 'simulate_swap: a revert text reaches the agent as one line';
const WS = 'tokenText: any run of whitespace becomes one space';
const CAP = 'tokenText: the cap is exact';
const URLS = 'scrubUrls: path, query, fragment and userinfo are gone';
const FAULTS = ['get_quote', 'build_swap', 'simulate_swap', 'get_token_info', 'check_solvency'].map((t) => `faults: ${t} answers an error envelope`);
const SVS = 'stringify: every variation selector';
const S2060 = 'stringify: the word joiner and invisible operators';
const SAD = 'stringify: the soft hyphen U+00AD';
const STAG = 'stringify: every tag character';
const SCS = 'stringify: every lone surrogate';
const SALL = 'stringify: every control (Cc) but line feed and tab';
const KEYS = 'stringify: under keys no list names';
const NEST = 'stringify: in nested objects and at the top level';
const ARR = 'stringify: inside arrays';
const TOK = 'stringify: symbol, name and reason are still cleaned';
const LEGIT = 'stringify: what the server sends legitimately comes back unchanged';
const HALF = 'tokenText: a cap that falls inside a surrogate pair';
const XPIN = 'exact quote: both Quoter reads are pinned to the block';
const XPATH = 'exact quote: a path that differs from the verdict';
const XAMT = 'exact quote: amounts that differ along the same path';
const XSTALE = 'exact quote: the verdict beside the exact output is read in the state';
const XBN = 'exact quote: a node that fails eth_blockNumber';
const XDEF = 'exact quote: without chain, the block is read';

/** [file, old, new, paired check name prefix(es), opt?] — the id is the position, 1-based. */
const M = [
  // text.ts — tokenText: one mutant per property of the class it removes, and the class as it
  // was before uid 4001 (explicit ranges, no U+061C)
  [T, '\\p{Cc}', '', CC],
  [T, '\\p{Cf}', '', CFN],
  [T, '\\p{Default_Ignorable_Code_Point}', '', [DIN, HAND]],
  [T, '\\p{Cf}\\p{Default_Ignorable_Code_Point}', '', [DIR, ZW, BIDI]],
  [T, `[\\p{Cc}\\p{Cf}\\p{Default_Ignorable_Code_Point}]/gu, ' ')`, `[\\u0000-\\u001f\\u007f-\\u009f\\u200b-\\u200f\\u2028-\\u202e\\u2066-\\u2069\\ufeff]/g, ' ')`, [BIDI, DIN, CFN, HAND, 'get_token_info: a symbol and a name chosen by the token']],
  [T, `Code_Point}]/gu, ' ')`, `Code_Point}]/u, ' ')`, CC],
  [T, '\\p{Default_Ignorable_Code_Point}', '\\p{Bidi_Control}', [DIN, HAND]],
  [T, '\\p{Cf}\\p{Default_Ignorable_Code_Point}', '\\p{Bidi_Control}', [ZW, DIN]],
  [T, `Code_Point}]/gu, ' ')`, `Code_Point}]/gu, '')`, 'get_token_info: a symbol and a name chosen by the token'],
  [T, '\\p{Cc}\\p{Cf}', '', [CC, CFN]],
  [T, `    .replace(/[\\u{E0000}-\\u{E007F}]/gu, '') //`, '    //', TAG],
  [T, `[\\u{E0000}-\\u{E007F}]/gu, '')`, `[\\u{E0000}-\\u{E007F}]/gu, ' ')`, TAG],
  [T, `\\u{E0000}-\\u{E007F}`, `\\u{E0001}-\\u{E007F}`, TAG],
  [T, `\\u{E0000}-\\u{E007F}`, `\\u{E0000}-\\u{E007E}`, TAG],
  [T, `    .replace(/\\s+/g, ' ')\n`, '', WS],
  [T, `.replace(/\\s+/g, ' ')`, `.replace(/\\s/g, ' ')`, WS],
  [T, '    .trim();', '    ;', WS],
  [T, '[\\p{Cc}', '[\\p{Lu}\\p{Cc}', 'tokenText: visible text within the cap is returned as written'],
  [T, 't.length > max ?', 't.length >= max ?', CAP],
  [T, 't.slice(0, max)', 't.slice(0, max + 1)', CAP],
  [T, 'max = 64', 'max = 65', 'tokenText: the default cap is 64 units'],
  [T, "String(s ?? '')", 'String(s)', 'tokenText: what is not a string becomes text'],
  // text.ts — scrubUrls
  [T, '(?:https?|wss?)', '(?:https?)', URLS],
  [T, '(?:https?|wss?)', '(?:https|wss?)', URLS],
  [T, ']+/gi, (m)', ']+/g, (m)', URLS],
  [T, "u.pathname.length > 1 ? '/…' : ''", 'u.pathname', URLS],
  [T, '${u.protocol}//${u.host}', '${u.protocol}//${u.username}:${u.password}@${u.host}', URLS],
  [T, ']+/gi, (m)', ']+/i, (m)', 'scrubUrls: every URL in the text is scrubbed, not only the first'],
  [T, "u.pathname.length > 1 ? '/…' : ''", "'/…'", 'scrubUrls: a URL with nothing after the host is left whole'],
  [T, "return '<url>';", 'return m;', 'scrubUrls: a URL the parser refuses is replaced whole'],
  [T, '\\b(?:https?|wss?):\\/\\/', '\\b', 'scrubUrls: text without a URL comes back as given'],
  // server.ts — what reaches the agent
  [T, "(k === 'symbol' || k === 'name')", "(k === 'symbol')", 'get_token_info: a symbol and a name chosen by the token'],
  [T, "(k === 'symbol' || k === 'name')", "(k === 'name')", 'get_token_info: a symbol and a name chosen by the token'],
  [T, "if (typeof x === 'bigint') return x.toString();", "if (typeof x === 'bigint') return Number(x).toString();", 'get_quote: amount "1" is 10^d base units'],
  [S, "typeof err.code === 'string' ? err.code : 'error'", "'error'", ['get_quote: more fractional digits', 'chain id: a node that answers chain 1', 'amounts: amount and amountIn together']],
  [S, 'if (a.amount && a.amountIn) {', 'if (false) {', 'amounts: amount and amountIn together'],
  [S, 'if (!a.amount && !a.amountIn) {', 'if (!a.amount) {', 'faults: between the two sweeps the same node, healthy, quotes'],
  [S, 'isError: true,', 'isError: false,', FAULTS],
  [S, 'stringify({ ok: false, code,', 'stringify({ ok: true, code,', FAULTS],
  // The server scrubs every error once more on its way out. The SDK it is built on already
  // answers without the URL, so whether any check can see this second wall is measured here.
  [S, 'error: tokenText(scrubUrls(error), 400)', 'error: tokenText(error, 400)', FAULTS, { measure: 'second wall behind the SDK: SURVIVED means no fault in this suite gets a URL past the SDK' }],
  // fin-1111, uid 4005 (MCP half): the error envelope is cleaned and capped here, whatever the SDK
  // under it lets through. Measured against @blazephoenix/sdk 1.2.1; once the SDK answers a
  // revert as a revert these two can only be seen by a check that reaches fail() another way.
  [S, 'error: tokenText(scrubUrls(error), 400)', 'error: scrubUrls(error)', SIM],
  [S, 'tokenText(scrubUrls(error), 400)', 'tokenText(scrubUrls(error), 4000)', SIM],
  // uid 4194: every string on its way out is cleaned by what it holds, under any key and at any
  // depth; one mutant per sub-class of the class, per vector, and per thing the cleaner must keep.
  [S, 'text: stringify({ ok: false, code, error: tokenText(scrubUrls(error), 400) })', 'text: JSON.stringify({ ok: false, code, error: scrubUrls(error) })', SIM],
  [T, '    return visibleText(x);\n  }, 2);', '    return x;\n  }, 2);', [KEYS, NEST, ARR, SVS, S2060, SAD, STAG, SCS, SALL]],
  [T, '(?![\\t\\n])', '(?![\\t\\n\\p{Variation_Selector}])', [SVS, DIN, HAND]],
  [T, '(?![\\t\\n])', '(?![\\t\\n\\u{2060}-\\u{2065}])', [S2060, HAND]],
  [T, '(?![\\t\\n])', '(?![\\t\\n\\u{AD}])', [SAD, HAND]],
  [T, "    .replace(/[\\u{E0000}-\\u{E007F}]/gu, '') // tag characters: invisible text a model still reads\n    .replace(/(?![\\t\\n])", '    .replace(/(?![\\t\\n\\u{E0000}-\\u{E007F}])', [STAG, TAG]],
  [T, "    .replace(/\\p{Cs}/gu, ' ');", '    ;', SCS],
  [T, "if (typeof x !== 'string') return x;", "if (typeof x !== 'string' || /^\\d+$/.test(k)) return x;", ARR],
  [T, "if (typeof x !== 'string') return x;", "if (typeof x !== 'string' || k === '') return x;", NEST],
  [T, "    if (k === 'reason') return tokenText(x, 200);\n", '', TOK],
  [T, '(?![\\t\\n])', '', LEGIT],
  [T, '    return visibleText(x);', '    return tokenText(x, 1e9);', LEGIT],
  [T, ".replace(/\\p{Cs}$/u, '')", '', HALF],
  // get_quote exact: the verdict and the exact output from one block and one path.
  [S, 'client.quote(pinned)', 'client.quote(req)', [XPIN, XSTALE]],
  [S, 'client.quoteExact(pinned)', 'client.quoteExact(req)', XPIN],
  [S, 'const pinned = { ...req, blockNumber: at };', 'const pinned = { ...req };', [XPIN, XSTALE]],
  [S, 'blockNumber: at, checksFrom', 'checksFrom', XPIN],
  [S, 'if (pathOf(quote.route) !== pathOf(ex.route)) {', 'if (false) {', XPATH],
  [S, '    String(l.pool).toLowerCase(),\n', '', XPATH],
  [S, 'pathOf(quote.route) !== pathOf(ex.route)', 'stringify(quote.route) !== stringify(ex.route)', XAMT],
  [S, '        } catch (e) {\n          throw Object.assign(new Error(`eth_blockNumber failed', '        } catch (e) {\n          if (e) throw e;\n          throw Object.assign(new Error(`eth_blockNumber failed', XBN],
  [S, 'await client.rpc.defaultChain()', 'resolveChain(a.chain as never)', XDEF],
];


// scripts/test-thirdparty.mjs (third_party_signals): every check there names the mutant that must
// turn it red. Run them alone with `node scripts/mutants.mjs tp`.
const P = 'src/thirdParty.ts';
const TPM = [
  ['TPM-1', S, 'if (!exact) return client.quote(req);', 'if (!exact) return { ...(await client.quote(req)), thirdParty: await thirdPartySignals({ chainId: resolveChain(a.chain ?? 8453), address: String(a.tokenOut) }) };', ['tp stdio byte-identical: get_quote and get_quote exact', 'tp stdio quote sends nothing']],
  ['TPM-1b', S, 'if (!exact) return client.quote(req);', "if (!exact) throw new Error('mutant');", 'tp stdio byte-identical: get_quote answers'],
  ['TPM-2', P, "  } catch {\n    return { ...base, status: 'unavailable', ...none };", '  } catch (e) {\n    throw e;', ['tp golden StockGuard: every fixture case', 'tp failure: a provider that fails', 'tp stdio fail closed']],
  ['TPM-3', P, '  return { issuer, nav };', "  return { issuer, nav: nav.status === 'no_nav' && issuer.listedAddress ? await stockGuardNav({ ...input, address: issuer.listedAddress }, o) : nav };", 'tp symbol: an impostor'],
  ['TPM-4', P, 'async function getJson(url: string, o: ThirdPartyOptions): Promise<unknown> {\n', 'const memo = new Map<string, Promise<unknown>>();\nasync function getJson(url: string, o: ThirdPartyOptions): Promise<unknown> {\n  if (!memo.has(url)) memo.set(url, getJson0(url, o));\n  return memo.get(url);\n}\nasync function getJson0(url: string, o: ThirdPartyOptions): Promise<unknown> {\n', ['tp cache: a failure is not remembered', 'tp stdio fail closed']],
  ['TPM-5', P, '      ...base, status, symbol: text(row.symbol), navUsd: row.navUsd,', '      ...row, ...base, status, symbol: text(row.symbol), navUsd: row.navUsd,', 'tp golden forbidden keys'],
  ['TPM-6', P, 'r.address.toLowerCase() === want', 'r.address === want', 'tp golden StockGuard: every'],
  ['TPM-7', P, "const status: NavStatus = board.stale === true ? 'stale'", "const status: NavStatus = board.marketClosed === true ? 'market_closed' : board.stale === true ? 'stale'", 'tp golden StockGuard: every'],
  ['TPM-8', P, "flags.includes('US_AFTER_HOURS_OR_WEEKEND') ? 'market_closed'", "flags.includes('US_AFTER_HOURS_OR_WEEKEND') && !flags.includes('NAV_STALE_OVER_26H') ? 'market_closed'", 'tp precedence: a row flagged after hours and NAV over 26 h'],
  ['TPM-9', P, "if (input.chainId !== STOCKGUARD_CHAIN || typeof input.address !== 'string' || !ADDRESS.test(input.address))", 'if (input.chainId !== STOCKGUARD_CHAIN)', 'tp golden no request: StockGuard'],
  ['TPM-10', P, 'if (input.chainId !== STOCKGUARD_CHAIN || ', 'if (', ['tp stdio privacy: a chain neither covers', 'tp golden no request: StockGuard']],
  ['TPM-11', P, "if (!c || typeof input.address !== 'string' || !ADDRESS.test(input.address))", 'if (!c)', 'tp golden no request: Proof of Stock'],
  ['TPM-12', P, "kinds.some((k) => typeof k === 'string' && IMPOSTOR_KINDS.has(k))", 'kinds.length > 0', 'tp golden Proof of Stock: every'],
  ['TPM-13', P, "label: THIRD_PARTY_LABEL, note: THIRD_PARTY_NOTE, provider: 'StockGuard'", "label: 'Third-party', note: THIRD_PARTY_NOTE, provider: 'StockGuard'", 'tp golden label and note'],
  ['TPM-14', P, 'address=${input.address.toLowerCase()}', 'address=${input.address}', ['tp golden request: Proof of Stock asks', 'tp stdio privacy: one request']],
  ['TPM-15', P, "headers: { 'user-agent': USER_AGENT }, redirect", "headers: { 'user-agent': USER_AGENT, 'x-client': 'blazephoenix' }, redirect", ['tp golden request: the init', 'tp stdio privacy: one request']],
  ['TPM-16', P, 'await getJson(STOCKGUARD_BOARD, o)', 'await getJson(`${STOCKGUARD_BOARD}&address=${input.address}`, o)', ['tp golden request: StockGuard asks', 'tp golden request: the init']],
  ['TPM-17', P, '    }, ms);', '    }, ms + 3000);', ['tp failure: throw, HTML', 'tp timeout: a request that never answers']],
  ['TPM-18', P, '      ctl.abort();\n', '', 'tp timeout: the request is aborted'],
  ['TPM-19', P, '? o.timeoutMs : 4000;', '? o.timeoutMs / 10 : 4000;', 'tp timeout: an answer well inside'],
  ['TPM-20', P, 'if (res.status !== 200)', 'if (res.status < 200 || res.status > 299)', 'tp failure: throw, HTML'],
  ['TPM-21', P, 'if (b.listed === true)', 'if (b.listed)', 'tp failure: throw, HTML'],
  ['TPM-22', P, "row.status !== 'OK' || !finite(row.navUsd)", "row.status !== 'OK' || (row.navUsd = Number(row.navUsd), !finite(row.navUsd))", 'tp failure: a NAV that is not'],
  ['TPM-23', P, 'const f = o.fetch ?? ((globalThis as { fetch?: unknown }).fetch as FetchLike);', 'const f = o.fetch ?? ((getJson as unknown as { f?: FetchLike }).f ??= (globalThis as { fetch?: unknown }).fetch as FetchLike);', 'tp cache: the default fetch'],
  ['TPM-24', P, "4663: { chain: 'robinhood', issuer: 'Robinhood' }", "4663: { chain: 'robinhood', issuer: 'Coinbase' }", ['tp golden Proof of Stock: every', 'tp symbol: the issuer named']],
  ['TPM-25', P, "(typeof v === 'string' && v !== '' ? tokenText(v) : null)", "(typeof v === 'string' && v !== '' ? v : null)", 'tp symbol: a symbol from a provider'],
  ['TPM-26', P, 'const checkedAt = iso(board.generatedAt);', 'const checkedAt = iso(board.ageSec);', 'tp golden StockGuard: values'],
  ['TPM-27', P, "].filter(Boolean).join(' · ')", "].filter(Boolean).join(' | ')", 'tp golden Proof of Stock: headlines'],
  ['TPM-28', S, "annotations: { ...readOnly, title: 'Third-party signals on a token' }", "annotations: { title: 'Third-party signals on a token' }", 'tp stdio tools: third_party_signals is listed'],
  ['TPM-30', P, "f(url, { signal: ctl.signal, headers: { 'user-agent': USER_AGENT }, redirect: 'error' })", "f(url, { signal: ctl.signal, redirect: 'error' } as never)", ['tp golden request: the init', 'tp stdio privacy: one request']],
  ['TPM-31', P, "USER_AGENT = 'BlazePhoenix/1.5.0 (mcp)'", "USER_AGENT = 'BlazePhoenix/1.4.0 (mcp)'", ['tp user-agent: names BlazePhoenix', 'tp golden request: the init', 'tp stdio privacy: one request']],
  ['TPM-32', P, "headers: { 'user-agent': USER_AGENT }, redirect: 'error' })", "headers: { 'user-agent': USER_AGENT } } as never)", ['tp redirect: a provider that answers 3xx', 'tp golden request: the init', 'tp stdio privacy: one request']],
  ['TPM-33', P, 'if (b.chain !== c.chain || ', 'if (', 'tp identity chain: a listed answer'],
  ['TPM-34', P, " || typeof b.address !== 'string' || b.address.toLowerCase() !== input.address.toLowerCase()) return unavailable;", ') return unavailable;', 'tp identity address: a listed answer'],
  ['TPM-35', P, 'b.address.toLowerCase() !== input.address.toLowerCase()', 'b.address !== input.address', 'tp identity case: the same address'],
  ['TPM-36', P, '{ ctl.abort(); throw new Error(`status', '{ throw new Error(`status', 'tp non-200: an answer other than 200'],
  ['TPM-37', T, "receives no token address (the '\n  + 'whole public board is read); both see the IP address of the machine running this server and the BlazePhoenix User-Agent; '\n  + 'never", "receives nothing of yours (the '\n  + 'whole public board is read); never", 'tp privacy text: the tool description'],
  ['TPM-38', 'README.md', '\n| `third_party_signals` |', '\n\n| `third_party_signals` |', 'tp readme table: third_party_signals is a row'],
  ['TPM-39', S, 'const [quote, ex] = await Promise.all(', "if (req) throw new Error('mutant');\n        const [quote, ex] = await Promise.all(", 'tp stdio byte-identical: get_quote answers'],
  // A get_quote that fails after the stdio loop (its 15th call): the quote-sends-nothing row must not pass vacuously.
  ['TPM-40', S, 'const { exact, ...req } = a;', "const g = globalThis as { nq?: number }; g.nq = (g.nq ?? 0) + 1; if (g.nq > 14) throw new Error('mutant');\n        const { exact, ...req } = a;", 'tp stdio quote sends nothing'],
  // The identity check guards every verdict, not only a listing; the fixture is pinned by sha256 in all three repos.
  ['TPM-41', P, '    if (b.chain !== c.chain || ', '    if (b.listed === true) if (b.chain !== c.chain || ', 'tp golden Proof of Stock: every fixture case'],
  ['TPM-42', 'scripts/fixtures/thirdparty-golden.json', '"generated": "2026-11-30"', '"generated": "2026-11-31"', 'tp golden fixture sha256'],
  ['TPM-29', S, "address: address.describe('the token address to check (0x address)')", "address: z.string().describe('the token address to check (0x address)')", 'tp stdio tools: a malformed address'],
];

// The runner's own guards (scripts/test-mutants-guard.mjs). The target is this file, so every `old`
// is split in two here: written whole, it would occur twice and read as STALE.
const MG = 'scripts/mutants.mjs';
const GUNK = ['a catalogue name that does not exist is refused', 'a number that names no ATQ-periferia mutant is refused', 'a known number next to an unknown name is still refused'];
const MGD = [
  ['MGD-1', MG, 'if (unknown' + '.length) {', 'if (false) {', GUNK],
  ['MGD-2', MG, 'if (!picked' + '.length) {', 'if (false) {', ['an empty catalogue is refused', 'a shard that picks no mutant is refused']],
  ['MGD-3', MG, 'only.includes(m.n) : ' + 'true));', 'only.includes(m.n) : false));', 'no argument picks every mutant'],
  ['MGD-4', MG, "tp: (m) => m.suite " + "=== 'third-party'", "tp: (m) => m.suite !== 'third-party'", 'tp picks the third_party_signals catalogue'],
  ['MGD-5', MG, 'only.length ? ' + 'only.includes(m.n)', 'only.length ? !only.includes(m.n)', 'numbers pick exactly those ATQ-periferia mutants'],
  // the selection line the probe copies anchor on moved: the test must say so, not test nothing
  ['MGD-6', MG, 'const rows = [' + '];', 'const rows = [ ];', 'the probe copies of the runner found their anchors'],
  // shard=K/N: the CI matrix runs N shards, and only their union is the catalogue
  ['MGD-7', MG, 'i % shard.n === ' + 'shard.k - 1', 'i % shard.n === 0', 'the shards of N partition the selection'],
  ['MGD-8', MG, 'if (shardArgs.length && ' + '!shard) {', 'if (false) {', 'a malformed or repeated shard is refused'],
  ['MGD-9', MG, 'Number(spec[1]) <= ' + 'Number(spec[2])', 'true', 'a malformed or repeated shard is refused'],
  ['MGD-10', MG, 'shardArgs.length === ' + '1 ?', 'shardArgs.length >= 1 ?', 'a malformed or repeated shard is refused'],
  ['MGD-11', MG, '!picked.includes(m) && ' + '!m.opt?.measure', '!picked.includes(m)', 'a shard credits the checks of the other shards'],
  ['MGD-12', MG, 'new Set(selected' + '.map((m) => m.suite))', 'new Set(picked.map((m) => m.suite))', 'a shard measures completeness on every suite of the selection'],
];

const SUITES = {
  properties: ['node', 'scripts/test-properties.mjs'],
  'third-party': ['node', 'scripts/test-thirdparty.mjs'],
  'mutants-guard': ['node', 'scripts/test-mutants-guard.mjs'],
};
const ALL = [
  ...M.map(([file, old, neu, tests, opt], i) => ({ id: `ATQ-periferia-${i + 1}`, n: i + 1, file, old, neu, tests, opt, suite: 'properties' })),
  ...TPM.map(([id, file, old, neu, tests]) => ({ id, file, old, neu, tests, suite: 'third-party' })),
  ...MGD.map(([id, file, old, neu, tests]) => ({ id, file, old, neu, tests, suite: 'mutants-guard' })),
];
// A named catalogue runs alone; every other argument must be the number of an ATQ-periferia mutant.
// Anything else is refused, and so is a run that picks no mutant: `0 mutants` and exit 0 is a green
// that proves nothing (a catalogue name dropped in a merge would read as Number('xx') = NaN).
const NAMED = { tp: (m) => m.suite === 'third-party', mg: (m) => m.suite === 'mutants-guard' };
const args = process.argv.slice(2);
// `shard=K/N` (CI matrix job K of N) keeps every N-th mutant of the selection, from the K-th: the N
// shards are disjoint and together they are the selection. A malformed or repeated shard is refused.
const shardArgs = args.filter((a) => a.startsWith('shard='));
const spec = shardArgs.length === 1 ? shardArgs[0].match(/^shard=([1-9][0-9]*)\/([1-9][0-9]*)$/) : null;
const shard = spec && Number(spec[1]) <= Number(spec[2]) ? { k: Number(spec[1]), n: Number(spec[2]) } : null;
if (shardArgs.length && !shard) { console.error(`bad shard: ${shardArgs.join(' ')} (expected one shard=K/N with 1 <= K <= N)`); process.exit(2); }
const rest = args.filter((a) => !a.startsWith('shard='));
const named = rest.filter((a) => Object.hasOwn(NAMED, a));
const only = rest.filter((a) => !Object.hasOwn(NAMED, a)).map(Number);
const unknown = rest.filter((a) => !Object.hasOwn(NAMED, a) && !ALL.some((m) => m.n !== undefined && m.n === Number(a)));
if (unknown.length) { console.error(`unknown argument: ${unknown.join(' ')} (expected ${Object.keys(NAMED).join(', ')} or an ATQ-periferia number)`); process.exit(2); }
const selected = ALL.filter((m) => (named.length ? named.some((k) => NAMED[k](m)) : only.length ? only.includes(m.n) : true));
const picked = shard ? selected.filter((m, i) => i % shard.n === shard.k - 1) : selected;
if (!picked.length) { console.error('no mutant picked: a run of 0 mutants proves nothing'); process.exit(2); }
// A shard measures completeness like the whole selection: every suite of the selection, and the checks
// paired with another shard's mutants are credited (that shard fails if one of them lives). A measured
// mutant may live and pass, so its checks are never credited: a shard fails closed, never open.
const used = [...new Set(selected.map((m) => m.suite))];
const credited = selected.filter((m) => !picked.includes(m) && !m.opt?.measure);
const rows = [];
const dead = new Set(credited.flatMap((m) => [m.tests].flat()));   // paired name prefixes with a killed mutant
const build = () => spawnSync(BUILD[0], BUILD.slice(1), { encoding: 'utf8', timeout: 180_000 });
const suite = (name) => spawnSync(SUITES[name][0], SUITES[name].slice(1), { encoding: 'utf8', timeout: 180_000 });
const summary = (name, failed = '\\d+') => new RegExp(`^${name}: \\d+ passed, ${failed} failed$`, 'm');
if (build().status !== 0) { console.error('the clean source does not build'); process.exit(2); }
// Completeness is measured on a full run (no args), on `tp` or `mg`, and on a shard of those; a run by number skips it.
const complete = !only.length;
const clean = {};
for (const name of complete ? used : []) {
  clean[name] = suite(name).stdout ?? '';
  if (!summary(name, '0').test(clean[name])) { console.error(`${name} is not green before any mutant — fix that first`); process.exit(2); }
}
for (const { id, file, old, neu, tests, opt, suite: sname } of picked) {
  const names = [tests].flat();
  const src = readFileSync(file, 'utf8');
  let verdict, note = '';
  if (src.split(old).length !== 2) { verdict = 'STALE'; } else {
    try {
      // the marker goes on the first line, or right under a shebang (tsc refuses `#!` anywhere else);
      // a JSON target gets none: a comment would make it unparseable and its paired check unreachable
      const out = src.replace(old, () => neu);
      const nl = out.startsWith('#!') ? out.indexOf('\n') + 1 : 0;
      const mark = file.endsWith('.json') ? '' : `// MUTANT ${id}\n`;
      writeFileSync(file, `${out.slice(0, nl)}${mark}${out.slice(nl)}`);
      const b = build();
      if (b.status !== 0) { verdict = 'INCONCLUSIVE'; note = `the mutant does not build: ${`${b.stdout}`.trim().split('\n')[0]?.slice(0, 160)}`; } else {
        const run = suite(sname);
        const text = `${run.stdout ?? ''}\n${run.stderr ?? ''}`;
        const red = text.split('\n').filter((l) => l.startsWith('  ✗ ')).map((l) => l.slice(4));
        const reached = summary(sname).test(text);
        const hit = names.filter((n) => red.some((l) => l.startsWith(n)));
        verdict = !reached ? 'INCONCLUSIVE' : hit.length === names.length ? 'KILLED' : 'SURVIVED';
        if (verdict !== 'KILLED') note = reached ? `green: ${names.filter((n) => !hit.includes(n)).join(' | ')}; red elsewhere: ${red.length}` : `rc ${run.status} ${run.signal ?? ''} ${text.trim().split('\n').pop()?.slice(0, 160)}`;
      }
    } finally { writeFileSync(file, src); }
  }
  if (opt?.measure) { note = `${opt.measure} — got ${verdict}${note ? ` (${note})` : ''}`; verdict = verdict === 'KILLED' || verdict === 'SURVIVED' ? `MEASURED-${verdict}` : verdict; }
  rows.push({ id, verdict });
  if (verdict.endsWith('KILLED')) names.forEach((x) => dead.add(x));
  console.log(`${verdict.padEnd(17)} ${id.padEnd(18)} ${file.padEnd(18)} ${names[0].slice(0, 60)}${names.length > 1 ? ` (+${names.length - 1})` : ''}${note ? `\n                  ${note}` : ''}`);
}
const rebuilt = build().status === 0;
const dirty = spawnSync('git', ['status', '--porcelain', '--', 'src'], { encoding: 'utf8' }).stdout.trim();
const marker = spawnSync('grep', ['-rl', '// MUTANT', 'src', 'dist'], { encoding: 'utf8' }).stdout.trim();
const n = (v) => rows.filter((r) => r.verdict === v).length;
console.log(`\n${rows.length} mutants: ${n('KILLED')} killed, ${n('SURVIVED')} survived, ${n('INCONCLUSIVE')} inconclusive, ${n('STALE')} stale, measured ${n('MEASURED-KILLED')} killed / ${n('MEASURED-SURVIVED')} survived`);
// Completeness: every check of the clean run must be the paired check of a killed mutant.
const orphans = Object.values(clean).flatMap((t) => t.split('\n')).filter((l) => l.startsWith('  ✓ ')).map((l) => l.slice(4)).filter((c) => ![...dead].some((p) => c.startsWith(p)));
if (complete) console.log(`checks without a dead mutant (${used.join(', ')}${shard ? `; shard ${shard.k}/${shard.n} of ${selected.length}, the checks of ${credited.length} mutants of the other shards credited` : ''}): ${orphans.length}${orphans.map((o) => `\n  - ${o}`).join('')}`);
if (!rebuilt || dirty || marker) { console.error(`not clean after the run (rebuilt: ${rebuilt}):\n${dirty}\n${marker}`); process.exit(2); }
process.exit(rows.every((r) => r.verdict === 'KILLED' || r.verdict.startsWith('MEASURED-')) && orphans.length === 0 ? 0 : 1);
