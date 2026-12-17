const name = 'Fastforward';
const slug = 'fastforward';
const command = 'ff';
const owner = 'Anarkin';
const repo = 'Fastforward';

const identifier = slug.replaceAll('-', '_');
const repository = `https://github.com/${owner}/${repo}`;

export const brand = {
  name,
  slug,
  command,
  owner,
  repo,
  identifier,
  envPrefix: `${identifier.toUpperCase()}_`,
  id: `io.github.${owner.toLowerCase()}.${slug}`,
  repository,
  releases: `${repository}/releases`,
  authorSite: 'https://adamlengyel.com',
} as const;
