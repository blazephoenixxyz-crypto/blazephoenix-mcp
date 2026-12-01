// Test preload for scripts/test-thirdparty.mjs (imported before the server, from node -e). It stands in for
// the two third-party hosts and nothing else: loopback passes to the real fetch (viem reaches the
// fake RPC node through the global fetch) and any other host is refused, so the server under test
// can never reach the network. The mode is read from the file named by BP_TP_MODE_FILE on every
// request, so one server process runs through every mode. Every third-party request is appended to
// BP_TP_LOG as one JSON line: the URL and everything the init carried.
//   ok     the golden board (nav_ok) and the golden issuer answer (issuer_listed)
//   off    the network is down: TypeError('fetch failed'), as undici throws it
//   throw  the fetch itself throws something else
//   hang   the request never answers
import { appendFileSync, readFileSync } from 'node:fs';

const golden = JSON.parse(readFileSync(new URL('./thirdparty-golden.json', import.meta.url), 'utf8'));
const answer = {
  'stockguard.dev': golden.stockguard.cases.find((c) => c.name === 'nav_ok').response.body,
  'proofofstock.com': golden.proofofstock.cases.find((c) => c.name === 'issuer_listed').response.body,
};
const real = globalThis.fetch;
const LOOPBACK = new Set(['127.0.0.1', 'localhost', '[::1]']);

const mode = () => {
  try { return readFileSync(process.env.BP_TP_MODE_FILE ?? '', 'utf8').trim(); } catch { return 'off'; }
};

globalThis.fetch = async (input, init) => {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
  const host = new URL(url).hostname;
  if (LOOPBACK.has(host)) return real(input, init);
  if (!(host in answer)) throw new TypeError(`test preload refuses ${host}`);
  if (process.env.BP_TP_LOG) {
    appendFileSync(process.env.BP_TP_LOG, `${JSON.stringify({
      url,
      initKeys: Object.keys(init ?? {}).sort(),
      headers: init?.headers ?? null,
      redirect: init?.redirect ?? null,
      method: init?.method ?? null,
      body: init?.body ?? null,
      inputIsString: typeof input === 'string',
    })}\n`);
  }
  switch (mode()) {
    case 'ok': return new Response(JSON.stringify(answer[host]), { status: 200, headers: { 'content-type': 'application/json' } });
    case 'throw': throw new Error('preload: thrown');
    case 'hang': return new Promise(() => {});
    default: throw new TypeError('fetch failed');
  }
};
