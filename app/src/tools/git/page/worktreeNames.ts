import { nameProblem } from '../shared/clone';

const driveRoot = /^[A-Za-z]:[\\/]+$/;
const uncShareRoot = /^[\\/]{2}[^\\/]+[\\/][^\\/]+[\\/]*$/;

function stripTrailingSeparators(folder: string): string {
  if (folder === '/' || driveRoot.test(folder) || uncShareRoot.test(folder)) {
    return folder;
  }
  return folder.replace(/[\\/]+$/, '');
}

export function parentFolderOf(folder: string): string {
  const clean = stripTrailingSeparators(folder);
  if (clean === '/' || driveRoot.test(clean) || uncShareRoot.test(clean)) {
    return clean;
  }
  const slash = Math.max(clean.lastIndexOf('/'), clean.lastIndexOf('\\'));
  if (slash === -1) {
    return clean;
  }
  const parent = clean.slice(0, slash);
  if (parent === '') {
    return '/';
  }
  if (/^[A-Za-z]:$/.test(parent)) {
    return `${parent}${clean[slash]}`;
  }
  return parent;
}

export function folderNameOf(folder: string): string {
  const clean = stripTrailingSeparators(folder);
  const slash = Math.max(clean.lastIndexOf('/'), clean.lastIndexOf('\\'));
  return slash === -1 ? clean : clean.slice(slash + 1);
}

export function remoteBranchShortName(
  fullName: string,
  remote: string | undefined,
): string {
  if (remote !== undefined && fullName.startsWith(`${remote}/`)) {
    return fullName.slice(remote.length + 1);
  }
  const slash = fullName.indexOf('/');
  return slash === -1 ? fullName : fullName.slice(slash + 1);
}

export function suggestedWorktreeName(
  repoFolder: string,
  label: string,
): string {
  const slug = label
    .trim()
    .replace(/[<>:"/\\|?*\s]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^[-.]+|[-.]+$/g, '');
  if (slug === '') {
    return '';
  }
  const base = repoFolder.trim();
  const candidate = base === '' ? slug : `${base}-${slug}`;
  return nameProblem(candidate) === undefined ? candidate : '';
}
