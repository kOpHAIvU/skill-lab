import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import { stripFences } from '@skill-lab/lint-core';
import type { Finding, Skill } from '@skill-lab/lint-core';

/** Per run, to keep the daily job polite and bounded. */
export const MAX_URLS = 300;
export const CONCURRENCY = 8;
export const TIMEOUT_MS = 10_000;

export interface UrlRef {
  url: string;
  file: string;
  line: number;
}

/** http(s) URLs in the skill's Markdown, outside code fences. */
export function findUrls(skill: Skill): UrlRef[] {
  const refs: UrlRef[] = [];
  for (const f of skill.files) {
    if (!/\.mdx?$/i.test(f.path)) continue;
    stripFences(f.content)
      .split('\n')
      .forEach((text, i) => {
        for (const m of text.matchAll(/https?:\/\/[^\s<>()`"'\]]+/g)) {
          const url = m[0].replace(/[.,;:!?*_]+$/, '');
          refs.push({ url, file: `${skill.dir}/${f.path}`, line: i + 1 });
        }
      });
  }
  return refs;
}

/**
 * URLs we never request: localhost, private, link-local and metadata addresses, and non-default ports.
 * The URLs come from untrusted skills, so the runner must not be pointed at its own network.
 */
export function isPublicUrl(raw: string): boolean {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return false;
  }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return false;
  if (u.port && u.port !== '80' && u.port !== '443') return false;
  if (u.username || u.password) return false;
  const host = u.hostname.replace(/^\[|\]$/g, '').toLowerCase();
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal')) {
    return false;
  }
  if (!host.includes('.') && !isIP(host)) return false;
  if (isIP(host) === 4) {
    const [a = 0, b = 0] = host.split('.').map(Number);
    if (a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31)) return false;
    if ((a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224) return false;
  }
  if (isIP(host) === 6) {
    if (host === '::1' || host === '::' || /^f[cd]/.test(host) || /^fe[89ab]/.test(host) || host.startsWith('::ffff:')) {
      return false;
    }
  }
  return true;
}

export type UrlStatus = { url: string; status: number } | { url: string; status: 'skipped' | 'error'; reason: string };

/** Answers that mean "we may not look", not "it is gone": not reported as dead. */
const NOT_DEAD = new Set([401, 403, 405, 429]);

export type Fetcher = (
  url: string,
  init: { method: string; signal: AbortSignal; redirect: 'manual' },
) => Promise<{ status: number; headers: { get(name: string): string | null } }>;

/** Resolves a hostname to its addresses; injectable for tests. */
export type Resolver = (host: string) => Promise<string[]>;

const dnsResolver: Resolver = async (host) => (await lookup(host, { all: true })).map((a) => a.address);

const MAX_REDIRECTS = 5;

/** A public URL whose hostname also resolves only to public addresses. */
async function safeToRequest(url: string, resolve: Resolver): Promise<boolean> {
  if (!isPublicUrl(url)) return false;
  const host = new URL(url).hostname.replace(/^\[|\]$/g, '');
  if (isIP(host)) return true;
  try {
    const addresses = await resolve(host);
    return addresses.length > 0 && addresses.every((a) => isPublicUrl(`http://${a.includes(':') ? `[${a}]` : a}/`));
  } catch {
    return false;
  }
}

async function probe(url: string, fetcher: Fetcher, resolve: Resolver, timeoutMs: number): Promise<UrlStatus> {
  if (!isPublicUrl(url)) return { url, status: 'skipped', reason: 'not a public http(s) address' };
  /** Follows redirects by hand so that each hop is checked before it is requested. */
  const attempt = async (method: string): Promise<number | 'unsafe'> => {
    let current = url;
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      if (!(await safeToRequest(current, resolve))) return 'unsafe';
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      let res;
      try {
        res = await fetcher(current, { method, signal: controller.signal, redirect: 'manual' });
      } finally {
        clearTimeout(timer);
      }
      const location = res.headers.get('location');
      if (res.status < 300 || res.status >= 400 || !location) return res.status;
      current = new URL(location, current).toString();
    }
    return 'unsafe';
  };
  try {
    let status = await attempt('HEAD');
    // Some servers refuse HEAD; ask once more with GET before calling a URL dead.
    if (status === 405 || status === 501 || status === 404) status = await attempt('GET');
    return status === 'unsafe'
      ? { url, status: 'skipped', reason: 'redirects or resolves to a private address, or redirects too often' }
      : { url, status };
  } catch (e) {
    return { url, status: 'error', reason: (e as Error).name === 'AbortError' ? 'timed out' : 'could not connect' };
  }
}

/** Requests each distinct URL once, a few at a time. */
export async function checkUrls(
  urls: readonly string[],
  fetcher: Fetcher = fetch as unknown as Fetcher,
  { concurrency = CONCURRENCY, timeoutMs = TIMEOUT_MS, max = MAX_URLS, resolve = dnsResolver } = {},
): Promise<Map<string, UrlStatus>> {
  const queue = [...new Set(urls)].slice(0, max);
  const results = new Map<string, UrlStatus>();
  const workers = Array.from({ length: Math.min(concurrency, queue.length) }, async () => {
    for (let url = queue.shift(); url !== undefined; url = queue.shift()) {
      results.set(url, await probe(url, fetcher, resolve, timeoutMs));
    }
  });
  await Promise.all(workers);
  return results;
}

/** refs/dead-url (warning): links that answered 4xx/5xx (spec §8.3). Timeouts and refusals are not reported. */
export function deadUrlFindings(refs: readonly UrlRef[], statuses: ReadonlyMap<string, UrlStatus>): Finding[] {
  return refs.flatMap((r): Finding[] => {
    const s = statuses.get(r.url);
    if (!s || typeof s.status !== 'number' || s.status < 400 || NOT_DEAD.has(s.status)) return [];
    return [
      {
        rule: 'refs/dead-url',
        severity: 'warning',
        message: `${r.url} answered ${s.status}.`,
        location: { file: r.file, line: r.line },
        data: { target: r.url, status: s.status },
      },
    ];
  });
}
