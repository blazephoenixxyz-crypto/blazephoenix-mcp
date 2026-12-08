// get_token_info: a symbol or a name that reads as something it is not carries a warning (uid 8031).
//
// Red first: on eebf308 get_token_info returns the SDK's tokenInfo with no `lookalike` field, so
// every `lookalike stdio` check below is red there.
//
// One producer: the look-alike reading is @blazephoenix/sdk/find `lookalike`, the same one
// find_token shows; this server imports it and does not re-derive it. The oracle is
// scripts/fixtures/lookalike-vectors.json, reports recorded from that SDK function and pinned by
// sha256: a change in the SDK's reading turns the parity check red instead of changing
// get_token_info in silence. Every check is paired with an LA-n mutant in scripts/mutants.mjs.
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { lookalike } from '@blazephoenix/sdk/find';
import { encodeAbiParameters } from 'viem';
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const server = join(here, '..', 'dist', 'server.js');
const FIXTURE = join(here, 'fixtures', 'lookalike-vectors.json');
const FIXTURE_SHA256 = '443f6624487c9f20f9afaacdc66d6fc21bc227d97837a7fd229f56f46c6ad12e';

let passed = 0;
let failed = 0;
const check = (name, cond, detail = '') => {
  if (cond) { passed++; console.log(`  ✓ ${name}`); }
  else { failed++; console.log(`  ✗ ${name} ${String(detail).slice(0, 300)}`); }
};

const raw = readFileSync(FIXTURE);
const fx = JSON.parse(raw.toString('utf8'));
const cases = fx.cases.map((c) => ({ ...c, text: String.fromCodePoint(...c.codePoints) }));
check('lookalike fixture sha256', createHash('sha256').update(raw).digest('hex') === FIXTURE_SHA256);
{
  const off = cases.filter((c) => !isDeepStrictEqual(lookalike(c.text), c.report)).map((c) => c.name);
  check(`lookalike: the installed SDK gives every fixture report (${cases.length} texts)`, off.length === 0, off.join(' | '));
}

// A node on loopback: token 0x…a1<i> answers case i as its symbol and a plain name; token
// 0x…b1<i> answers a plain symbol and case i as its name.
const PLAIN_SYMBOL = 'PLAIN';
const PLAIN_NAME = 'Plain Token';
const PLAIN_SYMBOL_REPORT = { suspicious: false, reasons: [], scripts: ['Latin'], skeleton: 'PLAIN' };
const PLAIN_NAME_REPORT = { suspicious: false, reasons: [], scripts: ['Latin'], skeleton: 'PLAINTOKEN' };
const tokenAddr = (pos, i) => `0x000000000000000000000000000000000000${pos}1${i.toString(16).padStart(2, '0')}`;
const answer = (m, params) => {
  if (m === 'eth_chainId') return '0x2105';
  if (m === 'eth_blockNumber') return '0x100';
  if (m === 'eth_call') {
    const to = String(params[0].to).toLowerCase();
    const cd = params[0].data ?? params[0].input;
    const pos = to.slice(-4, -3);
    const c = cases[parseInt(to.slice(-2), 16)];
    if (cd.startsWith('0x313ce567')) return `0x${(18).toString(16).padStart(64, '0')}`;
    if (cd.startsWith('0x95d89b41')) return encodeAbiParameters([{ type: 'string' }], [pos === 'a' ? c.text : PLAIN_SYMBOL]);
    if (cd.startsWith('0x06fdde03')) return encodeAbiParameters([{ type: 'string' }], [pos === 'b' ? c.text : PLAIN_NAME]);
  }
  throw new Error(`mock: ${m}`);
};
const node = createServer((req, res) => {
  let body = '';
  req.on('data', (c) => { body += c; });
  req.on('end', () => {
    const q = JSON.parse(body);
    const one = (x) => { try { return { jsonrpc: '2.0', id: x.id, result: answer(x.method, x.params) }; } catch (e) { return { jsonrpc: '2.0', id: x.id, error: { code: -32000, message: String(e.message) } }; } };
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify(Array.isArray(q) ? q.map(one) : one(q)));
  });
});
await new Promise((r) => node.listen(0, '127.0.0.1', r));
// fetch in the server reaches the loopback node only: nothing here may leave the machine.
// Encoded: node 20 reads a raw `?` in a data: URL as the start of a query and cuts the source there.
const NETWORK_OFF = 'data:text/javascript,' + encodeURIComponent("const f=globalThis.fetch;globalThis.fetch=async(u,o)=>{if(String(u?.url??u).startsWith('http://127.0.0.1:'))return f(u,o);throw new Error('network is off in this test')}");
const mcp = new Client({ name: 'bp-mcp-lookalike', version: '0.0.0' });
// Node 18.0-18.17 has no --import: load the preload, then the server (it starts on import), from -e.
await mcp.connect(new StdioClientTransport({ command: process.execPath,
  args: ['--input-type=module', '-e', `await import(${JSON.stringify(NETWORK_OFF)}); await import(${JSON.stringify(pathToFileURL(server).href)});`],
  env: { PATH: process.env.PATH ?? '', BLAZEPHOENIX_RPC_BASE: `http://127.0.0.1:${node.address().port}` } }));
const info = async (token) => {
  const r = await mcp.callTool({ name: 'get_token_info', arguments: { chain: 'base', token } });
  const text = r.content[0].text;
  let body;
  try { body = JSON.parse(text); } catch { body = undefined; }
  return { isError: r.isError === true, text, la: body?.result?.lookalike };
};
try {
  for (const [pos, label] of [['a', 'symbol'], ['b', 'name']]) {
    for (let i = 0; i < cases.length; i++) {
      const c = cases[i];
      const r = await info(tokenAddr(pos, i));
      const want = label === 'symbol'
        ? { suspicious: c.report.suspicious, symbol: c.report, name: PLAIN_NAME_REPORT }
        : { suspicious: c.report.suspicious, symbol: PLAIN_SYMBOL_REPORT, name: c.report };
      check(`lookalike stdio ${label}: ${c.name}`, !r.isError && isDeepStrictEqual(r.la, want), r.isError ? r.text : JSON.stringify(r.la));
    }
  }
} finally {
  await mcp.close();
  node.close();
}

console.log(`\nlookalike: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
