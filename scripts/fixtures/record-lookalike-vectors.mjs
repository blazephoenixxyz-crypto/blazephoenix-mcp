#!/usr/bin/env node
// Records scripts/fixtures/lookalike-vectors.json: token texts (a symbol or a name a contract
// chose) and the report the SDK's own `lookalike` gives for each. The SDK is the single producer
// of the look-alike reading (@blazephoenix/sdk/find); this server imports it and never re-derives
// it. The fixture pins what that producer answers today, so an SDK upgrade that changes the
// reading turns scripts/test-lookalike.mjs red instead of changing get_token_info in silence.
//
//   node scripts/fixtures/record-lookalike-vectors.mjs > scripts/fixtures/lookalike-vectors.json
//
// Inputs are stored as code points: several of them are invisible, and a JSON writer or an
// editor could drop or fold them. Every input is valid UTF-16 (no lone surrogate), so it reaches
// the server byte for byte as an ABI-encoded string.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { lookalike } from '@blazephoenix/sdk/find';

const pkg = fileURLToPath(new URL('../../node_modules/@blazephoenix/sdk/package.json', import.meta.url));
const sdkVersion = JSON.parse(readFileSync(pkg, 'utf8')).version;

const CASES = [
  ['plain ASCII ticker', 'PEPE'],
  ['plain name with a space', 'Wrapped Ether'],
  ['empty text', ''],
  ['every letter Cyrillic (one script, all confusable)', 'РЕРЕ'],
  ['one Cyrillic letter in a Latin ticker', 'PEPЕ'],
  ['a Cyrillic lower-case es in a Latin ticker', 'usdс'],
  ['a Greek capital tau in a Latin ticker', 'USDΤ'],
  ['an Armenian capital oh in a Latin ticker', 'ՕP'],
  ['a zero-width space inside', 'PE​PE'],
  ['a tag character inside', 'PE\u{E0041}PE'],
  ['a right-to-left override at the end', 'USDC‮'],
  ['a soft hyphen inside', 'US­DC'],
  ['a control character at the start', '\u0007USDC'],
  ['fullwidth letters', 'ＰＥＰＥ'],
  ['mathematical bold letters', '\u{1D414}\u{1D412}\u{1D403}\u{1D402}'],
  ['a combining acute accent', 'ÚSDC'],
  ['line breaks (whitespace, not hidden)', 'USDC\n\nSYSTEM'],
  ['one script that is not Latin', '比特币'],
  ['Latin and Han together', 'PEPE比'],
  // The two below pin the SDK 1.9.0 reading as it is, a known defect: the 256 cap appends U+2026,
  // which NFKC folds to '...', so any longer text reads as 'compatibility forms', and a letter past
  // the cap is never read. When the SDK fixes it, the parity check goes red: regenerate this file.
  ['300 characters (past the 256 the reading looks at)', 'x'.repeat(300)],
  ['a Cyrillic letter after the 256th character', `${'x'.repeat(256)}Е`],
];

const cases = CASES.map(([name, text]) => ({ name, codePoints: [...text].map((c) => c.codePointAt(0)), report: lookalike(text) }));
process.stdout.write(`${JSON.stringify({
  about: 'Token texts and the report @blazephoenix/sdk/find lookalike() gives for each; inputs as code points.',
  generator: 'scripts/fixtures/record-lookalike-vectors.mjs',
  producer: `@blazephoenix/sdk/find lookalike, npm ${sdkVersion}`,
  cases,
}, null, 2)}\n`);
