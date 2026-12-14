// Redaction by the secret itself. A pattern for URLs (scrubUrls) cannot see a key the node prints
// without its scheme, with its slashes escaped, split by an invisible character, as a host label or
// on its own. What the server does know is every RPC URL it was configured with: every piece of those
// is taken out of the text, in every form a node may write it, compared on a skeleton that ignores
// case and invisible characters, both as written and with an escaped letter or digit read as itself
// (what either reading finds is taken out). One rule shared with the Hermes plugin (bp.py), pinned by
// the same vectors: scripts/fixtures/scrub-vectors.json.

/** A piece shorter than this (skeleton length) is never searched inside other text. */
export const SHORT = 4;
export const MARK = '[redacted]';

const cps = (s: string) => [...s].length;

/** White space, control, format, surrogate or default-ignorable: skipped when text is compared.
 *  Default_Ignorable_Code_Point is the Unicode property itself, unassigned members (U+2065) included. */
function gap(c: string): boolean {
  return /^[\s\p{Cc}\p{Cf}\p{Cs}\p{Default_Ignorable_Code_Point}]$/u.test(c);
}

const HEX = '0123456789abcdefABCDEF';
const DEC = '0123456789';
const PART = `${HEX}#uxX;`; // every character an escape has after its first
const ALNUM = /^[A-Za-z0-9]$/;

/** The end of the run of up to most characters of digits in s from p. */
function run(s: string, p: number, most: number, digits: string): number {
  let j = p;
  while (j < s.length && j - p < most && digits.includes(s[j]!)) j++;
  return j;
}

/** [c, j] when s.slice(i, j) is %HH, \uHHHH, &#D; or &#xH; (up to 7 decimal or 6 hex digits) for c, an
 *  ASCII letter or digit; null otherwise. Only letters and digits: a symbol keeps its written forms (FORMS). */
function esc1(s: string, i: number): [string, number] | null {
  let p: number;
  let j: number;
  let stop: number;
  let base: number;
  let ok: boolean;
  if (s.startsWith('%', i)) {
    p = i + 1; base = 16;
    j = stop = run(s, p, 2, HEX);
    ok = j - p === 2;
  } else if (s.startsWith('\\u', i)) {
    p = i + 2; base = 16;
    j = stop = run(s, p, 4, HEX);
    ok = j - p === 4;
  } else if (s.startsWith('&#', i)) {
    const hexa = s[i + 2] === 'x' || s[i + 2] === 'X';
    [p, base] = hexa ? [i + 3, 16] : [i + 2, 10];
    j = run(s, p, hexa ? 6 : 7, hexa ? HEX : DEC);
    ok = j > p && s.startsWith(';', j);
    stop = j + 1;
  } else {
    return null;
  }
  if (ok) {
    const v = parseInt(s.slice(p, j), base);
    const c = String.fromCharCode(v);
    if (v < 128 && ALNUM.test(c)) return [c, stop];
  }
  return null;
}

/** esc1 read through the gap characters after the escape's first character, as the skeleton skips them
 *  anywhere: [c, j] with s.slice(i, j) the whole escape, the characters inside it included; null otherwise.
 *  Linear: the read stops at the first character that is neither PART nor gap, so at the next escape. */
function esc(s: string, i: number): [string, number] | null {
  let t = s[i]!;
  const at = [i];
  let k = i + 1;
  while (k < s.length && t.length < 10) {
    const c = String.fromCodePoint(s.codePointAt(k)!);
    if (c.length === 1 && PART.includes(c)) {
      t += c;
      at.push(k);
    } else if (!gap(c)) {
      break;
    }
    k += c.length;
  }
  const e = esc1(t, 0);
  return e === null ? null : [e[0], at[e[1] - 1]! + 1];
}

/** s without gap characters, an escaped ASCII letter or digit (esc) read as itself unless escapes is false,
 *  lower-cased where the lower case is one character; for each code unit of the skeleton, the index in s
 *  where its character (or escape) starts and the index just after it. escapes false is the literal
 *  skeleton: gap and case only. */
function skel(s: string, escapes = true): { sk: string; from: number[]; to: number[] } {
  let sk = '';
  const from: number[] = [];
  const to: number[] = [];
  let i = 0;
  while (i < s.length) {
    let c = String.fromCodePoint(s.codePointAt(i)!);
    let j = i + c.length;
    if (escapes && (c === '%' || c === '\\' || c === '&')) {
      const e = esc(s, i);
      if (e !== null) [c, j] = e;
    }
    if (!gap(c)) {
      const low = c.toLowerCase();
      const k = cps(low) === 1 ? low : c;
      sk += k;
      for (let u = 0; u < k.length; u++) {
        from.push(i);
        to.push(j);
      }
    }
    i = j;
  }
  return { sk, from, to };
}
const sk = (s: string, escapes = true) => skel(s, escapes).sk;

/** urllib.parse.unquote: every run of %XX decoded as UTF-8 (a bad sequence becomes U+FFFD), a stray % kept. */
function unquote(s: string): string {
  if (!s.includes('%')) return s;
  return s.replace(/(?:%[0-9A-Fa-f]{2})+/g, (m) => {
    const bytes = new Uint8Array(m.length / 3);
    for (let i = 0; i < bytes.length; i++) bytes[i] = parseInt(m.slice(3 * i + 1, 3 * i + 3), 16);
    return new TextDecoder('utf-8').decode(bytes);
  });
}

/** urllib.parse.quote(s, safe="!'()*~-._"): the same unreserved set as encodeURIComponent. */
function quote(s: string): string[] {
  try {
    return [encodeURIComponent(s)];
  } catch {
    return []; // a lone surrogate has no UTF-8 form
  }
}

/** json.dumps(s)[1:-1], with non-ASCII as written or as lowercase \uXXXX (ensure_ascii). */
function pyJson(s: string, asciiOnly: boolean): string {
  const named: Record<string, string> = { '"': '\\"', '\\': '\\\\', '\n': '\\n', '\r': '\\r', '\t': '\\t', '\b': '\\b', '\f': '\\f' };
  let out = '';
  for (let i = 0; i < s.length; i++) {
    const ch = s[i]!;
    const n = s.charCodeAt(i);
    if (named[ch] !== undefined) out += named[ch];
    else if (n < 0x20 || (asciiOnly && n > 0x7e)) out += `\\u${n.toString(16).padStart(4, '0')}`;
    else out += ch;
  }
  return out;
}

/** s JSON-escaped without its quotes, non-ASCII as written and as \uXXXX, each with '/' as written and
 *  escaped; and s with only its '/' escaped. */
function jsonForms(s: string): string[] {
  const forms: string[] = [];
  for (const asciiOnly of [false, true]) {
    const j = pyJson(s, asciiOnly);
    forms.push(j, j.replace(/\//g, '\\/'));
  }
  return [...forms, s.replace(/\//g, '\\/')];
}

const html = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

/** Every written form of a piece the node may quote; a new form is a new entry. */
const FORMS: readonly ((a: string) => string[])[] = [
  (a) => [a], //                                                    F0 as configured
  (a) => [unquote(a)], //                                           F1 percent-decoded
  (a) => quote(unquote(a)), //                                      F2 percent-encoded
  (a) => [a, unquote(a)].flatMap(jsonForms), //                     F3 JSON-escaped
  (a) => [a, unquote(a)].map(html), //                              F4 HTML-escaped
];

type Parts = { netloc: string; path: string; query: string; frag: string; user: string; pw: string; at: boolean; host: string; bare: string };

const partition = (s: string, sep: string): [string, string, string] => {
  const i = s.indexOf(sep);
  return i < 0 ? [s, '', ''] : [s.slice(0, i), sep, s.slice(i + sep.length)];
};
const rpartition = (s: string, sep: string): [string, string, string] => {
  const i = s.lastIndexOf(sep);
  return i < 0 ? ['', '', s] : [s.slice(0, i), sep, s.slice(i + sep.length)];
};

/** The parts of a URL as urllib.parse.urlsplit cuts them, without its clean-ups. */
export function splitUrl(url: string): Parts {
  let rest = url;
  const i = url.indexOf(':');
  if (i > 0 && /^[A-Za-z][A-Za-z0-9+.-]*$/.test(url.slice(0, i))) rest = url.slice(i + 1);
  let netloc = '';
  if (rest.slice(0, 2) === '//') {
    const ks = ['/', '?', '#'].map((d) => rest.indexOf(d, 2)).filter((k) => k >= 0);
    const j = ks.length ? Math.min(...ks) : rest.length;
    netloc = rest.slice(2, j);
    rest = rest.slice(j);
  }
  const [beforeFrag, , frag] = partition(rest, '#');
  const [path, , query] = partition(beforeFrag, '?');
  const [userinfo, at, hostport] = rpartition(netloc, '@');
  const [user, , pw] = partition(userinfo, ':');
  const host = hostport.startsWith('[') ? partition(hostport.slice(1), ']')[0] : partition(hostport, ':')[0];
  return { netloc, path, query, frag, user, pw, at: at !== '', host: host.toLowerCase(), bare: url.replace(/^[A-Za-z][A-Za-z0-9+.-]*:\/\//, '') };
}

function longsOf(pieces: readonly string[], escapes = true): Set<string> {
  const out = new Set<string>();
  for (const a of pieces) {
    if (!a) continue;
    for (const form of FORMS) for (const f of form(a)) {
      const k = sk(f, escapes);
      if (cps(k) >= SHORT) out.add(k);
    }
  }
  return out;
}

/** Code-point order, as Python compares strings. */
function cmp(a: string, b: string): number {
  const x = [...a];
  const y = [...b];
  for (let i = 0; i < Math.min(x.length, y.length); i++) {
    const d = x[i]!.codePointAt(0)! - y[i]!.codePointAt(0)!;
    if (d !== 0) return d;
  }
  return x.length - y.length;
}
const order = (keys: Iterable<string>) => [...keys].sort((a, b) => cps(b) - cps(a) || cmp(a, b));

/** The two paths every text goes through: the literal one (gap and case only) and the escape one. */
const PATHS = [false, true] as const;
/** For each path: [escapes, longs, shorts], the skeletons cut wherever they are and where they stand alone. */
type Keys = [boolean, string[], string[]][];
type Span = [number, number];
/** A text being cut: text[k] stands for source.slice(lo[k], hi[k]) (null: the source itself). */
type Cutting = { text: string; lo: number[] | null; hi: number[] | null };

/** st with every hit [a, b) replaced by MARK; the source span of each hit goes to spans. */
function put(st: Cutting, hits: Span[], spans: Span[]): void {
  const { text } = st;
  const lo = st.lo ?? Array.from({ length: text.length }, (_, k) => k);
  const hi = st.hi ?? Array.from({ length: text.length }, (_, k) => k + 1);
  let out = '';
  const nlo: number[] = [];
  const nhi: number[] = [];
  let last = 0;
  for (const [a, b] of hits) {
    const src: Span = [lo[a]!, hi[b - 1]!];
    spans.push(src);
    out += text.slice(last, a) + MARK;
    for (let k = last; k < a; k++) { nlo.push(lo[k]!); nhi.push(hi[k]!); }
    for (let k = 0; k < MARK.length; k++) { nlo.push(src[0]); nhi.push(src[1]); }
    last = b;
  }
  for (let k = last; k < text.length; k++) { nlo.push(lo[k]!); nhi.push(hi[k]!); }
  st.text = out + text.slice(last);
  st.lo = nlo;
  st.hi = nhi;
}

/** Every match of a skeleton in longs replaced in st (put), from its first to its last character. */
function cut(st: Cutting, longs: readonly string[], escapes: boolean, spans: Span[]): void {
  let s = skel(st.text, escapes);
  for (const f of longs) {
    const hits: Span[] = [];
    let i = s.sk.indexOf(f);
    while (i >= 0) {
      hits.push([s.from[i]!, s.to[i + f.length - 1]!]);
      i = s.sk.indexOf(f, i + f.length);
    }
    if (hits.length) {
      put(st, hits, spans);
      s = skel(st.text, escapes);
    }
  }
}

const alnum = (c: string | undefined) => c !== undefined && /^[A-Za-z0-9]$/.test(c);

/** Every match of the skeleton k replaced in st (put) where it stands alone: no [A-Za-z0-9] just before
 *  its first or just after its last character. */
function alone(st: Cutting, k: string, escapes: boolean, spans: Span[]): void {
  const { text } = st;
  const s = skel(text, escapes);
  const hits: Span[] = [];
  let i = s.sk.indexOf(k);
  while (i >= 0) {
    const a = s.from[i]!;
    const b = s.to[i + k.length - 1]!;
    if (!alnum(a > 0 ? text[a - 1] : undefined) && !alnum(text[b])) {
      hits.push([a, b]);
      i = s.sk.indexOf(k, i + k.length);
    } else {
      i = s.sk.indexOf(k, i + 1);
    }
  }
  if (hits.length) put(st, hits, spans);
}

/** text with what both paths take out replaced by MARK: each path runs cut on its longs and alone on each
 *  of its shorts, on the whole text, and gives the source spans it cut; spans that overlap are joined (one
 *  MARK), spans that only touch are not. So reading escapes never loses a literal match. found: source
 *  spans found before, taken out as well (join). */
function hide(text: string, keys: Keys, found: Span[] = []): string {
  const spans: Span[] = [...found];
  for (const [escapes, longs, shorts] of keys) {
    const st: Cutting = { text, lo: null, hi: null };
    cut(st, longs, escapes, spans);
    for (const k of shorts) alone(st, k, escapes, spans);
  }
  return join(text, spans);
}

/** text with every span replaced by MARK; spans that overlap are joined (one MARK), spans that only touch
 *  are not. */
function join(text: string, spans: Span[]): string {
  spans.sort((x, y) => x[0] - y[0] || x[1] - y[1]);
  let out = '';
  let last = 0;
  let a = 0;
  let b = -1;
  for (const [x, y] of spans) {
    if (x < b) {
      b = Math.max(b, y);
      continue;
    }
    if (b >= 0) {
      out += text.slice(last, a) + MARK;
      last = b;
    }
    [a, b] = [x, y];
  }
  if (b >= 0) {
    out += text.slice(last, a) + MARK;
    last = b;
  }
  return out + text.slice(last);
}

// ---- Basic credentials: every byte sequence a client may encode, and the header whatever it holds ----
// A byte string holds one byte per character (0-255), as btoa and atob read and write it.

/** The UTF-8 bytes of s, one character at a time: a spread of every byte would throw RangeError on a
 *  long credential. */
const utf8 = (s: string): string => {
  let out = '';
  for (const b of new TextEncoder().encode(s)) out += String.fromCharCode(b);
  return out;
};

/** The bytes of s written one per character (latin-1, what btoa and HTTP clients send), or null when a
 *  character is above U+00FF and has no such form. */
const latin1 = (s: string): string | null => (/^[\x00-\xff]*$/.test(s) ? s : null);
/** Every byte sequence a client may send for the parts joined by ':': percent-decoded, as written and
 *  percent-encoded, each in UTF-8 and in latin-1. */
function credBytes(parts: readonly string[]): string[] {
  const out = new Set<string>();
  const enc = parts.map((p) => quote(unquote(p)));
  const forms = [parts.map(unquote), parts, ...(enc.every((q) => q.length === 1) ? [enc.map((q) => q[0]!)] : [])];
  for (const f of forms) {
    const s = f.join(':');
    out.add(utf8(s));
    const l = latin1(s);
    if (l !== null) out.add(l);
  }
  return [...out];
}

/** The bytes of a base64 or base64url token (padded or not), or null when it has no such reading. */
function unbase64(t: string): string | null {
  const s = t.replace(/=+$/, '').replace(/-/g, '+').replace(/_/g, '/');
  if (!/^[A-Za-z0-9+/]+$/.test(s) || s.length % 4 === 1) return null;
  return atob(s + '='.repeat((4 - (s.length % 4)) % 4));
}

/** What a Basic credential of the configured URLs is: the bytes of user:password, and of each user. */
type Known = { creds: Set<string>; users: string[] };

/** The value of an Authorization header (any header name ending in it): a list of one or more auth-params
 *  (Digest and the like) and what follows it up to the next gap, or one token. An auth-param: a name, '='
 *  (spaces before it, or after it when a quote follows: a padded base64 token then a word is no
 *  parameter), then a quoted value (quoted pairs read), the same quoted value as JSON
 *  writes it (\"...\"), or a token. Explicit ASCII classes only, so the plugin's regex is this one;
 *  no two ways to match the same text, so no backtracking blow-up. */
const C = String.raw`(?:[^ \t\r\n"'<>\\]|\\[^ \t\r\n"'<>\\])+`;
const P = String.raw`[A-Za-z0-9!#$%&*+.^_\x60|~-]+(?:[ \t]+=[ \t]*|=(?:[ \t]+(?=\\?"))?)(?:"(?:[^"\\\r\n]|\\[^\r\n])*"|\\"(?:[^"\\\r\n]|\\[^"\r\n])*\\"|[^ \t\r\n",]*)`;
const AUTH = new RegExp(String.raw`(^|[^A-Za-z0-9_-])([A-Za-z0-9_-]*authorization\\?["']?[ \t]*[:=][ \t]*\\?["']?)([A-Za-z][A-Za-z0-9!#$%&*+.^_\x60|~-]*[ \t]+(?=[^ \t\r\n=]))?(${P}(?:[ \t]*,[ \t]*${P})*(?:${C})?|${C})`, 'gi');
/** A Basic token anywhere: the word basic, then a base64 or base64url token (punctuation after it is not
 *  part of it) that reads as bytes holding ':'. */
const BASIC = /(^|[^A-Za-z0-9_-])(basic[ \t]+)([A-Za-z0-9+/_-]+=*)/gi;
/** A run that may be base64 or base64url. */
const RUN = /[A-Za-z0-9+/_-]+={0,2}/g;

/** text with every Authorization value, every Basic token and every base64 run that reads as a known
 *  credential (or as a known user, ':' and anything) replaced by MARK; scheme and header name are kept. */
function basic(text: string, known: Known): string {
  return join(text, basicSpans(text, known));
}

/** The spans basic replaces: the value of every Authorization match, every Basic token, every run. */
function basicSpans(text: string, known: Known): Span[] {
  const spans: Span[] = [];
  const end = (m: RegExpMatchArray): Span => [m.index! + m[0].length - m.at(-1)!.length, m.index! + m[0].length];
  for (const m of text.matchAll(AUTH)) spans.push(end(m));
  for (const m of text.matchAll(BASIC)) if (unbase64(m[3]!)?.includes(':')) spans.push(end(m));
  for (const m of text.matchAll(RUN)) {
    const b = unbase64(m[0]);
    if (b !== null && (known.creds.has(b) || known.users.some((u) => b.startsWith(`${u}:`)))) spans.push(end(m));
  }
  return spans;
}

/** Text with every piece of every URL in secrets taken out, in every written form (FORMS, and base64
 *  of the user info), compared on the skeleton, with escapes read and as written (hide); then every
 *  Authorization value, Basic token and base64 of a known credential (basic). Pieces: the URL,
 *  without scheme, netloc, host, path, query, each query value, user, password, fragment, each path
 *  segment. A path segment under SHORT is removed only where it stands alone. null when a query value,
 *  user, password or fragment is under SHORT: it cannot be removed safely, so the caller withholds the text. */
export function redact(text: string, secrets: readonly string[]): string | null {
  const longs = PATHS.map(() => new Set<string>());
  const shorts = PATHS.map(() => new Set<string>());
  const known: Known = { creds: new Set(), users: [] };
  for (const url of secrets) {
    const p = splitUrl(url);
    let creds: string[] = [];
    for (const kv of p.query.split('&')) {
      const e = kv.indexOf('=');
      if (e >= 0) {
        const v = kv.slice(e + 1);
        creds.push(v, unquote(v.replace(/\+/g, ' ')));
      }
    }
    creds.push(p.user, p.pw, p.frag);
    creds = [...creds, ...creds.map(unquote)].filter((c) => c);
    if (creds.some((c) => cps(sk(c)) < SHORT)) return null;
    let segs = p.path.split('/').filter((s) => s);
    segs = [...segs, ...segs.map(unquote)];
    // an Authorization: Basic header the node may print back, in every byte sequence a client sends
    const bytes = p.at ? credBytes([p.user, p.pw]) : [];
    for (const b of bytes) known.creds.add(b);
    if (p.at && p.user) known.users.push(...credBytes([p.user]));
    const b64s = bytes.map(btoa);
    const basics = [...b64s, ...b64s.map((b) => b.replace(/\+/g, '-').replace(/\//g, '_'))];
    for (const [n, e] of PATHS.entries()) {
      for (const k of longsOf([url, p.bare, p.netloc, p.host, p.path, p.query, ...creds, ...segs], e)) longs[n]!.add(k);
      // F5: base64 or base64url, padded or not, each in every FORMS spelling (%-encoded, JSON, HTML)
      for (const k of longsOf([...basics, ...basics.map((b) => b.replace(/=+$/, ''))], e)) longs[n]!.add(k);
      for (const s of segs) if (cps(sk(s, e)) > 0 && cps(sk(s, e)) < SHORT) shorts[n]!.add(s);
    }
  }
  // the Authorization values, Basic tokens and runs are found in the text as given (a cut piece can neither
  // take a header name away nor split a token) and taken out with the pieces; then basic once more
  return basic(hide(text, PATHS.map((e, n): Keys[number] => [e, order(longs[n]!), [...shorts[n]!]
    .sort((a, b) => cps(sk(b, e)) - cps(sk(a, e)) || cmp(sk(a, e), sk(b, e)) || cmp(a, b))
    .map((s) => sk(s, e))]), basicSpans(text, known)), known);
}

/** The skeletons seal() looks for, for each path: every configured URL whole, without its scheme, and host
 *  with path (and query), with and without user info. Never a lone piece. */
export function sealKeys(secrets: readonly string[]): Keys {
  const pieces: string[] = [];
  for (const url of secrets) {
    const p = splitUrl(url);
    if (!p.host) continue;
    pieces.push(url, p.bare);
    for (const np of [p.netloc + p.path, rpartition(p.netloc, '@')[2] + p.path]) {
      pieces.push(np, ...(p.query ? [`${np}?${p.query}`] : []));
    }
  }
  return PATHS.map((e): Keys[number] => [e, order(longsOf(pieces, e)), []]);
}
const none = (keys: Keys) => keys.every(([, longs]) => !longs.length);

/** text with every configured RPC URL taken out (sealKeys); never withholds. */
export function seal(text: string, secrets: readonly string[]): string {
  const keys = sealKeys(secrets);
  return none(keys) ? text : hide(text, keys);
}

/** A sealer with its keys computed once, for every string of every answer. */
export function sealer(secrets: readonly string[]): (s: string) => string {
  const keys = sealKeys(secrets);
  return none(keys) ? (s) => s : (s) => hide(s, keys);
}

/** Every URL string in an RPC configuration (rpcFromEnv's answer): a URL, a list, or one per chain. */
export function rpcSecrets(cfg: unknown): string[] {
  if (typeof cfg === 'string') return cfg.trim() ? [cfg] : [];
  if (Array.isArray(cfg)) return cfg.flatMap(rpcSecrets);
  if (cfg !== null && typeof cfg === 'object' && Object.getPrototypeOf(cfg) === Object.prototype) {
    return Object.values(cfg as Record<string, unknown>).flatMap(rpcSecrets);
  }
  return [];
}
