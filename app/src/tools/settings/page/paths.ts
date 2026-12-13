import { backgroundTools } from '../../../shell/shared/tools';
import { sides } from './values';

const oneSide = /^(.+)\.(light|dark)\.([^.]+)$/;

const toolsKey = 'tools';

export const looseSection = 'general';

const sectionKeysOf = (path: string): readonly string[] => {
  const keys = path.split('.').slice(0, -1);
  return keys.slice(0, keys[0] === toolsKey ? 2 : 1);
};

export function sectionOf(path: string): string {
  return sectionKeysOf(path).join('.') || looseSection;
}

export const parts = ['general', 'background', 'tools'] as const;

export type Part = (typeof parts)[number];

export function partOf(section: string): Part {
  if (!section.startsWith(`${toolsKey}.`)) {
    return 'general';
  }
  return backgroundTools.some((tool) => section === `${toolsKey}.${tool}`)
    ? 'background'
    : 'tools';
}

export function rowPathOf(path: string): string {
  return path.replace(oneSide, `$1.{${sides.join('|')}}.$3`);
}
