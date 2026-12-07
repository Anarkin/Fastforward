import { BlockList, isIP } from 'node:net';
import { isWebLink } from '../shared/webLinks';

export type Fetched = Response | { readonly moved: string };

export type PageFetch = (
  url: string,
  signal: AbortSignal,
  addresses: readonly string[],
) => Promise<Fetched>;

export interface Reach {
  readonly fetchPage: PageFetch;
  readonly lookup: (host: string) => Promise<readonly string[]>;
  readonly wait?: number;
}

export const waitMilliseconds = 10_000;

const mostMoves = 5;

const unreachableIpv4 = new BlockList();

for (const [address, prefix] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.0.2.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['198.51.100.0', 24],
  ['203.0.113.0', 24],
  ['224.0.0.0', 3],
] as const) {
  unreachableIpv4.addSubnet(address, prefix, 'ipv4');
}

const unreachableIpv6 = new BlockList();

for (const [address, prefix] of [
  ['::', 96],
  ['::ffff:0:0', 96],
  ['::ffff:0:0:0', 96],
  ['64:ff9b::', 96],
  ['64:ff9b:1::', 48],
  ['100::', 64],
  ['2001::', 32],
  ['2001:2::', 48],
  ['2001:db8::', 32],
  ['2002::', 16],
  ['fc00::', 7],
  ['fe80::', 10],
  ['fec0::', 10],
  ['ff00::', 8],
] as const) {
  unreachableIpv6.addSubnet(address, prefix, 'ipv6');
}

function onTheWeb(address: string): boolean {
  const family = isIP(address);
  return (
    (family === 4 && !unreachableIpv4.check(address, 'ipv4')) ||
    (family === 6 && !unreachableIpv6.check(address, 'ipv6'))
  );
}

async function lookupWithin(
  host: string,
  lookup: Reach['lookup'],
  signal: AbortSignal,
): Promise<readonly string[] | undefined> {
  if (signal.aborted) {
    return undefined;
  }
  const looking = lookup(host);
  looking.catch(() => undefined);
  let onAbort: (() => void) | undefined;
  try {
    return await Promise.race([
      looking,
      new Promise<undefined>((resolve) => {
        onAbort = () => resolve(undefined);
        signal.addEventListener('abort', onAbort, { once: true });
      }),
    ]);
  } finally {
    if (onAbort !== undefined) {
      signal.removeEventListener('abort', onAbort);
    }
  }
}

async function reachable(
  url: string,
  lookup: Reach['lookup'],
  signal: AbortSignal,
): Promise<readonly string[] | undefined> {
  const host = URL.parse(url)?.hostname.replace(/^\[(.*)\]$/, '$1');
  if (host === undefined || host === '' || !isWebLink(url)) {
    return undefined;
  }
  const addresses = await lookupWithin(host, lookup, signal);
  return addresses !== undefined &&
    addresses.length > 0 &&
    addresses.every(onTheWeb)
    ? addresses
    : undefined;
}

const noBody = new Set([204, 205]);

export const answered = (status: number): boolean =>
  status >= 200 && status < 300 && !noBody.has(status);

export async function reachedOnTheWeb(
  url: string,
  { fetchPage, lookup }: Reach,
  signal: AbortSignal,
): Promise<Response | undefined> {
  let at = url;
  for (let moves = 0; moves <= mostMoves; moves++) {
    const addresses = await reachable(at, lookup, signal);
    if (addresses === undefined || signal.aborted) {
      return undefined;
    }
    const fetched = await fetchPage(at, signal, addresses);
    if (!('moved' in fetched)) {
      return fetched;
    }
    const next = URL.parse(fetched.moved, at);
    if (next === null) {
      return undefined;
    }
    at = next.href;
  }
  return undefined;
}
