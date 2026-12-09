// Calldata that comes from outside this server (a hosted decode_quote, another tool, a wallet
// prompt) is checked against what the user asked for before anyone signs it. Pure: no I/O, `now`
// is passed in, and the Router is the one the caller resolved for the chain and version, never
// the transaction's own `to`. Held case by case to the Hermes plugin's bp.verify_swap
// (scripts/fixtures/verify-vectors.json).
import { BASE_BUILDER_SUFFIX, decodeSwapExactIn, encodeSwapExactIn, routeIsConsistent } from '@blazephoenix/sdk';

type Hex = `0x${string}`;

/** The furthest deadline accepted, in seconds from now: the same horizon build_swap allows. */
export const MAX_DEADLINE_SEC = 3600n;
const SWAP_EXACT_IN = '0x36457c51';
const ZERO = /^0x0{40}$/i;

export interface UnsignedTx { to: string; data: string; value?: string }
export interface CalldataExpectation {
  tokenIn: string;
  tokenOut: string;
  amountIn: bigint;
  recipient: string;
  /** The encoded minimum must be at least this, and never below 1. */
  minOut: bigint;
  /** When given, the encoded deadline must be exactly this one. */
  deadline?: bigint;
}

const refuse = (message: string, mismatches?: string[]) =>
  Object.assign(new Error(message), { code: 'calldata_mismatch', mismatches });

/** Throws `calldata_mismatch` listing every field that disagrees; returns what was checked. */
export function verifyCalldata(chainId: number, router: string, tx: UnsignedTx, want: CalldataExpectation, now: bigint) {
  const bad: string[] = [];
  if (tx.to.toLowerCase() !== router.toLowerCase()) bad.push(`to ${tx.to} is not the Router ${router}`);
  if (BigInt(tx.value ?? '0') !== 0n) bad.push('value must be 0 for swapExactIn');
  // A refusal before the fields are read (selector, decoding) still names the mismatches already found.
  const early = (why: string) => (bad.length ? refuse(`${why}; ${bad.join('; ')}`, [why, ...bad]) : refuse(why));
  let data = tx.data.toLowerCase();
  // The exact Base Builder Code bytes, at the end, removed once; what is left must decode strictly.
  const tagged = chainId === 8453 && data.length > BASE_BUILDER_SUFFIX.length && data.endsWith(BASE_BUILDER_SUFFIX.slice(2));
  if (tagged) data = data.slice(0, data.length - (BASE_BUILDER_SUFFIX.length - 2));
  if (data.slice(0, 10) !== SWAP_EXACT_IN) throw early(`not swapExactIn calldata (selector ${data.slice(0, 10)})`);
  let d: ReturnType<typeof decodeSwapExactIn>;
  try {
    d = decodeSwapExactIn(data as Hex);
  } catch (e) {
    throw early(`calldata does not decode as swapExactIn: ${(e as Error).message.split('\n')[0]}`);
  }
  // A decoder reads what it needs and ignores the rest (trailing bytes, the high bits of an
  // address word): only bytes equal to the canonical encoding of what was read are accepted.
  if (encodeSwapExactIn(d.route, d.amountIn, d.userMinOut, d.recipient, d.deadline).toLowerCase() !== data) {
    throw early('calldata does not decode as swapExactIn: non-canonical ABI encoding');
  }
  const floor = want.minOut > 1n ? want.minOut : 1n;
  if (d.amountIn !== want.amountIn) bad.push(`amountIn ${d.amountIn} != ${want.amountIn}`);
  if (d.recipient.toLowerCase() !== want.recipient.toLowerCase()) bad.push(`recipient ${d.recipient} != ${want.recipient}`);
  else if (ZERO.test(d.recipient)) bad.push('recipient is the zero address: the output would be burnt');
  if (d.userMinOut < floor) bad.push(`userMinOut ${d.userMinOut} < required ${floor}`);
  if (want.deadline !== undefined && d.deadline !== want.deadline) bad.push(`deadline ${d.deadline} != ${want.deadline}`);
  if (!(now < d.deadline && d.deadline <= now + MAX_DEADLINE_SEC)) bad.push(`deadline ${d.deadline} is not within the next ${MAX_DEADLINE_SEC} s`);
  if (!routeIsConsistent(d.route, want.tokenIn as Hex, want.tokenOut as Hex)) bad.push('route does not connect tokenIn to tokenOut');
  if (bad.length) throw refuse(`calldata refused, it does not execute what was asked: ${bad.join('; ')}`, bad);
  return {
    function: 'swapExactIn',
    router,
    amountIn: d.amountIn.toString(),
    userMinOut: d.userMinOut.toString(),
    recipient: d.recipient,
    deadline: d.deadline.toString(),
    hops: d.route.hops.length,
    checked: ['router address', 'selector', 'canonical encoding', 'amountIn', 'recipient', 'userMinOut', 'deadline',
      'route connects tokenIn to tokenOut', 'value'].concat(tagged ? ['Base Builder Code suffix (exact ERC-8021 bytes)'] : []),
  };
}
