import { strings } from '../../../lib/shared/strings';
import { plainOf, type Sentence } from '../../../lib/shared/sentences';
import { minimumGitVersion, type GitSearch } from './locate';

export type FoundGit = Extract<GitSearch, { readonly kind: 'found' }>;

type NoGit = Exclude<GitSearch, { readonly kind: 'found' }>;

export function needsGit(git: NoGit): Sentence {
  const needed = minimumGitVersion.join('.');
  return strings.app.needsGit(
    git.kind === 'missing'
      ? strings.app.installGit(needed)
      : strings.app.gitTooOld(git.version, git.path, needed),
  );
}

function isPromise(
  value: GitSearch | Promise<GitSearch>,
): value is Promise<GitSearch> {
  return 'then' in value && typeof value.then === 'function';
}

export class GitLocator {
  private known: GitSearch;
  private searching: Promise<GitSearch> | undefined;
  private readonly waiting: ((git: FoundGit) => void)[] = [];

  constructor(
    initial: GitSearch | Promise<GitSearch>,
    private readonly search: () => Promise<GitSearch>,
  ) {
    if (isPromise(initial)) {
      this.known = { kind: 'missing' };
      this.searching = this.track(initial);
    } else {
      this.known = initial;
    }
  }

  get git(): GitSearch {
    return this.known;
  }

  get path(): string | undefined {
    return this.known.kind === 'found' ? this.known.path : undefined;
  }

  get pending(): boolean {
    return this.searching !== undefined;
  }

  get missing(): boolean {
    return !this.pending && this.known.kind !== 'found';
  }

  pathToRun(): string {
    if (this.known.kind !== 'found') {
      throw new Error(plainOf(needsGit(this.known)));
    }
    return this.known.path;
  }

  settled(): Promise<GitSearch> {
    return this.searching ?? Promise.resolve(this.known);
  }

  located(): Promise<GitSearch> {
    if (this.known.kind === 'found') {
      return Promise.resolve(this.known);
    }
    this.searching ??= this.track(this.search());
    return this.searching;
  }

  whenFound(found: (git: FoundGit) => void): void {
    this.waiting.push(found);
  }

  whenAvailabilityChanges(changed: () => void): void {
    this.whenFound(() => changed());
    if (this.pending) {
      void this.settled().then((initial) => {
        if (initial.kind !== 'found') {
          changed();
        }
      });
    }
  }

  private track(finding: Promise<GitSearch>): Promise<GitSearch> {
    return finding
      .catch((): GitSearch => ({ kind: 'missing' }))
      .then((git) => {
        this.searching = undefined;
        this.known = git;
        if (git.kind === 'found') {
          for (const found of this.waiting.splice(0)) {
            found(git);
          }
        }
        return git;
      });
  }
}
