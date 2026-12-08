// Optional third-party signals (third_party_signals). Two independent teams answer about a token
// address: Proof of Stock (is it on the issuer's list, or does it imitate a listed token) and
// StockGuard (its read-only NAV reference). They are read apart from every other tool: no quote,
// build or simulation calls this file, and nothing here changes a quote or the Phoenix Check.
//
// What leaves this server: Proof of Stock receives the chain and the token address; StockGuard
// receives no token address (the whole public board is read and filtered here). Both see the IP
// address of the machine running this server, as any HTTP request shows it. Never a
// wallet, an amount, a side, an RPC URL or a key. The request carries one header, a User-Agent
// naming BlazePhoenix (USER_AGENT, nothing about the caller), and no body.
// A provider that fails, answers anything but 200 with JSON of the expected form, or does not
// answer within the timeout (headers and body together) reads `unavailable`, for its own signal
// only. Nothing is cached: each call asks again.

import { STOCKGUARD_ROLE, STOCKGUARD_SOURCE, THIRD_PARTY_LABEL, THIRD_PARTY_NOTE, tokenText } from './text.js';

type FetchLike = (url: string, init: { signal: AbortSignal; headers: Record<string, string>; redirect: 'error' }) => Promise<{
  status: number;
  text(): Promise<string>;
  /** A WHATWG stream (a native fetch) is read in chunks and dropped past the cap; any other body
   *  (none, or a Node Readable) leaves the answer to text(), checked against the cap once read. */
  body?: unknown;
}>;

/** The largest answer read, in characters: the same cap as the SDK's. Past it the answer is
 *  `unavailable`, however fast the provider sends it. */
export const MAX_BODY_CHARS = 2_000_000;

/** The only header sent to either provider. The version is kept equal to package.json by the tests. */
export const USER_AGENT = 'BlazePhoenix/1.5.0 (mcp)';

export interface ThirdPartyInput { chainId: number; address: string }
export interface ThirdPartyOptions {
  /** Defaults to the global fetch, read at call time. */
  fetch?: FetchLike;
  /** Per provider, covering headers and body. Default 4000. */
  timeoutMs?: number;
}

export type IssuerStatus = 'listed' | 'not_listed' | 'impostor' | 'unavailable' | 'unsupported_chain';
export type NavStatus = 'ok' | 'stale' | 'market_closed' | 'no_nav' | 'unavailable' | 'unsupported_chain';

export interface IssuerSignal {
  label: string;
  note: string;
  provider: 'Proof of Stock';
  url: 'https://proofofstock.com';
  chain: string | null;
  status: IssuerStatus;
  headline: string;
  issuer: string | null;
  symbol: string | null;
  imitatesSymbol: string | null;
  listedAddress: string | null;
  checkedAt: string | null;
}

export interface NavSignal {
  label: string;
  note: string;
  provider: 'StockGuard';
  url: 'https://stockguard.dev';
  role: string;
  source: string;
  status: NavStatus;
  symbol: string | null;
  navUsd: number | null;
  dexUsd: number | null;
  premiumBps: number | null;
  basisUnverified: boolean | null;
  checkedAt: string | null;
}

const ADDRESS = /^0x[0-9a-fA-F]{40}$/;
const STOCKGUARD_BOARD = 'https://stockguard.dev/api/board?client=blazephoenix';
const STOCKGUARD_CHAIN = 8453;
const ISSUER_CHAINS: Record<number, { chain: string; issuer: string }> = {
  8453: { chain: 'base', issuer: 'Coinbase' },
  4663: { chain: 'robinhood', issuer: 'Robinhood' },
};
// Proof of Stock's impostor kinds that name a listed token; a weak look-alike is not an impostor.
const IMPOSTOR_KINDS = new Set(['registry_symbol', 'issuer_name_suffix', 'registry_name']);

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const text = (v: unknown): string | null => (typeof v === 'string' && v !== '' ? tokenText(v) : null);
const iso = (ms: unknown): string | null => {
  if (!finite(ms)) return null;
  const d = new Date(ms);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
};

/** GET `url` and parse its JSON. Throws on anything but status 200 with a parseable body, on a
 *  body past MAX_BODY_CHARS, or when headers and body together take longer than the timeout. */
async function getJson(url: string, o: ThirdPartyOptions): Promise<unknown> {
  const f = o.fetch ?? ((globalThis as { fetch?: unknown }).fetch as FetchLike);
  const ms = finite(o.timeoutMs) && o.timeoutMs > 0 ? o.timeoutMs : 4000;
  const ctl = new AbortController();
  type Chunks = { read(): Promise<{ done: boolean; value?: Uint8Array }>; cancel(): Promise<void> };
  // Held here so the deadline can cancel it: an injected fetch may not tie its body to the signal.
  let reader: Chunks | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      ctl.abort();
      reader?.cancel().catch(() => {});
      reject(new Error('timeout'));
    }, ms);
  });
  try {
    return await Promise.race([
      (async () => {
        // A redirect is refused, not followed: the answer comes from the exact URL asked or not at all.
        const res = await f(url, { signal: ctl.signal, headers: { 'user-agent': USER_AGENT }, redirect: 'error' });
        // A refused answer is not read: abort so its body is released, not left open.
        if (res.status !== 200) { ctl.abort(); throw new Error(`status ${res.status}`); }
        // A native body is read in chunks and dropped once past the cap, before it is all buffered;
        // a body with only text() is read whole and checked against the same cap.
        const stream = res.body as { getReader?: () => Chunks } | null | undefined;
        reader = typeof stream?.getReader === 'function' ? stream.getReader() : undefined;
        let text = '';
        if (!reader) text = await res.text();
        else {
          const dec = new TextDecoder();
          for (;;) {
            const { done, value } = await reader.read();
            text += dec.decode(value, { stream: !done });
            if (done) break;
            if (text.length > MAX_BODY_CHARS) {
              reader.cancel().catch(() => {});
              ctl.abort();
              throw new Error('body too large');
            }
          }
        }
        if (text.length > MAX_BODY_CHARS) throw new Error('body too large');
        return JSON.parse(text) as unknown;
      })(),
      late,
    ]);
  } finally {
    clearTimeout(timer);
  }
}

/** Proof of Stock: is the address on the issuer's list (Coinbase on Base, Robinhood on Robinhood Chain)? */
export async function proofOfStockIssuer(input: ThirdPartyInput, o: ThirdPartyOptions = {}): Promise<IssuerSignal> {
  const base = { label: THIRD_PARTY_LABEL, note: THIRD_PARTY_NOTE, provider: 'Proof of Stock' as const, url: 'https://proofofstock.com' as const };
  const none = { issuer: null, symbol: null, imitatesSymbol: null, listedAddress: null, checkedAt: null };
  const c = ISSUER_CHAINS[input.chainId];
  if (!c || typeof input.address !== 'string' || !ADDRESS.test(input.address)) {
    return { ...base, chain: null, status: 'unsupported_chain', headline: 'Issuer check covers Base and Robinhood Chain', ...none };
  }
  const unavailable: IssuerSignal = { ...base, chain: c.chain, status: 'unavailable', headline: 'Issuer check unavailable', ...none };
  try {
    const b = await getJson(`https://proofofstock.com/verify?chain=${c.chain}&address=${input.address.toLowerCase()}`, o);
    if (!isObj(b)) return unavailable;
    const checkedAt = text(b.checked_at);
    // Any verdict counts only for the token asked: the answer must name the same chain and address.
    if (b.chain !== c.chain || typeof b.address !== 'string' || b.address.toLowerCase() !== input.address.toLowerCase()) return unavailable;
    if (b.listed === true) {
      const symbol = text(b.symbol);
      return {
        ...base, chain: c.chain, status: 'listed',
        headline: ['Issuer-listed', symbol, c.issuer].filter(Boolean).join(' · '),
        issuer: text(b.issuer), symbol, imitatesSymbol: null, listedAddress: null, checkedAt,
      };
    }
    if (b.listed !== false) return unavailable;
    const imp = b.impostor;
    const kinds = isObj(imp) && Array.isArray(imp.kinds) ? imp.kinds : [];
    if (isObj(imp) && kinds.some((k) => typeof k === 'string' && IMPOSTOR_KINDS.has(k))) {
      const imitatesSymbol = text(imp.imitates_symbol);
      const listed = imp.listed_address;
      return {
        ...base, chain: c.chain, status: 'impostor',
        headline: `Imitates ${imitatesSymbol ?? 'a listed token'}`,
        issuer: null, symbol: null, imitatesSymbol,
        listedAddress: typeof listed === 'string' && ADDRESS.test(listed) ? listed.toLowerCase() : null,
        checkedAt,
      };
    }
    return { ...base, chain: c.chain, status: 'not_listed', headline: `Not on ${c.issuer}'s list`, ...none, checkedAt };
  } catch {
    return unavailable;
  }
}

/** StockGuard: its NAV reference for the address, from the public board (Base only). */
export async function stockGuardNav(input: ThirdPartyInput, o: ThirdPartyOptions = {}): Promise<NavSignal> {
  const base = {
    label: THIRD_PARTY_LABEL, note: THIRD_PARTY_NOTE, provider: 'StockGuard' as const, url: 'https://stockguard.dev' as const,
    role: STOCKGUARD_ROLE, source: STOCKGUARD_SOURCE,
  };
  const none = { symbol: null, navUsd: null, dexUsd: null, premiumBps: null, basisUnverified: null, checkedAt: null };
  if (input.chainId !== STOCKGUARD_CHAIN || typeof input.address !== 'string' || !ADDRESS.test(input.address)) {
    return { ...base, status: 'unsupported_chain', ...none };
  }
  try {
    const board = await getJson(STOCKGUARD_BOARD, o);
    if (!isObj(board) || !Array.isArray(board.rows)) return { ...base, status: 'unavailable', ...none };
    const want = input.address.toLowerCase();
    const row = board.rows.find((r): r is Record<string, unknown> =>
      isObj(r) && typeof r.address === 'string' && r.address.toLowerCase() === want);
    const checkedAt = iso(board.generatedAt);
    // A NAV of zero or below is no reference price: no_nav, as the SDK reads it.
    if (!row || row.status !== 'OK' || !finite(row.navUsd) || row.navUsd <= 0) {
      return { ...base, status: 'no_nav', ...none, symbol: row ? text(row.symbol) : null, checkedAt };
    }
    const flags = Array.isArray(row.flags) ? row.flags : [];
    const status: NavStatus = board.stale === true ? 'stale'
      : board.marketClosed === true || flags.includes('US_AFTER_HOURS_OR_WEEKEND') ? 'market_closed'
        : flags.includes('NAV_STALE_OVER_26H') ? 'stale'
          : 'ok';
    return {
      ...base, status, symbol: text(row.symbol), navUsd: row.navUsd,
      dexUsd: finite(row.dexUsd) ? row.dexUsd : null,
      premiumBps: finite(row.premiumBps) ? row.premiumBps : null,
      basisUnverified: flags.includes('NAV_BASIS_UNVERIFIED'),
      checkedAt,
    };
  } catch {
    return { ...base, status: 'unavailable', ...none };
  }
}

/** Both signals, asked independently and at the same time: one failing never touches the other. */
export async function thirdPartySignals(input: ThirdPartyInput, o: ThirdPartyOptions = {}) {
  const [issuer, nav] = await Promise.all([proofOfStockIssuer(input, o), stockGuardNav(input, o)]);
  return { issuer, nav };
}
