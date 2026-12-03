import { BlockList, isIP } from 'node:net';
import { isWebLink } from '../shared/webLinks';

export type Fetched = Response | { readonly moved: string };

export type PageFetch = (url: string, signal: AbortSignal) => Promise<Fetched>;

export interface Reach {
  readonly fetchPage: PageFetch;
  readonly lookup: (host: string) => Promise<readonly string[]>;
  readonly wait?: number;
}

export const waitMilliseconds = 10_000;

const mostMoves = 5;

const unreachable = new BlockList();

for (const [address, prefix] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['224.0.0.0', 3],
] as const) {
  unreachable.addSubnet(address, prefix, 'ipv4');
}

for (const [address, prefix] of [
  ['::', 127],
  ['fc00::', 7],
  ['fe80::', 10],
  ['ff00::', 8],
] as const) {
  unreachable.addSubnet(address, prefix, 'ipv6');
}

function onTheWeb(address: string): boolean {
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(address)?.[1];
  const plain = mapped ?? address;
  const family = isIP(plain);
  return (
    family !== 0 && !unreachable.check(plain, family === 4 ? 'ipv4' : 'ipv6')
  );
}

async function reachable(
  url: string,
  lookup: Reach['lookup'],
): Promise<boolean> {
  const host = URL.parse(url)?.hostname.replace(/^\[(.*)\]$/, '$1');
  if (host === undefined || host === '' || !isWebLink(url)) {
    return false;
  }
  const addresses = await lookup(host);
  return addresses.length > 0 && addresses.every(onTheWeb);
}

const noBody = new Set([204, 205]);

export const answered = (status: number): boolean =>
  status >= 200 && status < 300 && !noBody.has(status);

export function pageRequest(url: string): {
  readonly url: string;
  readonly redirect: 'manual';
  readonly credentials: 'omit';
  readonly useSessionCookies: false;
} {
  return {
    url,
    redirect: 'manual',
    credentials: 'omit',
    useSessionCookies: false,
  };
}

export async function reachedOnTheWeb(
  url: string,
  { fetchPage, lookup }: Reach,
  signal: AbortSignal,
): Promise<Response | undefined> {
  let at = url;
  for (let moves = 0; moves <= mostMoves; moves++) {
    if (!(await reachable(at, lookup))) {
      return undefined;
    }
    const fetched = await fetchPage(at, signal);
    if (!('moved' in fetched)) {
      return fetched;
    }
    at = new URL(fetched.moved, at).href;
  }
  return undefined;
}
