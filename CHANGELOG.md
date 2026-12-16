# Changelog

## 1.6.2

- `find_token` refuses a BZPX query before any index or RPC call, with the same envelope and
  launch notice as every other tool, on both `sources`. No index is asked for BZPX before launch.
- The BZPX ticker is judged on visible token text (`tokenText`), so hidden-character variants
  such as `BZPX` followed by U+200B, or U+2060 before `bzpx`, are refused as well.
  Reported by Imam Budiarto.

## 1.6.1

- Launch notice: BZPX launches on the BaseStonk launchpad on Base on 18 December 2026 (was 17).
  The notice now retires itself at 19 Dec 2026 00:00 UTC.

## 1.6.0

- Launch notice, until 18 Dec 2026 00:00 UTC: "BZPX, the BlazePhoenix token, launches on the
  BaseStonk launchpad on Base on 17 December 2026. The contract address will be published at launch
  on https://x.com/BLAZEPHOENYX and https://blazephoenix.xyz; any BZPX address seen before that is
  not ours." The server sends it as its `instructions` at initialize, `get_deployments` answers
  `{ ok, result, notice }`, the refusal of the BZPX ticker answers `{ ok, code, error, notice }`, and
  the `find_token` description ends with its one-sentence form. No other answer changes for
  the notice: `get_quote`, `build_swap`, `simulate_swap` and `verify_calldata` answer as before.
  The notice retires itself on the clock (`src/notice.ts`); `instructions` and the description are
  read when the process starts, the two answers on every call. Pinned by `scripts/test-notice.mjs`
  (27 checks, both sides of the expiry) and mutants LN-1 to LN-28.
- Redaction, Basic credentials: a Basic credential of a configured RPC URL is taken out in every byte sequence a client may send for `user:password`: percent-decoded, as written and percent-encoded, each in UTF-8 and in latin-1 (one byte per character, as `btoa` and HTTP clients encode it), in base64 and base64url, padded or not, in each of the forms above. A base64 run that reads as a configured user followed by `:` is taken out whatever the password. The value of any header whose name ends in `authorization`, in any letter case (`Proxy-Authorization` included; one token or an auth-param list such as Digest), becomes `[redacted]` with the header name and scheme kept, whatever URL it came from; so does a token after the word `basic` that reads as base64 of bytes holding `:`. A `Basic realm=` challenge and the words `basic auth` are kept. Pinned by 18 new shared vectors (92 cases, 77 redact and 15 seal, the same bytes as the Hermes plugin), by checks on the header viem sends on the wire, and by mutants SCR-48 to SCR-58.
- Requires `@blazephoenix/sdk` ^1.10.0. On Base, the swap calldata of `build_swap` (and the plan that
  `simulate_swap` returns) now ends with the Base Builder Code suffix (ERC-8021, `bc_rr7fua1b`) that
  the SDK appends; the Router ignores it and the swap settles the same, and `verify_calldata` already
  accepts it. Other chains carry no suffix. Pinned by two checks in `scripts/test-properties.mjs` and
  mutants ATQ-periferia-72 and -73.
- `xray_token`: every call runs the X-Ray from two fresh random addresses drawn for that call (X buys,
  sells and transfers; Y receives the transfer), passed to the SDK X-Ray as X and Y, so the sender is
  not a function of the input. A fixed pair (`BLAZEPHOENIX_XRAY_TEST_ACTORS=<X>,<Y>`, used by the
  replayed node transcripts of `scripts/test-xray.mjs`) is honoured only under `NODE_ENV=test`;
  without it the variable is ignored. Pinned by three checks in `scripts/test-properties.mjs` and
  mutants ATQ-periferia-70 and -71.
- Every answer is redacted by the configured RPC URLs themselves, not only by a URL pattern. An
  error text loses every piece of a configured URL (whole, without its scheme, host, path, query
  values, user, password, fragment, path segments) in each of these forms: as configured; with its
  reserved characters percent-encoded or decoded; JSON-escaped (non-ASCII as written or as
  `\uXXXX`, slashes as written or escaped); HTML-escaped; in any letter case; split by an invisible
  character; with any of its letters or digits written as `%XX`, `\uXXXX`, `&#NN;` or `&#xHH;`
  (hex digits in either case); and as a Basic credential, `user:password` in base64 or base64url,
  padded or not, in each of the same forms. When a credential is too short to remove safely, the
  node's text is withheld. Text redacted before stays redacted: each text is matched both as written
  and with its escapes read, and what either finds is taken out; an escape is read through invisible
  characters inside it as well. Every string of every answer is also sealed against the configured
  URLs. The rule and its 74 vectors (`scripts/fixtures/scrub-vectors.json`, `scripts/test-scrub.mjs`)
  are shared byte for byte with the Hermes plugin, pinned by the same sha256 in both repositories.
- `build_swap`, `simulate_swap`: the zero address is refused as `recipient` and as `from`, at the
  input schema, before any quote or RPC call. The Router does not refuse it and `tokenOut` sent there
  is burned; the hosted API already refuses it (`bad_recipient`). Any other address, `0x…01` included,
  is unchanged.
- `third_party_signals`: a StockGuard NAV of zero or below reads `no_nav` (with the symbol), as in
  the SDK, instead of `ok` with a premium computed against it. The smallest positive NAV is unchanged.
- `third_party_signals`: an answer from either provider is read up to 2,000,000 characters, the same
  cap as the SDK's. A streamed body is read in chunks and dropped once past the cap, before it is all
  buffered; past it the signal is `unavailable`. The deadline also cancels a body still being read.
- `verify_calldata`: a new read-only tool that checks unsigned `swapExactIn` calldata that did not
  come from `build_swap` (a hosted `decode_quote`, another tool, a wallet prompt) before you sign
  it, with no RPC call. It is refused with `calldata_mismatch`, naming every field that disagrees,
  unless `to` is the Router of the chain and version from the SDK registry (never the transaction's
  own `to`), the value is 0, the bytes are the canonical `swapExactIn` encoding (the exact Base
  Builder Code suffix removed once; trailing bytes and dirty words are refused), `amountIn` and
  `recipient` are the ones asked, the recipient is not the zero address, the encoded minimum is at
  least `minOut` and at least 1, the deadline is within the next 3600 s (and equal to `deadline`
  when supplied) and the route runs from `tokenIn` to `tokenOut`. Held case by case to the Hermes
  plugin's verifier: `scripts/fixtures/verify-vectors.json`.
- `get_token_info` answers `lookalike` next to the symbol and the name: `suspicious`, and for each
  of the two the reasons (hidden characters, mixed scripts, letters that copy ASCII ones,
  compatibility forms), the scripts and the ASCII skeleton. It is the SDK's own reading
  (`@blazephoenix/sdk/find` `lookalike`, the one `find_token` shows), made on the text the
  contract answered, before it is cleaned for display. Held to
  `scripts/fixtures/lookalike-vectors.json`, recorded from that SDK function.

## 1.5.0

- `third_party_signals`: optional extra checks on a token address by two independent teams, read
  apart from every other tool. Proof of Stock (Base, Robinhood Chain): `issuer.status`
  `listed / not_listed / impostor`, with the symbol a look-alike imitates. StockGuard (Base): its
  read-only NAV reference, `nav.status` `ok / stale / market_closed / no_nav`, `navUsd`, `dexUsd`
  and `premiumBps` as StockGuard computes it. Either signal is `unsupported_chain`, with no request
  sent, on a chain its service does not cover (StockGuard: anything but Base; Proof of Stock:
  anything but Base and Robinhood Chain) or when the address is not a 20-byte hex address. Every signal carries the label "Third-party data source"
  and the note that these services are run by their own teams, not by BlazePhoenix. A service that
  fails or does not answer within 4 s reads `unavailable`, for its own signal only; nothing is
  cached. Proof of Stock receives the chain and the token address; StockGuard receives no token
  address (the public board is read and filtered locally); both see the IP address of the machine
  running this server and the BlazePhoenix User-Agent. `get_quote`, `build_swap` and
  `simulate_swap` never call them: their answers are byte-identical whatever the services do.
- Tests: `scripts/test-thirdparty.mjs` (golden parity fixture shared across repos, failures,
  timeout, no cache, composition, and over stdio with a fetch preload: byte-identical quotes, no
  request from the quote, privacy, fail closed); mutants `TPM-*` in `scripts/mutants.mjs`.
- `get_quote` with `exact: true`: the default quote that lends its Phoenix Check and the
  `previewPlanExact` read are pinned to one block, read once from your node and returned as
  `blockNumber`. The verdict can no longer come from a cached or later state than the exact output.
  When the two reads take different paths (hop tokens, or a leg's venue address, hooks, kind,
  fee, tick spacing, direction or stable flag) the answer is `route_mismatch` instead of a
  verdict; amounts may differ. A node that fails `eth_blockNumber` is an `rpc_error`.

## 1.4.0

- `find_token`: candidates for a name or ticker on one chain, from `findToken` of
  `@blazephoenix/sdk/find` (1.8.1), read through your own RPC. Two third-party indexes (CoinGecko,
  Dexscreener search) only propose addresses; code, symbol, name, decimals, the look-alike warning,
  the depth the Quoter measures and the venue liquidity are read on your node, with what was
  `NOT_MEASURED` and why. Candidates are ranked by measured depth; only rank 1 with a `MEASURED`
  depth keeps the label "most liquid", never "official". No candidate is chosen or selected for a
  swap, and the fixed warnings ("N tokens use this ticker; impostors copy tickers; do your own
  research", "liquidity is not safety") come verbatim. A failing index is listed by name.
- `find_token` `sources`: `"onchain"` by default (on-chain discovery, not available yet: it answers
  `onchain_discovery_unavailable`, reads nothing and says how to opt in); the CoinGecko and Dexscreener
  indexes only with `sources: "centralized"`, labelled as centralized in `candidateSource`. An unknown
  value is refused by the schema.
- `find_token` `omittedAddresses` and `omittedNotMeasured`: the proposed addresses past the read
  limit are named (queue order) instead of only counted in `omitted`, and those with no complete
  pre-filter measure are listed apart, with the SDK's omitted warning; absent is not zero.
- `@blazephoenix/sdk` ^1.8.1.

## 1.3.0

- `xray_token`: the token X-Ray of `@blazephoenix/sdk/xray` (1.6.0), run through your own RPC on a
  pinned block. It reports the measured taxes in bps, the amounts, the block, the tier the node
  allowed and the conditions, and lists what was not measured and why. A rate-limited or
  unavailable node is `NOT_MEASURED`; `MEASURED` is shown only when every instrument measured.
  `maxTaxBps` is required.
- `@blazephoenix/sdk` pinned to 1.6.0.

## 1.2.0

- Token text: every character a reader cannot see is removed by Unicode property (control,
  format, default-ignorable), not from a list. U+061C (Arabic letter mark), the soft hyphen,
  word joiners and variation selectors no longer pass through.
- Every error a tool returns is cleaned the same way (printable, one line) and capped at 400
  characters: a revert reason chosen by a token reaches the agent as text, never as layout.
- Every string a tool returns, under any key and at any depth (arrays included), goes through the
  same cleaning, decided by what the string holds rather than by the name of its key. A lone
  surrogate is removed too, and a capped text never ends in half a character. Line feed and tab
  are kept; addresses, calldata and numbers come back unchanged.
- BZPX: coming soon. Every tool refuses the `BZPX` ticker before any SDK call or RPC, with
  the SDK's message ("BZPX: coming soon — the token address is not published yet; pass a
  token address"); tool descriptions no longer list it as built in.
- Proof-of-solvency: coming soon. `check_solvency` reads no contract and has no default
  chain: it answers `coming_soon` as an error result, never a verdict. This supersedes the
  1.1.3 note on `check_solvency`. The README drops the solvency badge.

## 1.1.3 — what a tool returns is what it says

- Requires `@blazephoenix/sdk` 1.2.1: `get_quote` with `exact: true` reports `exactOut` net of the
  protocol fee on a 1.x Quoter, and `quoterOut` as the Quoter returned it.
- `get_quote` with `exact: true` returns the Phoenix Check `checks`, taken from the default
  quote of the same request, next to `exactOut`.
- `simulate_swap` answers `ok: false` with code `simulation_reverted` when the simulated swap
  reverts; the revert text is cleaned (printable, one line) and capped, since a token chose it.
- `amount` and `amountIn` in the same call are refused (`bad_request`) instead of one silently
  winning.

## 1.1.2 — protocol version pin

- New optional variable `BLAZEPHOENIX_VERSION`, passed to the SDK as the protocol version pin
  (`latest`, `1`, `2` or a full version such as `2.0.0`). Without it every call resolves
  `latest`, as before. Documented in the README.
- An invalid value stops the server at start with a clear error instead of being ignored.
- Tests: an invalid pin is refused, and a pin to a version not yet deployed refuses the swap
  that `latest` builds.

## 1.1.1 — version drift fixed

- The server, `gemini-extension.json` and the Claude plugin manifest now announce the package
  version (1.1.0 announced 1.0.1). The test suite checks that all of them match `package.json`.
- No change to tools or behaviour.

## 1.1.0 — the minimum rules of `@blazephoenix/sdk` 1.2.0

- Requires `@blazephoenix/sdk` `^1.2.0`.
- `build_swap` and `simulate_swap` take `exact: true`: the minimum comes from
  `previewPlanExact` read in the same block as the route, with a fixed 50 bps safety margin
  and then `slippageBps` off it, never below the default minimum.
- A `userMinOut` is the minimum the transaction carries, as given. One below the quote net of
  `slippageBps` (or the on-chain floor) comes back as `min_implausible`; with `exact: true`,
  one above `exactOut` less the margin comes back as `min_above_exact`. These match the rules
  of the site's `/api/quote/decode`.
- `check_solvency` answers `not_deployed` where no staking engine is registered (Base
  included, until one is). The README and the skill no longer name a staking address.
- The test suite now drives `build_swap` and `check_solvency` against a local JSON-RPC node.
