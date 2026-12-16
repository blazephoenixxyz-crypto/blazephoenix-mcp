// Test preload for scripts/test-notice.mjs (`node --require`), never shipped: the package publishes
// dist/ only. It gives the server process the two things the launch-notice checks must hold still:
//   - the network is off, so get_deployments answers from the registry snapshot of the SDK and not
//     from what the remote document says on the day;
//   - when NOTICE_TEST_CLOCK_FILE names a file, Date.now() is the number written in it, read on
//     every call: the test moves the clock across 19 Dec 2026 00:00 UTC while the server is alive.
// The server itself has no switch for either: src/notice.ts reads the real clock.
'use strict';
const { readFileSync } = require('node:fs');

globalThis.fetch = async () => { throw new Error('network is off in this test'); };

const file = process.env.NOTICE_TEST_CLOCK_FILE;
if (file) Date.now = () => Number(readFileSync(file, 'utf8'));
