// xray_token: the token X-Ray of @blazephoenix/sdk/xray, run through the user's own RPC.
//
// The SDK produces the measurement and the verdict (one producer). This module only (1) carries the
// SDK's JSON-RPC requests to the user's node and hands back each reply in the shape the SDK classifies
// (a result, a JSON-RPC error, an HTTP status, or a transport failure), and (2) presents the report:
// what was measured, under which conditions, and what was not measured and why. It never says a token
// is fine: MEASURED means nothing failed among what was measured, under the stated conditions.
import { randomBytes } from 'node:crypto';
import { runXray, XrayError, type Rpc, type Transport, type XrayReport } from '@blazephoenix/sdk/xray';
import { getAddress } from 'viem';
import { scrubUrls, tokenText } from './text.js';

export type ShownVerdict = 'CONDEMN' | 'WARN' | 'NOT_MEASURED' | 'MEASURED';
export type XrayArgs = { chainId: number; token: string; amountIn: bigint; maxTaxBps: number };
type Reply = { jsonrpc: '2.0'; id: 1; result: unknown } | { jsonrpc: '2.0'; id: 1; error: unknown } | { httpStatus: number; body?: unknown } | { transportError: string };

/** A failed request, in the shape the SDK classifies. viem keeps the node's JSON-RPC error (code,
 *  message, data) on its RpcRequestError, and the HTTP status on it or on its HttpRequestError. */
export function replyOf(err: unknown): Reply {
  let rpc: { code: number; message: string; data?: unknown } | undefined;
  let status: number | undefined;
  const seen = new Set<unknown>();
  for (let e = err as any; e && typeof e === 'object' && !seen.has(e); e = e.cause) {
    seen.add(e);
    if (status === undefined && Number.isInteger(e.status)) status = e.status;
    if (e.name === 'RpcRequestError' && Number.isSafeInteger(e.code)) {
      rpc = { code: e.code, message: typeof e.details === 'string' ? e.details : '' };
      if (e.data !== undefined) rpc.data = e.data;
    }
  }
  if (rpc && status !== undefined && (status < 200 || status >= 300)) return { httpStatus: status, body: { jsonrpc: '2.0', id: 1, error: rpc } };
  if (rpc) return { jsonrpc: '2.0', id: 1, error: rpc };
  if (status !== undefined) return { httpStatus: status };
  return { transportError: 'the request did not complete' };
}

/** The SDK's batch, one request at a time over the user's node; every request gets one reply. */
export function transportOver(request: (req: Rpc) => Promise<unknown>): Transport {
  return (batch) => Promise.all(batch.map((req) =>
    request(req).then((result): Reply => ({ jsonrpc: '2.0', id: 1, result }), replyOf)));
}

/** A node that failed before the run (its first eth_chainId, for example a 429): every request of the
 *  run gets that failure as its reply, so the SDK classifies it (provider unavailable: NOT_MEASURED). */
export function failedTransport(err: unknown): Transport {
  const reply = replyOf(err);
  return async (batch) => batch.map(() => reply);
}

/** No simulation reaches these, on any tier, and the deployment the X-Ray measures through. */
const NEVER = [
  'future owner actions (a blacklist after the purchase, a fee change, a pause, an upgrade, a liquidity withdrawal) cannot be simulated',
  'other amounts than amountIn, other blocks than the pinned one, and your own address were not measured',
  'the X-Ray buys and sells through the BlazePhoenix 1.0.0 Router and Quoter on every chain; other deployments were not measured, and the BLAZEPHOENIX_VERSION pin does not apply to xray_token',
];

const MEANING: Record<ShownVerdict, string> = {
  CONDEMN: 'a measurement failed: a sell reverted or delivered nothing, a transfer to the pair reverted, or a measured tax reached maxTaxBps',
  WARN: 'something failed or was not measured; read the instruments and notMeasured',
  NOT_MEASURED: 'nothing was measured; this is a fact about the node or the route, not about the token',
  MEASURED: 'nothing failed among what was measured, under these conditions; what was not measured is listed in notMeasured',
};

/** The verdict shown. MEASURED only when the SDK says MEASURED and every instrument is MEASURED
 *  (a second, independent predicate: it can only lower the verdict). WARN with nothing measured is NOT_MEASURED. */
export function shownVerdict(r: Pick<XrayReport, 'verdict' | 'instruments'>): ShownVerdict {
  const all = (s: string) => r.instruments.length > 0 && r.instruments.every((i) => i.status === s);
  if (r.verdict === 'CONDEMN') return 'CONDEMN';
  if (r.verdict === 'MEASURED' && all('MEASURED')) return 'MEASURED';
  if (all('NOT_MEASURED')) return 'NOT_MEASURED';
  return 'WARN';
}

/** Every bigint as a decimal string, at any depth. */
const plain = (x: unknown): unknown => typeof x === 'bigint' ? x.toString()
  : Array.isArray(x) ? x.map(plain)
    : x !== null && typeof x === 'object' ? Object.fromEntries(Object.entries(x).map(([k, v]) => [k, plain(v)])) : x;

export function present(r: XrayReport, a: XrayArgs) {
  const verdict = shownVerdict(r);
  const sim = r.instruments.find((i) => i.name === 'sim');
  const c = (sim ?? r.instruments[0])?.conditions;
  const measuredAt = `measured at block ${r.block.number} (${r.block.hash}) on chain ${r.chainId}${r.rung ? `, tier ${r.rung}` : ''}, `
    + `buying with ${r.amountIn} wei${c?.sender ? ` from ${c.sender}` : ''}${c && c.blocksLater > 0 ? `, the sell ${c.blocksLater} blocks later` : ''}`
    + `${c?.gasPrice !== null && c?.gasPrice !== undefined ? `, gas price ${c.gasPrice} wei` : ''}`;
  const notMeasured: { what: string; why: string }[] = [];
  // roundTripLossBps is retired in the SDK (always null since the round-trip guard left): not shown, never "not measured".
  const shown = (v: Record<string, unknown>) => Object.fromEntries(Object.entries(v ?? {}).filter(([k]) => k !== 'roundTripLossBps'));
  for (const i of r.instruments) if (i.status === 'NOT_MEASURED') notMeasured.push({ what: i.name, why: i.reason });
  if (sim && sim.status !== 'NOT_MEASURED') {
    for (const [k, v] of Object.entries(shown(sim.values))) if (v === null) notMeasured.push({ what: k, why: 'not measured in this run' });
    for (const n of (sim.values.notes as string[] | undefined) ?? []) notMeasured.push({ what: 'sim', why: n });
  }
  // The tier's limits and the classes it cannot cover come from the SDK report (one producer).
  if (r.uncovered && r.uncovered.length > 0) notMeasured.push({ what: 'tier uncovered', why: `classes not covered at tier ${r.rung}: ${r.uncovered.join(', ')}` });
  for (const l of r.limits) notMeasured.push({ what: 'tier limit', why: `tier ${r.rung}: ${l}` });
  for (const l of NEVER) notMeasured.push({ what: 'any tier', why: l });
  return plain({
    verdict,
    meaning: MEANING[verdict],
    sdkVerdict: r.verdict,
    chainId: r.chainId,
    token: r.target,
    amountIn: r.amountIn,
    maxTaxBps: a.maxTaxBps,
    block: r.block,
    tier: r.rung,
    measuredAt,
    legs: r.legs,
    instruments: r.instruments.map((i) => ({ instrument: i.name, status: i.status, reason: i.reason, values: shown(i.values), conditions: i.conditions })),
    uncovered: r.uncovered,
    limits: r.limits,
    notMeasured,
    text: r.text,
  }) as Record<string, unknown>;
}

/** A run that could not pin a block or read the deployment (a rate limit, a node that is down, a
 *  codehash that differs from the pin) measured nothing: NOT_MEASURED, with the reason. */
function notMeasuredRun(a: XrayArgs, why: string) {
  return plain({
    verdict: 'NOT_MEASURED' as ShownVerdict,
    meaning: MEANING.NOT_MEASURED,
    sdkVerdict: null,
    chainId: a.chainId,
    token: a.token,
    amountIn: a.amountIn,
    maxTaxBps: a.maxTaxBps,
    block: null,
    tier: null,
    measuredAt: null,
    instruments: [],
    uncovered: null,
    limits: [],
    notMeasured: [{ what: 'everything', why }, ...NEVER.map((l) => ({ what: 'any tier', why: l }))],
  }) as Record<string, unknown>;
}

/** The X-Ray actors: X buys, sells and transfers; Y receives the transfer. */
export type Actors = () => { X?: string; Y?: string };
const fresh = () => getAddress(`0x${randomBytes(20).toString('hex')}`);
/** Fresh random X and Y on every call, so the sender is not a function of the input. */
export const randomActors: Actors = () => ({ X: fresh(), Y: fresh() });

const FIXED_ACTORS = 'BLAZEPHOENIX_XRAY_TEST_ACTORS';
/** The actors xray_token runs with: fresh random ones on every call, unless the test-only variable
 *  BLAZEPHOENIX_XRAY_TEST_ACTORS (`<X>,<Y>`) fixes them for the replayed node transcripts of
 *  scripts/test-xray.mjs. Guarantee: fixed X-Ray actors are honoured only under NODE_ENV=test; without
 *  it, or with a malformed value, the variable is ignored. */
export function actorsFrom(env: Record<string, string | undefined>): Actors {
  const fixed = (env[FIXED_ACTORS] ?? '').split(',');
  if (env.NODE_ENV === 'test' && fixed.length === 2 && fixed.every((x) => /^0x[0-9a-fA-F]{40}$/.test(x))) {
    const [X, Y] = fixed;
    return () => ({ X, Y });
  }
  return randomActors;
}

export async function xrayToken(transport: Transport, a: XrayArgs, actors: Actors = randomActors) {
  let r: XrayReport;
  try {
    r = await runXray(transport, { chainId: a.chainId, token: a.token, amountIn: a.amountIn, maxTaxBps: a.maxTaxBps, ...actors() });
  } catch (e) {
    if (e instanceof XrayError && e.code === 'bad_input') {
      throw Object.assign(new Error(`X-Ray input refused: ${e.message.replace(/^bad_input: /, '')}`), { code: 'bad_request' });
    }
    return notMeasuredRun(a, `the run stopped before any measurement: ${tokenText(scrubUrls(String((e as Error)?.message ?? e)), 300)}`);
  }
  return present(r, a);
}
