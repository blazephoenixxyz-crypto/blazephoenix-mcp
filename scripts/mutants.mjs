#!/usr/bin/env node
// Mutation catalogue for scripts/test-properties.mjs, scripts/test-thirdparty.mjs, scripts/test-scrub.mjs,
// scripts/test-verify.mjs, scripts/test-lookalike.mjs, scripts/test-notice.mjs and scripts/test-mutants-guard.mjs — every check
// there names the mutant that must turn it red. A check that stays green on its mutant proves nothing.
//
//   node scripts/mutants.mjs            run all (one at a time; never alongside `npm test`)
//   node scripts/mutants.mjs 7 12       run ATQ-periferia-7 and -12
//   node scripts/mutants.mjs tp         run the third_party_signals catalogue (TPM-*) only
//   node scripts/mutants.mjs scr        run the redaction catalogue (SCR-*, scripts/test-scrub.mjs) only
//   MUTANT_LOG_DIR=<dir>                also write each mutant's suite output to <dir>/<id>.log
//   node scripts/mutants.mjs vc         run the verify_calldata catalogue (VC-*) only
//   node scripts/mutants.mjs la         run the get_token_info look-alike catalogue (LA-*) only
//   node scripts/mutants.mjs ln         run the launch-notice catalogue (LN-*) only
//   node scripts/mutants.mjs mg         run the runner's own guards (MGD-*) only
//   node scripts/mutants.mjs shard=K/N  run shard K of N of the selection (CI runs N shards in a matrix)
// Any other argument, a catalogue name next to a number, or a run that picks no mutant, exits 2
// before anything is built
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
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';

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
const ZR = 'recipient: build_swap refuses the zero address as recipient';
const ZF = 'recipient: build_swap refuses the zero address as from';
const ZS = 'recipient: simulate_swap refuses the zero address';
const ZONE = 'recipient: 0x…01 as recipient and from is built';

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
  [T, "if (typeof y === 'bigint') return y.toString();", "if (typeof y === 'bigint') return Number(y).toString();", 'get_quote: amount "1" is 10^d base units'],
  [S, "typeof err.code === 'string' ? err.code : 'error'", "'error'", ['get_quote: more fractional digits', 'chain id: a node that answers chain 1', 'amounts: amount and amountIn together']],
  [S, 'if (a.amount && a.amountIn) {', 'if (false) {', 'amounts: amount and amountIn together'],
  [S, 'if (!a.amount && !a.amountIn) {', 'if (!a.amount) {', 'faults: between the two sweeps the same node, healthy, quotes'],
  [S, 'isError: true,', 'isError: false,', FAULTS],
  [S, 'stringify({ ok: false, code,', 'stringify({ ok: true, code,', FAULTS],
  // The server scrubs every error once more on its way out. The SDK it is built on already
  // answers without the URL, so whether any check can see this second wall is measured here.
  [S, 'error: tokenText(scrubUrls(redact(error, SECRETS) ?? WITHHELD), 400)', 'error: tokenText(redact(error, SECRETS) ?? WITHHELD, 400)', FAULTS, { measure: 'second wall behind the SDK: SURVIVED means no fault in this suite gets a URL past the SDK' }],
  // fin-1111, uid 4005 (MCP half): the error envelope is cleaned and capped here, whatever the SDK
  // under it lets through. Measured against @blazephoenix/sdk 1.2.1; once the SDK answers a
  // revert as a revert these two can only be seen by a check that reaches fail() another way.
  [S, 'error: tokenText(scrubUrls(redact(error, SECRETS) ?? WITHHELD), 400)', 'error: scrubUrls(redact(error, SECRETS) ?? WITHHELD)', SIM],
  [S, 'tokenText(scrubUrls(redact(error, SECRETS) ?? WITHHELD), 400)', 'tokenText(scrubUrls(redact(error, SECRETS) ?? WITHHELD), 4000)', SIM],
  // uid 4194: every string on its way out is cleaned by what it holds, under any key and at any
  // depth; one mutant per sub-class of the class, per vector, and per thing the cleaner must keep.
  [S, 'text: stringify({ ok: false, code, error: tokenText(scrubUrls(redact(error, SECRETS) ?? WITHHELD), 400), ...extra }, SEAL)', 'text: JSON.stringify({ ok: false, code, error: scrubUrls(redact(error, SECRETS) ?? WITHHELD), ...extra })', SIM],
  [T, '    return visibleText(x);\n  }, 2);', '    return x;\n  }, 2);', [KEYS, NEST, ARR, SVS, S2060, SAD, STAG, SCS, SALL]],
  [T, '(?![\\t\\n])', '(?![\\t\\n\\p{Variation_Selector}])', [SVS, DIN, HAND]],
  [T, '(?![\\t\\n])', '(?![\\t\\n\\u{2060}-\\u{2065}])', [S2060, HAND]],
  [T, '(?![\\t\\n])', '(?![\\t\\n\\u{AD}])', [SAD, HAND]],
  [T, "    .replace(/[\\u{E0000}-\\u{E007F}]/gu, '') // tag characters: invisible text a model still reads\n    .replace(/(?![\\t\\n])", '    .replace(/(?![\\t\\n\\u{E0000}-\\u{E007F}])', [STAG, TAG]],
  [T, "    .replace(/\\p{Cs}/gu, ' ');", '    ;', SCS],
  [T, "if (typeof y !== 'string') return y;", "if (typeof y !== 'string' || /^\\d+$/.test(k)) return y;", ARR],
  [T, "if (typeof y !== 'string') return y;", "if (typeof y !== 'string' || k === '') return y;", NEST],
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
  // recipient / from: the zero address is refused at the boundary, per site, and only the zero address.
  [S, 'address.refine((s) => !/^0x0{40}$/.test(s),', 'address.refine((s) => true || !/^0x0{40}$/.test(s),', [ZR, ZF, ZS]],
  [S, 'address.refine((s) => !/^0x0{40}$/.test(s),', 'address.refine((s) => !/^0x0{39}/.test(s),', ZONE],
  [S, "  recipient: party.describe('who receives tokenOut'),", "  recipient: address.describe('who receives tokenOut'),", [ZR, ZS]],
  [S, "  from: party.optional().describe(", "  from: address.optional().describe(", ZF],
  [S, "from: party.describe('the account the simulation runs from')", "from: address.describe('the account the simulation runs from')", ZS],
  // xray_token: who runs the X-Ray (scripts/test-properties.mjs, xray actors).
  // 70: the actors are not passed, so the SDK derives them from the input again.
  ['src/xray.ts', 'maxTaxBps: a.maxTaxBps, ...actors() });', 'maxTaxBps: a.maxTaxBps });', 'xray actors: every call of the same input draws fresh X and Y'],
  // 71: the fixed actors are honoured without NODE_ENV=test.
  ['src/xray.ts', "if (env.NODE_ENV === 'test' && fixed.length === 2", 'if (fixed.length === 2', 'xray actors: BLAZEPHOENIX_XRAY_TEST_ACTORS is ignored without NODE_ENV=test'],  // build_swap calldata and the Base Builder Code (scripts/test-properties.mjs, attribution).
  // 72: the client built without attribution, so Base calldata loses the suffix.
  [S, 'new BlazePhoenix({ rpc, version: pin })', 'new BlazePhoenix({ rpc, version: pin, attribution: false })', 'attribution: build_swap on Base ends with the Builder Code suffix'],
  // 73: the suffix appended on every chain other than Base as well.
  [S, 'return client.buildSwap(asSwap(a));',
    "return client.buildSwap(asSwap(a)).then((p) => (p.tx.chainId === 8453 ? p : { ...p, tx: { ...p.tx, data: `${p.tx.data}62635f72723766756131620b0080218021802180218021802180218021` as Hex } }));",
    'attribution: build_swap on Ethereum, Optimism, Arbitrum and Robinhood carries no suffix'],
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
  ['TPM-18', P, 'timer = setTimeout(() => {\n      ctl.abort();\n', 'timer = setTimeout(() => {\n', 'tp timeout: the request is aborted'],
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
  ['TPM-31', P, "USER_AGENT = 'BlazePhoenix/1.6.2 (mcp)'", "USER_AGENT = 'BlazePhoenix/1.6.1 (mcp)'", ['tp user-agent: names BlazePhoenix', 'tp golden request: the init', 'tp stdio privacy: one request']],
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
  // 7727: an answer past MAX_BODY_CHARS reads unavailable; a streamed one is dropped before it is all read.
  ['TPM-43', P, 'if (text.length > MAX_BODY_CHARS) {', 'if (text.length > MAX_BODY_CHARS * 1000) {', 'tp body cap: a streamed answer is dropped'],
  ['TPM-44', P, "        if (text.length > MAX_BODY_CHARS) throw new Error('body too large');\n", '', 'tp body cap: an answer past'],
  ['TPM-45', P, "if (text.length > MAX_BODY_CHARS) throw", "if (text.length >= MAX_BODY_CHARS) throw", 'tp body cap: an answer past'],
  ['TPM-46', P, 'MAX_BODY_CHARS = 2_000_000;', 'MAX_BODY_CHARS = 4_000_000;', ['tp body cap: an answer past', 'tp body cap: a streamed answer is dropped']],
  ['TPM-47', P, "      reader?.cancel().catch(() => {});\n      reject(new Error('timeout'));", "      reject(new Error('timeout'));", 'tp body cap: the deadline cancels'],
  ['TPM-29', S, "address: address.describe('the token address to check (0x address)')", "address: z.string().describe('the token address to check (0x address)')", 'tp stdio tools: a malformed address'],
  // navUsd <= 0 reads no_nav (as the SDK): the guard, its boundary at zero, and the first positive NAV.
  ['TPM-48', P, ' || row.navUsd <= 0) {', ') {', 'tp nav non-positive: a NAV of zero or below'],
  ['TPM-49', P, ' || row.navUsd <= 0) {', ' || row.navUsd < 0) {', 'tp nav non-positive: a NAV of zero or below'],
  ['TPM-50', P, ' || row.navUsd <= 0) {', ' || row.navUsd <= Number.MIN_VALUE) {', 'tp nav non-positive: the smallest positive NAV'],
];

// scripts/test-scrub.mjs (redaction by the configured secret, src/redact.ts) and the checks of
// scripts/test-properties.mjs that send the configured URL over stdio. Each fixture case is paired
// by name: a mutant that stops redacting must turn red every case the fixture changes, one that
// redacts everything every case whose answer is not the mark. Run them alone with `scr`.
const R = 'src/redact.ts';
const SV = JSON.parse(readFileSync('scripts/fixtures/scrub-vectors.json', 'utf8')).cases;
const cases = (layer, keep) => SV.filter((c) => c.layer === layer && keep(c)).map((c) => `scrub ${layer}: ${c.name}`);
const SECRET = 'secret: the configured RPC key never reaches the agent';
const MARK = '[redacted]';
// the MCP-local checks on the header viem sends (scripts/test-scrub.mjs)
const WIRE = ['header on the wire: latin-1 password is taken out', 'header on the wire: latin-1 password percent-encoded as UTF-8 is taken out', 'header on the wire: latin-1 user is taken out', 'header on the wire: ASCII is taken out', 'header on the wire: latin-1 password, its base64 alone and split, is taken out', 'header on the wire: latin-1 password percent-encoded as UTF-8, its base64 alone and split, is taken out', 'header on the wire: latin-1 user, its base64 alone and split, is taken out', 'header on the wire: ASCII, its base64 alone and split, is taken out'];
const WIRE_SPLIT = WIRE.filter((n) => n.includes('split') && !n.includes('ASCII'));
const LE_PCT = ['scrub redact: basic auth letters escaped without a scheme word', 'scrub redact: password letters percent-escaped', 'scrub redact: password letters unicode-escaped and percent-escaped', 'scrub seal: seal: url with a letter percent-escaped'];
const LE_UNI = ['scrub redact: basic auth letters unicode-escaped', 'scrub redact: password letters unicode-escaped and percent-escaped'];
const LE_HTML = 'scrub redact: password letters as numeric html entities';
const SCR = [
  ['SCR-1', S, 'tokenText(scrubUrls(redact(error, SECRETS) ?? WITHHELD), 400)', 'tokenText(scrubUrls(error), 400)', SECRET, 'properties'],
  ['SCR-2', S, 'SECRETS = rpcSecrets(rpc);', '', [SECRET, 'secret: a successful answer that quotes the configured URL is sealed'], 'properties'],
  ['SCR-3', R, '(a) => [a, unquote(a)].flatMap(jsonForms),', '', 'scrub redact: json-escaped query value F3'],
  ['SCR-4', R, '/^[\\s\\p{Cc}\\p{Cf}\\p{Cs}\\p{Default_Ignorable_Code_Point}]$/u', '/^[\\s\\p{Cc}\\p{Cs}\\p{Default_Ignorable_Code_Point}]$/u', 'scrub gap redact: key split by U+FFF9'],
  ['SCR-5', R, 'const k = cps(low) === 1 ? low : c;', 'const k = c;', 'scrub redact: upper case'],
  ['SCR-6', R, 'if (creds.some((c) => cps(sk(c)) < SHORT)) return null;', '', ['scrub redact: credential of SHORT-1 withholds', 'scrub redact: short password withholds']],
  ['SCR-7', R, 'if (!alnum(a > 0 ? text[a - 1] : undefined) && !alnum(text[b])) {', 'if (a >= 0 || (!alnum(a > 0 ? text[a - 1] : undefined) && !alnum(text[b]))) {', ['scrub redact: short segment only where it stands alone', 'scrub redact: short segment with a gap inside a word stays']],
  ['SCR-8', R, 'const bytes = p.at ? credBytes([p.user, p.pw]) : [];', 'const bytes: string[] = [];', ['scrub redact: basic auth F5 percent-encoded', 'scrub redact: basic auth latin-1 base64 split', 'scrub redact: basic auth base64url unpadded, split', 'scrub redact: base64 mixing both alphabets']],
  ['SCR-9', R, '(a) => quote(unquote(a)),', '', 'scrub redact: percent-encoded segment F2'],
  ['SCR-10', R, '(a) => [a, unquote(a)].map(html),', '', 'scrub redact: html-escaped query value F4'],
  ['SCR-11', R, '(a) => [unquote(a)],', '', 'scrub F1: a decoded quote in the path is redacted whole'],
  ['SCR-12', R, "rpartition(p.netloc, '@')[2] + p.path]", 'p.netloc + p.path]', 'scrub seal: seal: host and path without the user info'],
  ['SCR-13', R, '    if (!p.host) continue;\n', '', 'scrub seal: seal: a url with no host'],
  ['SCR-14', T, 'const x = seal(y);', 'const x = y;', 'stringify: the configured URL is sealed'],
  ['SCR-15', R, 'i = s.sk.indexOf(f, i + f.length);', 'i = -1;', 'scrub redact: key at start and end'],
  ['SCR-16', R, 'return Object.values(cfg as Record<string, unknown>).flatMap(rpcSecrets);', 'return [];', 'rpcSecrets: every URL'],
  ['SCR-17', R, 'export function redact(text: string, secrets: readonly string[]): string | null {', 'export function redact(text: string, secrets: readonly string[]): string | null {\n  if (text.length >= 0) return text;', [...cases('redact', (c) => c.expect !== c.text), ...WIRE]],
  ['SCR-18', R, 'return basic(hide(text, PATHS.map((e, n): Keys[number] =>', 'return MARK || basic(hide(text, PATHS.map((e, n): Keys[number] =>', cases('redact', (c) => c.expect !== MARK && c.expect !== null)],
  ['SCR-19', R, 'return none(keys) ? text : hide(text, keys);', 'return text;', cases('seal', (c) => c.expect !== c.text)],
  ['SCR-20', R, 'return none(keys) ? text : hide(text, keys);', 'return MARK;', cases('seal', (c) => c.expect !== MARK)],
  ['SCR-21', 'scripts/fixtures/scrub-vectors.json', '"short": 4', '"short": 5', "scrub: the short length and the mark are the fixture's"],
  ['SCR-22', 'scripts/fixtures/scrub-vectors.json', '"name": "fragment",\n   "layer": "redact",', '"name": "fragment",\n   "layer": "seal",', 'scrub: the fixture holds'],
  ['SCR-23', R, 'none(keys) ? (s) => s : (s) => hide(s, keys);', 'none(keys) ? (s) => `${s} ` : (s) => hide(s, keys);', 'stringify: without secrets the seal changes nothing'],
  ['SCR-24', R, ': (s) => hide(s, keys);', ": (s) => hide(s, [...keys, [false, ['/v2/'], []]]);", 'stringify: an answer without the URL comes back unchanged'],
  ['SCR-25', R, "if (typeof cfg === 'string') return cfg.trim() ? [cfg] : [];", "if (typeof cfg === 'string') return [];", ['rpcSecrets: one URL', 'rpcSecrets: every URL']],
  ['SCR-26', R, '.flatMap(rpcSecrets);\n  }\n  return [];', ".flatMap(rpcSecrets);\n  }\n  return ['undefined'];", 'rpcSecrets: no configuration, no secret'],
  ['SCR-27', S, 'SEAL = sealer(SECRETS);', '', 'secret: a successful answer that quotes the configured URL is sealed', 'properties'],
  ['SCR-28', R, 'if (creds.some((c) => cps(sk(c)) < SHORT)) return null;', 'if (creds.some((c) => cps(sk(c)) <= SHORT)) return null;', 'scrub redact: credential of SHORT is redacted'],
  ['SCR-29', R, 'for (const s of segs) if (cps(sk(s, e)) > 0 && cps(sk(s, e)) < SHORT) shorts[n]!.add(s);', '', 'scrub redact: short segment only where it stands alone'],
  ['SCR-30', R, '/^[A-Za-z0-9]$/.test(c)', '/^[A-Za-z0-9_]$/.test(c)', 'scrub redact: short segment next to an underscore'],
  ['SCR-31', R, '/^[\\s\\p{Cc}\\p{Cf}\\p{Cs}\\p{Default_Ignorable_Code_Point}]$/u', '/^[\\s\\p{Cc}\\p{Cf}\\p{Cs}]$/u', ['scrub redact: key split by U+2065', 'scrub seal: seal: url split by U+2065']],
  ['SCR-32', R, '/^[\\s\\p{Cc}\\p{Cf}\\p{Cs}\\p{Default_Ignorable_Code_Point}]$/u', '/^[\\s\\p{Cc}\\p{Cs}]$/u', ['scrub redact: key split by zero width space', 'scrub redact: key split by soft hyphen', 'scrub redact: short segment split by zero width space']],
  // F5 as the Hermes plugin's bp._redact (M210, M211, M212): base64url, unpadded, and every FORMS spelling
  ['SCR-33', R, "const basics = [...b64s, ...b64s.map((b) => b.replace(/\\+/g, '-').replace(/\\//g, '_'))];", 'const basics = [...b64s];', 'scrub redact: basic auth base64url unpadded, split'],
  ['SCR-34', R, "longsOf([...basics, ...basics.map((b) => b.replace(/=+$/, ''))], e)", 'longsOf(basics, e)', 'scrub redact: basic auth base64url unpadded, split'],
  ['SCR-35', R, "for (const k of longsOf([...basics, ...basics.map((b) => b.replace(/=+$/, ''))], e)) longs[n]!.add(k);", "for (const k of [...basics, ...basics.map((b) => b.replace(/=+$/, ''))]) longs[n]!.add(sk(k, e));", ['scrub redact: basic auth F5 percent-encoded', 'scrub redact: basic auth F5 JSON-escaped slash']],
  ['SCR-36', 'scripts/fixtures/scrub-vectors.json', '"_doc": "Shared redaction vectors:', '"_doc": "Shared redaction vectors;', "scrub: the fixture bytes are the Hermes plugin's (sha256)"],
  // an escaped ASCII letter or digit (%HH, \uHHHH, &#D;, &#xH;) is read as itself when text is compared (esc), as bp._skel (M259-M265); red on 9922ce4
  ['SCR-37', R, "if (escapes && (c === '%' || c === '\\\\' || c === '&')) {", 'if (escapes && i < 0) {', [...LE_PCT, ...LE_UNI, LE_HTML]],
  ['SCR-38', R, "if (s.startsWith('%', i)) {", 'if (false) {', LE_PCT],
  ['SCR-39', R, "} else if (s.startsWith('\\\\u', i)) {", '} else if (false) {', LE_UNI],
  ['SCR-40', R, "} else if (s.startsWith('&#', i)) {", '} else if (false) {', LE_HTML],
  ['SCR-41', R, "const HEX = '0123456789abcdefABCDEF';", "const HEX = '0123456789abcdef';", 'scrub redact: basic auth letters escaped without a scheme word'],
  ['SCR-42', R, "const hexa = s[i + 2] === 'x' || s[i + 2] === 'X';", 'const hexa = false;', LE_HTML],
  ['SCR-43', R, 'to.push(j);', 'to.push(i + c.length);', 'scrub redact: basic auth letters escaped without a scheme word'],
  // what the literal skeleton (gap and case only) finds is cut too, and escapes are read through gap characters (hide, esc), as bp._hide (M267-M270); cases red on ca1e1d9
  ['SCR-44', R, 'for (const [escapes, longs, shorts] of keys) {', 'for (const [escapes, longs, shorts] of keys.filter(([x]) => x)) {', ['scrub redact: key that starts with hex digits after a percent sign', 'scrub redact: key that starts with hex digits after a percent sign, upper case', 'scrub seal: seal: host that starts with hex digits after a percent sign']],
  ['SCR-45', R, '} else if (!gap(c)) {', '} else {', ['scrub redact: password letter escape split by an invisible character', 'scrub redact: password letter escapes with invisible characters inside, astral included', 'scrub redact: password letter escape split by a run of invisible characters']],
  ['SCR-46', R, 'if (x < b) {', 'if (false) {', ['scrub redact: bare key', 'scrub seal: seal: url without scheme']],
  ['SCR-47', R, 'if (x < b) {', 'if (x <= b) {', 'scrub redact: key written twice in a row'],
  // Basic credentials in every byte sequence a client sends, and the Authorization value whatever it holds (basic); cases red on 70f65f7
  ['SCR-48', R, "const latin1 = (s: string): string | null => (/^[\\x00-\\xff]*$/.test(s) ? s : null);", 'const latin1 = (s: string): string | null => null;', ['scrub redact: basic auth latin-1 base64 split', 'scrub redact: basic auth latin-1 base64 percent-encoded', ...WIRE_SPLIT]],
  ['SCR-49', R, 'known.users.some((u) => b.startsWith(`${u}:`))', 'false', 'scrub redact: base64 of the configured user with another password'],
  ['SCR-50', R, '(known.creds.has(b) || ', '(false || ', 'scrub redact: base64 mixing both alphabets'],
  ['SCR-51', R, '  for (const m of text.matchAll(AUTH)) spans.push(end(m));\n', '', ['scrub redact: bearer in an authorization header', 'scrub redact: bearer in a json', 'scrub redact: digest in a proxy']],
  ['SCR-52', R, "|${C})`, 'gi');", "|${C})`, 'g');", 'scrub redact: bearer in an authorization header, mixed case'],
  ['SCR-53', R, '([A-Za-z0-9+/_-]+=*)/gi;', '([A-Za-z0-9+/_-]+=*)/g;', 'scrub redact: basic token of a credential not configured, upper case'],
  ['SCR-54', R, 'unbase64(m[3]!)?.includes(\':\')', 'unbase64(m[3]!) !== null', 'scrub redact: basic and bearer as words are kept'],
  ['SCR-55', R, '(basic[ \\t]+)', '(basicx[ \\t]+)', 'scrub redact: basic token of a credential not configured'],
  ['SCR-56', R, '(${P}(?:[ \\t]*,[ \\t]*${P})*(?:${C})?|${C})', '(${C})', 'scrub redact: digest in a proxy'],
  ['SCR-57', R, 'const forms = [parts.map(unquote), parts, ', 'const forms = [parts.map(unquote), ', 'scrub redact: basic auth of the user info as written'],
  ['SCR-58', R, '...(enc.every((q) => q.length === 1) ? [enc.map((q) => q[0]!)] : [])', '', 'scrub redact: basic auth of the user info percent-encoded'],
  ['SCR-59', R, '${P})*(?:${C})?|', '${P})+(?:${C})?|', 'auth: auth-param: one quoted param'],
  ['SCR-60', R, ']+(?:[ \\t]+=[ \\t]*|=(?:[ \\t]+(?=\\\\?"))?)(?:', ']+=(?:', 'auth: auth-param: spaces around \'=\''],
  ['SCR-61', R, ']+(?:[ \\t]+=[ \\t]*|=(?:[ \\t]+(?=\\\\?"))?)(?:', ']+[ \\t]*=[ \\t]*(?:', 'auth: auth-param: control, a padded base64 token then a word'],
  ['SCR-62', R, '|\\\\"(?:[^"\\\\\\r\\n]|\\\\[^"\\r\\n])*\\\\"|', '|', 'auth: auth-param: JSON-escaped quotes'],
  ['SCR-63', R, '(?:"(?:[^"\\\\\\r\\n]|\\\\[^\\r\\n])*"|', '(?:"(?:[^"\\\\\\r\\n])*"|', 'auth: auth-param: quoted pair inside the value'],
  ['SCR-64', R, '${P})*(?:${C})?|${C})', '${P})*|${C})', 'auth: order: a Basic token runs into the header name, a token after the auth-param list'],
  ['SCR-65', R, '(?=[^ \\t\\r\\n=]))?', '(?=[^ \\t\\r\\n]))?', 'auth: auth-param: spaces around \'=\' and no scheme'],
  ['SCR-66', R, '(basic[ \\t]+)([A-Za-z0-9+/_-]+=*)/gi', '(basic[ \\t]+)([^ \\t\\r\\n]+)/gi', 'auth: basic: comma after the token'],
  ['SCR-67', R, '  let out = \'\';\n  for (const b of new TextEncoder().encode(s)) out += String.fromCharCode(b);\n  return out;\n', '  return String.fromCharCode(...new TextEncoder().encode(s));\n', 'long: a 150,000-character password is taken out'],
  ['SCR-68', R, '.map((s) => sk(s, e))]), basicSpans(text, known)), known);', '.map((s) => sk(s, e))])), known);', 'auth: order: a path segment is the header name'],
  ['SCR-69', R, 'return basic(hide(text, PATHS.map((e, n): Keys[number] =>', 'return ((t: string, k: Known) => (k ? t : t))(hide(text, PATHS.map((e, n): Keys[number] =>', ['auth: order: a cut piece glued before Basic', 'auth: basic: two Basic tokens with no gap']],
  // every auth vector check can go red (no redaction at all: the answer is the mark), and the fixture is pinned
  ['SCR-70', R, 'return basic(hide(text, PATHS.map((e, n): Keys[number] =>', 'return MARK || basic(hide(text, PATHS.map((e, n): Keys[number] =>', ["auth: auth-param: tab and space around '=' then compact params", "auth: auth-param: a list, then a token with no '='", "auth: auth-param: control, token holding '=' and ','", "auth: auth-param: control, compact list", "auth: auth-param: a space after '=' before a quote", "auth: basic: period after the token", "auth: basic: parenthesis after the token", "auth: basic: parenthesis after the token, unrelated URL configured", "auth: basic: percent-encoded padding", "auth: basic: control, words and a realm", "auth: order: the user is the header name", "auth: order: the known user with a longer password, its base64 prefix configured"]],
  ['SCR-71', 'scripts/fixtures/auth-vectors.json', '"mark": "[redacted]",', '"mark": "[redacted] ",', ["auth: the fixture bytes are the SDK's and the Hermes plugin's (sha256)", "auth: the fixture holds 24 cases and the mark"]],
];

// verify_calldata (src/verify.ts, the tool in src/server.ts, the Hermes-judged fixture): one mutant per rule.
const V = 'src/verify.ts';
const VV = (...names) => names.map((n) => `verify vector: ${n}`);
const ACCEPT = VV('plain swapExactIn on Base', 'Base Builder Code suffix, once', 'plain swapExactIn on Optimism', 'to is the Router in lower case',
  'value 0x0', 'recipient asked in checksum case', 'userMinOut equal to the minimum', 'userMinOut above the minimum', 'minimum 0 asked, 1 encoded',
  'deadline now + 1', 'deadline now + 3600', 'exact deadline asked, equal', 'two hops that chain');
const VC = [
  ['VC-1', V, 'if (tx.to.toLowerCase() !== router.toLowerCase())', 'if (false)', VV('to is not the Router')],
  ['VC-2', V, 'tx.to.toLowerCase() !== router.toLowerCase()', 'tx.to !== router', VV('to is the Router in lower case')],
  ['VC-3', V, "if (BigInt(tx.value ?? '0') !== 0n)", 'if (false)', VV('value 1 wei')],
  ['VC-4', V, "BigInt(tx.value ?? '0') !== 0n", "(tx.value ?? '0') !== '0'", VV('value 0x0')],
  ['VC-5', V, 'const tagged = chainId === 8453 &&', 'const tagged = false &&', VV('Base Builder Code suffix, once')],
  ['VC-6', V, 'chainId === 8453 && data.length', 'data.length', VV('Base Builder Code suffix on Optimism')],
  ['VC-7', V, 'if (tagged) data = data.slice(', 'if (tagged) while (data.endsWith(BASE_BUILDER_SUFFIX.slice(2))) data = data.slice(', VV('Base Builder Code suffix, twice')],
  ['VC-8', V, 'if (encodeSwapExactIn(d.route', 'if (false && encodeSwapExactIn(d.route', VV('one trailing byte', 'one trailing zero word', 'a dirty recipient word')],
  ['VC-9', V, 'if (data.slice(0, 10) !== SWAP_EXACT_IN) throw', 'if (false) throw', VV('another selector')],
  ['VC-10', V, 'throw early(`calldata does not decode as swapExactIn: ${', 'throw e; (`calldata does not decode as swapExactIn: ${', VV('truncated by one byte')],
  ['VC-11', V, 'if (d.amountIn !== want.amountIn) bad.push', 'if (false) bad.push', VV('amountIn one above', 'amountIn one below', 'amountIn and recipient both wrong')],
  ['VC-12', V, 'd.amountIn !== want.amountIn', 'd.amountIn > want.amountIn', VV('amountIn one below')],
  ['VC-13', V, 'if (d.recipient.toLowerCase() !== want.recipient.toLowerCase()) bad.push', 'if (false) bad.push', VV('recipient another address', 'amountIn and recipient both wrong')],
  ['VC-14', V, 'd.recipient.toLowerCase() !== want.recipient.toLowerCase()', 'd.recipient !== want.recipient', VV('plain swapExactIn on Base')],
  ['VC-15', V, 'else if (ZERO.test(d.recipient)) bad.push', 'else if (false) bad.push', VV('recipient the zero address, asked and encoded')],
  ['VC-16', V, 'want.minOut > 1n ? want.minOut : 1n', 'want.minOut', VV('minimum 0 asked, 0 encoded')],
  ['VC-17', V, 'if (d.userMinOut < floor)', 'if (d.userMinOut + 1n < floor)', VV('userMinOut one below the minimum')],
  ['VC-18', V, 'if (d.userMinOut < floor)', 'if (d.userMinOut <= floor)', VV('userMinOut equal to the minimum')],
  ['VC-19', V, 'if (want.deadline !== undefined && d.deadline !== want.deadline)', 'if (false)', VV('exact deadline asked, one off')],
  ['VC-20', V, 'if (!(now < d.deadline &&', 'if (!(now <= d.deadline &&', VV('deadline now')],
  ['VC-21', V, 'd.deadline <= now + MAX_DEADLINE_SEC))', 'd.deadline < now + MAX_DEADLINE_SEC))', VV('deadline now + 3600')],
  ['VC-22', V, 'export const MAX_DEADLINE_SEC = 3600n;', 'export const MAX_DEADLINE_SEC = 3601n;', VV('deadline now + 3601')],
  ['VC-23', V, 'if (!(now < d.deadline &&', 'if (!(now + 1n < d.deadline &&', VV('deadline now + 1')],
  ['VC-24', V, 'if (!routeIsConsistent(d.route, want.tokenIn as Hex, want.tokenOut as Hex)) bad.push', 'if (false) bad.push',
    VV('route starts in another token', 'route ends in another token', 'two hops that do not chain', 'no hops', 'a hop with no legs')],
  ['VC-25', V, 'if (bad.length) throw refuse(', 'if (bad.length || true) throw refuse(', [...ACCEPT, 'verify stdio: fresh calldata to the Base Router is accepted']],
  ['VC-26', S, "'verify_calldata',", "'verify_calldata_x',", ['verify stdio: the tool is listed, read-only', 'verify stdio: fresh calldata to the Base Router is accepted']],
  ['VC-27', S, 'verifyCalldata(chainId, contracts.router,', 'verifyCalldata(chainId, a.to,', ['verify stdio: the Router comes from the registry, not from the transaction']],
  ['VC-28', S, 'client.resolveDeployment({ chain: chainId, version: a.version })', 'client.resolveDeployment({ chain: chainId })', ['verify stdio: the version selects the deployment']],
  ['VC-29', S, 'BigInt(Math.floor(Date.now() / 1000)));', 'BigInt(Math.floor(Date.now() / 1000)) - 600n);', ['verify stdio: an expired deadline is refused against the clock']],
  ['VC-30', S, "z.string().regex(/^\\d+$/, 'expected an integer string in base units')", 'z.string()', ['verify stdio: the schema names a malformed amount']],
  ['VC-31', S, "z.string().regex(/^0x(?:[0-9a-fA-F]{2})+$/, 'expected 0x-prefixed hex bytes')", 'z.string()', ['verify stdio: the schema names malformed data']],
  ['VC-32', S, "z.string().regex(/^(?:0x[0-9a-fA-F]+|\\d+)$/, 'expected a decimal or 0x hex integer')", 'z.string()', ['verify stdio: the schema names a malformed value']],
  ['VC-33', 'scripts/fixtures/verify-vectors.json', '"baseBuilderSuffix": "0x6263', '"baseBuilderSuffix": "0x6363',
    ['verify fixture sha256', 'verify: the Base Builder Code suffix is the same bytes in the SDK and in Hermes']],
  ['VC-34', V, 'const early = (why: string) => (bad.length ?', 'const early = (why: string) => (false ?',
    ['verify early refusal: another selector', 'verify early refusal: truncated by one byte', 'verify early refusal: one trailing byte', 'verify stdio: a refusal by selector also names']],
];

// get_token_info look-alike (uid 8031): the reading is the SDK's, so the mutants are on the wiring
// (what is read, where it lands, how the two verdicts join) and on the pinned fixture.
const LAF = 'scripts/fixtures/lookalike-vectors.json';
const LAC = JSON.parse(readFileSync(LAF, 'utf8')).cases;
const LS = (...names) => names.map((n) => `lookalike stdio symbol: ${n}`);
const LN = (...names) => names.map((n) => `lookalike stdio name: ${n}`);
const LSUS = LAC.filter((c) => c.report.suspicious).map((c) => c.name);
const LPLAIN = LAC.filter((c) => !c.report.suspicious).map((c) => c.name);
const LHIDDEN = ['a zero-width space inside', 'a tag character inside', 'a right-to-left override at the end', 'a soft hyphen inside', 'a control character at the start'];
const LA = [
  ['LA-1', S, 'return { ...info, lookalike: { suspicious: symbol.suspicious || name.suspicious, symbol, name } };', 'return info;',
    [...LS(...LAC.map((c) => c.name)), ...LN(...LAC.map((c) => c.name))]],
  ['LA-2', S, 'suspicious: symbol.suspicious || name.suspicious,', 'suspicious: name.suspicious,', LS(...LSUS)],
  ['LA-3', S, 'suspicious: symbol.suspicious || name.suspicious,', 'suspicious: symbol.suspicious,', LN(...LSUS)],
  ['LA-4', S, 'suspicious: symbol.suspicious || name.suspicious,', 'suspicious: true,', [...LS(...LPLAIN), ...LN(...LPLAIN)]],
  // read on the cleaned text (what stringify shows): the hidden characters are gone before the reading
  ['LA-5', S, 'const symbol = lookalike(info.symbol);', 'const symbol = lookalike(tokenText(info.symbol));', LS(...LHIDDEN)],
  ['LA-6', S, 'const name = lookalike(info.name);', 'const name = lookalike(info.symbol);', LN(...LSUS)],
  // one recorded report changed and the pin left alone: the pin and the parity check both see it
  ['LA-7', LAF, '"skeleton": "WRAPPEDETHER"', '"skeleton": "WRAPPEDETHEP"', ['lookalike fixture sha256', 'lookalike: the installed SDK gives every fixture report']],
];

// The BZPX launch notice (src/notice.ts, scripts/test-notice.mjs): the text, the expiry, and each
// place the server says it. Goes with src/notice.ts after 19 Dec 2026.
const NT = 'src/notice.ts';
const ATSTART = "(noticeAtStart ? ` ${LAUNCH_NOTICE_SHORT}` : '')";
const BESIDE = 'run(() => client.deployments(), noticeField)';
const PRODUCER = 'client.deployments(), noticeField)';
const REFUSAL = 'e instanceof BzpxRefusal ? noticeField() : {}';
const LNM = [
  ['LN-1', NT, 'at launch on', 'soon on', 'notice text: LAUNCH_NOTICE word for word'],
  ['LN-2', NT, '18 December 2026; any', '18 December 2026, at noon; any', 'notice text: LAUNCH_NOTICE_SHORT word for word'],
  ['LN-3', NT, "'BZPX, the", "'BZPX — the", 'notice text: printable ASCII only'],
  ['LN-4', NT, 'https://blazephoenix.xyz;', 'https://blazephoenix.xyz/bzpx;', 'notice text: the only URLs are the two channels'],
  ['LN-5', NT, 'the BlazePhoenix token,', 'the BlazePhoenix token, priced in ETH,', 'notice text: no price, pair, hour, promise or licence word'],
  ['LN-6', NT, 'Date.UTC(2026, 11, 19)', 'Date.UTC(2026, 11, 20)', 'notice clock: the expiry is 19 Dec 2026 00:00 UTC'],
  ['LN-7', NT, 'now < LAUNCH_NOTICE_EXPIRES_AT;', 'now < LAUNCH_NOTICE_EXPIRES_AT - 1;', 'notice clock: present one millisecond before the expiry'],
  ['LN-8', NT, 'now < LAUNCH_NOTICE_EXPIRES_AT;', 'now <= LAUNCH_NOTICE_EXPIRES_AT;', 'notice clock: absent at the expiry instant and after'],
  ['LN-9', NT, '{ notice: LAUNCH_NOTICE } : {});', '{ notice: LAUNCH_NOTICE } : { notice: undefined });', 'notice clock: after the expiry the key is absent'],
  // a default that is not the clock: each producer on its own
  ['LN-10', NT, '(now: number = Date.now()): boolean', '(now: number = 0): boolean', 'notice clock: with no argument the answer follows Date.now()'],
  ['LN-11', NT, '(now: number = Date.now()): { notice?: string }', '(now: number = 0): { notice?: string }', 'notice clock: with no argument the answer follows Date.now()'],
  ['LN-12', S, 'const noticeAtStart = launchNoticeActive();', 'const noticeAtStart = !launchNoticeActive();', 'notice stdio: on the real clock the server says what the date says'],
  ['LN-13', S, '{ instructions: LAUNCH_NOTICE } : undefined', '{ instructions: LAUNCH_NOTICE_SHORT } : undefined', 'notice initialize: the instructions are the notice before the expiry'],
  ['LN-14', S, 'noticeAtStart ? { instructions: LAUNCH_NOTICE } : undefined', '{ instructions: LAUNCH_NOTICE }', 'notice initialize: no instructions from the expiry on'],
  ['LN-15', S, ATSTART, "(noticeAtStart && false ? ` ${LAUNCH_NOTICE_SHORT}` : '')", 'notice tools/list: find_token ends with the short notice before the expiry'],
  ['LN-16', S, ATSTART, '` ${LAUNCH_NOTICE_SHORT}`', 'notice tools/list: find_token reads as it did from the expiry on'],
  // the sentence on a second tool
  ['LN-17', S, "per chain and protocol version.',", "per chain and protocol version.' + " + ATSTART + ',', 'notice tools/list: every other name, description and schema is the same on both sides'],
  ['LN-18', S, BESIDE, 'run(() => client.deployments())', 'notice get_deployments: the notice sits beside the result before the expiry'],
  ['LN-19', S, PRODUCER, 'client.deployments(), () => ({ notice: LAUNCH_NOTICE }))', 'notice get_deployments: { ok, result } alone from the expiry on'],
  // the notice inside the registry answer, as well as beside it
  ['LN-20', S, BESIDE, 'run(async () => ({ ...(await client.deployments()), ...noticeField() }), noticeField)', 'notice get_deployments: the result is the same on both sides'],
  // decided once, when the process starts
  ['LN-21', S, PRODUCER, 'client.deployments(), () => (noticeAtStart ? { notice: LAUNCH_NOTICE } : {}))', 'notice get_deployments: the clock is read on each call'],
  ['LN-22', S, REFUSAL, '{}', 'notice BZPX refusal: the envelope carries the notice byte for byte before the expiry'],
  // the notice treated like the text of an error: its URLs reduced to their hosts
  ['LN-23', S, '400), ...extra }', '400), ...(extra.notice ? { notice: scrubUrls(extra.notice) } : {}) }',
    ['notice BZPX refusal: the envelope carries the notice byte for byte before the expiry', 'notice BZPX refusal: with an RPC configured the notice is still byte for byte']],
  ['LN-24', S, '400), ...extra }', "400) + (extra.notice ?? ''), ...extra }", 'notice BZPX refusal: code and error are the same on both sides'],
  ['LN-25', S, REFUSAL, 'e instanceof BzpxRefusal ? { notice: LAUNCH_NOTICE } : {}', 'notice BZPX refusal: { ok, code, error } alone from the expiry on'],
  ['LN-26', S, REFUSAL, 'noticeField()', ['notice other errors: no other error carries the notice', 'notice quote tools: get_quote, build_swap and simulate_swap answer the same bytes on both sides']],
  // keyed on the code instead of the refusal: a missing amount is bad_request too
  ['LN-27', S, REFUSAL, "err.code === 'bad_request' ? noticeField() : {}", 'notice other errors: no other error carries the notice'],
  ['LN-28', S, 'notice: () => Notice = () => ({})', 'notice: () => Notice = noticeField', 'notice other answers: a tool other than get_deployments answers { ok, result } alone'],
  // find_token asks no index for BZPX, and the ticker is judged on visible token text
  ['LN-29', S, '      refuseBzpx({ query: a.query });\n', '', 'notice BZPX refusal: the envelope carries the notice byte for byte before the expiry'],
  ['LN-30', S, "tokenText(ref).toUpperCase() === 'BZPX'", "ref.trim().toUpperCase() === 'BZPX'", 'notice BZPX refusal: the envelope carries the notice byte for byte before the expiry'],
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
  ['MGD-12', MG, 'new Set(selected' + '.map((m) => (named', 'new Set(picked.map((m) => (named', 'a shard measures completeness on every suite of the selection'],
  ['MGD-13', MG, 'if (named.length && ' + 'only.length) {', 'if (false) {', 'a catalogue name next to a number is refused'],
  ['MGD-14', MG, 'if (named.length && ' + 'only.length) {', 'if (named.length && args.length > 1) {', 'a catalogue name with a shard is still accepted'],
];

const SUITES = {
  properties: ['node', 'scripts/test-properties.mjs'],
  'third-party': ['node', 'scripts/test-thirdparty.mjs'],
  scrub: ['node', 'scripts/test-scrub.mjs'],
  verify: ['node', 'scripts/test-verify.mjs'],
  lookalike: ['node', 'scripts/test-lookalike.mjs'],
  notice: ['node', 'scripts/test-notice.mjs'],
  'mutants-guard': ['node', 'scripts/test-mutants-guard.mjs'],
};
const ALL = [
  ...M.map(([file, old, neu, tests, opt], i) => ({ id: `ATQ-periferia-${i + 1}`, n: i + 1, file, old, neu, tests, opt, suite: 'properties' })),
  ...TPM.map(([id, file, old, neu, tests]) => ({ id, file, old, neu, tests, suite: 'third-party' })),
  ...SCR.map(([id, file, old, neu, tests, suite = 'scrub']) => ({ id, file, old, neu, tests, suite, scr: true })),
  ...VC.map(([id, file, old, neu, tests]) => ({ id, file, old, neu, tests, suite: 'verify' })),
  ...LA.map(([id, file, old, neu, tests]) => ({ id, file, old, neu, tests, suite: 'lookalike' })),
  ...LNM.map(([id, file, old, neu, tests]) => ({ id, file, old, neu, tests, suite: 'notice' })),
  ...MGD.map(([id, file, old, neu, tests]) => ({ id, file, old, neu, tests, suite: 'mutants-guard' })),
];
// A named catalogue runs alone; every other argument must be the number of an ATQ-periferia mutant.
// Anything else is refused, and so is a run that picks no mutant: `0 mutants` and exit 0 is a green
// that proves nothing (a catalogue name dropped in a merge would read as Number('xx') = NaN).
const NAMED = {
  tp: (m) => m.suite === 'third-party',
  scr: (m) => m.scr,
  vc: (m) => m.suite === 'verify',
  la: (m) => m.suite === 'lookalike',
  ln: (m) => m.suite === 'notice',
  mg: (m) => m.suite === 'mutants-guard',
};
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
// A name picks its catalogue and ignores the numbers, while the numbers turn the completeness checks off:
// `scr 7` would run SCR-* without them. Names or numbers, never both; a shard goes with either.
if (named.length && only.length) { console.error(`mixed selection: ${rest.join(' ')} (a catalogue name runs alone: give names or ATQ-periferia numbers, not both)`); process.exit(2); }
const selected = ALL.filter((m) => (named.length ? named.some((k) => NAMED[k](m)) : only.length ? only.includes(m.n) : true));
const picked = shard ? selected.filter((m, i) => i % shard.n === shard.k - 1) : selected;
if (!picked.length) { console.error('no mutant picked: a run of 0 mutants proves nothing'); process.exit(2); }
// `scr` measures completeness on scripts/test-scrub.mjs only: its stdio checks sit in the
// properties suite, whose other checks belong to the ATQ-periferia catalogue.
// A shard measures completeness like the whole selection: every suite of the selection, and the checks
// paired with another shard's mutants are credited (that shard fails if one of them lives). A measured
// mutant may live and pass, so its checks are never credited: a shard fails closed, never open.
const used = [...new Set(selected.map((m) => (named.includes('scr') && m.scr ? 'scrub' : m.suite)))];
const credited = selected.filter((m) => !picked.includes(m) && !m.opt?.measure);
const logDir = process.env.MUTANT_LOG_DIR;
if (logDir) mkdirSync(logDir, { recursive: true });
const rows = [];
const dead = new Set(credited.flatMap((m) => [m.tests].flat()));   // paired name prefixes with a killed mutant
const build = () => spawnSync(BUILD[0], BUILD.slice(1), { encoding: 'utf8', timeout: 180_000 });
const suite = (name) => spawnSync(SUITES[name][0], SUITES[name].slice(1), { encoding: 'utf8', timeout: 180_000 });
const summary = (name, failed = '\\d+') => new RegExp(`^${name}: \\d+ passed, ${failed} failed$`, 'm');
if (build().status !== 0) { console.error('the clean source does not build'); process.exit(2); }
// Completeness is measured on a full run (no args), on a named catalogue, and on a shard of those; a run by number skips it.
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
        if (logDir) writeFileSync(`${logDir}/${id}.log`, `MUTANT ${id} in ${file}\n--- ${old}\n+++ ${neu}\npaired: ${names.join(' | ')}\n\n${text}`);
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
