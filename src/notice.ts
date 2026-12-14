// =============================================================================
//  BZPX launch notice (17 December 2026) for the people and agents who use this
//  server: the initialize instructions, the find_token description, the
//  get_deployments answer and the refusal of the BZPX ticker.
//
//  One text, the same everywhere. It states the launch and where the contract
//  address will be published, and nothing else: the last clause is there so
//  that an address offered before the launch is read as not ours.
//
//  Retires itself: from 18 Dec 2026 00:00 UTC every producer below answers
//  "no notice". The clock is read when the answer is built; no environment
//  variable turns the text on or off. After that date, delete this file, its
//  callers in src/server.ts, scripts/test-notice.mjs and the LN-* mutants.
// =============================================================================

export const LAUNCH_NOTICE =
  'BZPX, the BlazePhoenix token, launches on the BaseStonk launchpad on Base on 17 December 2026. '
  + 'The contract address will be published at launch on https://x.com/BLAZEPHOENYX and https://blazephoenix.xyz; '
  + 'any BZPX address seen before that is not ours.';

/** One sentence for a tool description: the launch and the address clause. */
export const LAUNCH_NOTICE_SHORT =
  'BZPX launches on the BaseStonk launchpad on Base on 17 December 2026; any BZPX address seen before that is not ours.';

/** 18 Dec 2026 00:00 UTC, the day after the launch. */
export const LAUNCH_NOTICE_EXPIRES_AT = Date.UTC(2026, 11, 18);

export const launchNoticeActive = (now: number = Date.now()): boolean => now < LAUNCH_NOTICE_EXPIRES_AT;

/** `{ notice }` to spread into an answer; `{}` from the expiry on (the key is absent, not null). */
export const noticeField = (now: number = Date.now()): { notice?: string } =>
  (launchNoticeActive(now) ? { notice: LAUNCH_NOTICE } : {});
