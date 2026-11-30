# FEATURES-GIT

<!-- prettier-ignore-start -->

- Reference apps: Fork, Sourcetree, GitKraken, Tower, SmartGit, Sublime Merge, GitHub Desktop and VS Code

- The git command is the usual one for the feature

## Repositories

| Feature | What it does | Git command | Tier | Fastforward | Notes |
| --- | --- | --- | --- | --- | --- |
| Open a repository | Open a folder and find the repository it is in | `git rev-parse --show-toplevel` | Core | ✅ | Without git, or one older than 2.52, it opens the folder in the commander |
| Recent repositories | Reopen a repository opened before | — | Core | ✅ |  |
| Repository groups | Group the repositories at hand in folders of one's own | — | Common | ❌ | Only the list of recent ones |
| Several repositories at once | Keep repositories open side by side | — | Common | ✅ |  |
| Restore after a restart | Reopen the repositories where they were once the app starts again | — | Common | ✅ | Not where the commits were scrolled, the merges expanded or back and forward |
| Create a repository | Start a repository in a folder | `git init` | Core | ✅ |  |
| Clone | Copy a remote repository | `git clone` | Core | ✅ |  |
| Clone options | Clone shallow, partial, one branch, or with submodules | `git clone --depth`, `--filter`, `--single-branch`, `--recurse-submodules` | Advanced | ❌ |  |
| Shallow repositories | Show a history cut off at a depth | — | Advanced | ✅ |  |
| Outside changes | Refresh when git or an editor changes the repository | — | Core | ✅ | The watchers can miss a change on a share or in WSL; F2 reads it all again |
| Large repositories | Stay fast with long histories and big diffs | — | Core | ✅ |  |
| Repository settings | Edit the name, email and other config of a repository | `git config` | Common | ❌ | Writes only the upstream of a branch |
| Open in other tools | Open the repository in a terminal, editor or file manager | — | Common | 🟡 | The file manager by Open with OS; a terminal or editor outside only from the menu of Windows |
| Maintenance | Collect garbage, repack, check integrity | `git gc`, `git maintenance`, `git fsck` | Niche | ❌ |  |

## Working tree

| Feature | What it does | Git command | Tier | Fastforward | Notes |
| --- | --- | --- | --- | --- | --- |
| Status | List the changed, added, deleted and untracked files | `git status --porcelain=v2` | Core | ✅ |  |
| Staged and unstaged apart | Show the index and the working tree separately | `git diff --cached`, `git diff` | Core | ✅ |  |
| Ignored files | List the files `.gitignore` hides | `git status --ignored` | Advanced | ❌ |  |
| Stage and unstage files | Add files to the index, or take them out | `git add`, `git restore --staged` | Core | ❌ | The staged and unstaged views are read-only |
| Stage hunks or lines | Stage part of a file | `git add -p` | Core | ❌ |  |
| Discard changes | Throw away the changes of files, hunks or lines | `git restore`, `git apply -R` | Core | ❌ |  |
| Remove untracked files | Delete files git doesn't track | `git clean` | Common | ❌ |  |
| Ignore a file | Add a path or pattern to `.gitignore` | — | Common | ❌ |  |
| Stop tracking a file | Take a file out of git, keeping it on disk | `git rm --cached` | Common | ❌ |  |
| Hide local edits | Keep edits of tracked files out of the status | `git update-index --assume-unchanged`, `--skip-worktree` | Niche | ❌ |  |
| Move and remove tracked files | Rename or delete files through git | `git mv`, `git rm` | Niche | ❌ |  |
| Symbolic links | Show links as links rather than files | — | Advanced | ✅ |  |

## Committing

| Feature | What it does | Git command | Tier | Fastforward | Notes |
| --- | --- | --- | --- | --- | --- |
| Commit | Record the staged changes | `git commit` | Core | ❌ |  |
| Message editor | Write a subject and body, with length guides | — | Core | ❌ |  |
| Amend | Change the last commit | `git commit --amend` | Core | ❌ |  |
| Sign commits | Sign with GPG or SSH | `git commit -S` | Common | ❌ |  |
| Verify signatures | Show whether a commit's signature is good | `git log --format=%G?`, `git verify-commit` | Advanced | ❌ |  |
| Trailers | Add Co-authored-by and other trailers | `git commit --trailer` | Advanced | ❌ |  |
| Fixup and squash commits | Make commits a rebase folds in | `git commit --fixup`, `--squash` | Advanced | ❌ |  |
| Commit hooks | Run pre-commit and commit-msg hooks, or skip them | `git commit --no-verify` | Common | ❌ | The hooks git runs on checkout, pull and push do run |
| Commit templates | Start the message from `commit.template` | — | Advanced | ❌ |  |
| Generated messages | Draft the message from the diff with AI | — | Common | ❌ |  |

## History and graph

| Feature | What it does | Git command | Tier | Fastforward | Notes |
| --- | --- | --- | --- | --- | --- |
| Commit list | List the commits, newest first | `git log` | Core | ✅ |  |
| Graph | Draw the lanes of branches and merges | `git log --graph` | Core | ✅ | Up to 12 lanes in 8 colors |
| All branches or one | Show every ref's history, or HEAD's only | `git log --all`, `git log HEAD` | Common | ✅ |  |
| Chosen branches | Show the history of chosen branches only | `git log <ref>...` | Common | ❌ | Solo shows HEAD's only |
| Hidden branches | Leave chosen branches out of the graph | `git log --exclude=<pattern> --all` | Advanced | ❌ |  |
| Collapsed merges | Fold the commits a merge brought in into its row | — | Advanced | ✅ |  |
| First parent | Follow the mainline only | `git log --first-parent` | Advanced | 🟡 | Collapsed merges come close |
| Sort order | Sort by date or topology | `--date-order`, `--topo-order`, `--author-date-order` | Advanced | 🟡 | Date order only |
| Ref labels | Show branches, remote branches, tags and HEAD on their commits | `git log --decorate` | Core | ✅ |  |
| Uncommitted changes in the graph | Draw the working tree as a row leading to HEAD | — | Common | ✅ |  |
| Stashes in the graph | Draw stashes on the commits they were made on | — | Common | ✅ |  |
| Commit details | Show the author, committer, date and whole message | `git show -s` | Core | 🟡 | No committer, emails or whole hash |
| Copy a hash or message | Put a commit's hash or message on the clipboard | — | Core | 🟡 | No command copies a hash |
| Jumps | Select HEAD, the upstream or the first parent | — | Common | ✅ |  |
| Back and forward | Retrace the selected commits like a browser | — | Advanced | ✅ | No list of where they went |
| Bookmarks | Keep branches, tags or commits at hand | — | Advanced | ✅ | Kept by the app for each repository, not as refs |
| Search messages and people | Find commits by message, author or committer | `git log --grep`, `--author`, `--committer` | Core | ✅ | Up to 1000 commits, listed without the graph |
| Find a hash | Go to a commit from the start of its hash | `git rev-parse --disambiguate` | Common | ✅ | Up to 20 commits a start may be |
| Branches containing a commit | List the branches and tags a commit is on | `git branch --contains`, `git tag --contains` | Advanced | ❌ |  |
| Search the content | Find commits that add or remove some text | `git log -S`, `-G` | Advanced | ❌ |  |
| Filter by date | Narrow the list to a span of dates | `git log --since`, `--until` | Advanced | ❌ |  |
| Reflog | List where HEAD and the branches have been | `git reflog` | Advanced | ❌ |  |
| Notes | Show the notes attached to commits | `git notes` | Niche | ❌ |  |
| Avatars | Show the authors' pictures | — | Common | ❌ |  |
| Links in messages | Link issue numbers and URLs in messages | — | Advanced | ❌ |  |
| Statistics | Count commits per author and over time | `git shortlog -sn` | Niche | ❌ |  |

## Diffs

| Feature | What it does | Git command | Tier | Fastforward | Notes |
| --- | --- | --- | --- | --- | --- |
| Commit diff | Show the files a commit changed and their patch | `git show` | Core | ✅ |  |
| Merge diff | Show what a merge changed | `git show --diff-merges=<format>` | Common | 🟡 | Against the first parent only, no combined diff |
| Working tree diffs | Diff the unstaged, the staged, or all against HEAD | `git diff`, `git diff --cached`, `git diff HEAD` | Core | ✅ |  |
| Compare two commits | Diff any two commits | `git diff <a> <b>` | Common | ✅ |  |
| Compare with the working tree | Diff a commit against the uncommitted changes | `git diff <a>` | Common | ✅ |  |
| Compare from the merge base | Show what a branch adds since it forked | `git diff <a>...<b>` | Common | ❌ | Comparing two tips shows the changes of both |
| Diff view | Show a diff, its layout, words, colors, whitespace, find, marks on the scrollbar and images | — | Core | ✅ |  |
| Renames and copies | Pair a moved file's old and new path | `git diff -M`, `-C` | Core | 🟡 | Renames only |
| Mode and type changes | Show changes of mode, and files that became links | — | Common | ✅ |  |
| Rendered Markdown | Show Markdown rendered | — | Niche | ✅ | In a viewer tab, not in the diff |
| Diff algorithm | Choose Myers, patience or histogram | `git diff --diff-algorithm=<name>` | Advanced | 🟡 | Always histogram |
| External diff tool | Open a diff in another app | `git difftool` | Common | ❌ |  |
| Diff drivers | Diff through the drivers and filters of `.gitattributes` | `git diff --ext-diff`, `--textconv` | Niche | ❌ | Turned off with `--no-ext-diff --no-textconv` |

## Files

| Feature | What it does | Git command | Tier | Fastforward | Notes |
| --- | --- | --- | --- | --- | --- |
| Browse a revision | List every file of a commit | `git ls-tree -r` | Common | ✅ |  |
| A file at a revision | Show a file as a commit has it | `git show <rev>:<path>` | Common | ✅ |  |
| Filter the files | Narrow the files to those matching a search | — | Common | ✅ |  |
| Tree or list | Show the files as a tree of folders or as a flat list | — | Common | 🟡 | A tree only |
| File history | List the commits that changed a file | `git log --follow -- <path>` | Core | 🟡 | In the Version button of the viewer; no list in git |
| Blame | Show who last changed each line | `git blame` | Core | ❌ |  |
| Line history | List the commits that changed some lines | `git log -L` | Advanced | ❌ |  |
| Restore a file | Put back a file as a revision has it | `git restore --source=<rev> -- <path>` | Common | ❌ |  |
| Save a file | Save a file as a revision has it | `git show <rev>:<path>` | Advanced | ❌ |  |
| Open a file | Open a file in an editor, or show it in its folder | — | Common | ✅ | From the menu of its path; the version of a commit or the index only in the viewer |

## Branches

| Feature | What it does | Git command | Tier | Fastforward | Notes |
| --- | --- | --- | --- | --- | --- |
| Local branches | List the local branches | `git branch` | Core | ✅ |  |
| Remote branches | List the remote branches | `git branch -r` | Core | ✅ |  |
| Switch | Check out a branch | `git switch` | Core | ✅ | Never overwrites ignored files |
| Check out a remote branch | Make a local branch that tracks it | `git switch -c <name> --track <remote>/<name>` | Core | ✅ |  |
| Check out a commit | Detach HEAD at a commit or tag | `git switch --detach` | Common | ✅ |  |
| Carry changes | Keep the local changes when switching | `git switch --merge` | Common | ❌ | Says why git refused |
| Create | Make a branch | `git branch`, `git switch -c` | Core | ❌ |  |
| Rename | Rename a branch | `git branch -m` | Core | ❌ |  |
| Delete | Delete a branch | `git branch -d`, `-D` | Core | ❌ |  |
| Delete a remote branch | Delete a branch on its remote | `git push --delete` | Common | ❌ |  |
| Merged branches | List the branches merged into another, to delete them | `git branch --merged` | Advanced | ❌ |  |
| Upstream | Set or unset the branch a branch tracks | `git branch --set-upstream-to`, `--unset-upstream` | Common | 🟡 | Set by checking out a remote branch or publishing; never changed or unset |
| Ahead and behind | Count the commits to pull and to push | `git rev-list --left-right --count` | Core | ✅ | Since the last fetch |
| Fast-forward another branch | Move a branch that isn't checked out to its upstream | `git fetch . <upstream>:<branch>` | Advanced | ✅ |  |
| Find a branch | Search the branches | — | Common | ✅ |  |
| Branching models | Start and finish features and releases | `git flow` | Common | ❌ |  |

## Tags

| Feature | What it does | Git command | Tier | Fastforward | Notes |
| --- | --- | --- | --- | --- | --- |
| Tags | List the tags | `git tag` | Core | ✅ |  |
| Remote tags | Show the tags each remote has | `git ls-remote --tags` | Advanced | ✅ | Listed after each fetch and kept by the app, not as refs |
| Push a tag | Send a tag to a remote | `git push <remote> <tag>` | Core | ✅ | Refused when the remote has it on another commit |
| Push all tags | Send every tag, or those of pushed commits | `git push --tags`, `--follow-tags` | Common | ❌ |  |
| Create | Make a lightweight or annotated tag | `git tag`, `git tag -a` | Core | ❌ |  |
| Signed tags | Sign a tag, or verify one | `git tag -s`, `git tag -v` | Advanced | ❌ |  |
| Delete | Delete a tag | `git tag -d` | Core | ❌ |  |
| Delete a remote tag | Delete a tag on a remote | `git push --delete <remote> <tag>` | Common | ❌ |  |
| Prune tags | Delete the tags deleted on a remote | `git fetch --prune-tags` | Advanced | ❌ | The remote tags are listed afresh after each fetch |
| Tag message | Show an annotated tag's message | `git tag -n` | Common | ❌ |  |

## Remotes

| Feature | What it does | Git command | Tier | Fastforward | Notes |
| --- | --- | --- | --- | --- | --- |
| Remotes | List the remotes and their URLs | `git remote -v` | Core | 🟡 | Remote branches grouped by remote; no URLs |
| Manage remotes | Add, rename and remove remotes, change their URLs | `git remote add`, `rename`, `remove`, `set-url` | Common | ❌ |  |
| Fetch | Fetch every remote | `git fetch --all` | Core | ✅ |  |
| Fetch one remote | Fetch a chosen remote | `git fetch <remote>` | Common | ❌ |  |
| Prune | Drop the branches deleted on the remote | `git fetch --prune` | Common | ✅ | Only for remotes whose fetch writes into `refs/remotes` |
| Fetch in the background | Fetch every few minutes | — | Common | ✅ | Of repositories fetched by hand once or cloned here, never an ext remote |
| Fetch status | Show when the last fetch ran, and whether it failed | — | Advanced | ✅ |  |
| Pull by fast-forward | Fetch, then fast-forward to the upstream | `git pull --ff-only` | Core | ✅ | Says why when ahead or diverged |
| Pull by merging | Fetch, then merge the upstream | `git pull --no-rebase` | Core | ❌ |  |
| Pull by rebasing | Fetch, then rebase onto the upstream | `git pull --rebase` | Core | ❌ |  |
| Push | Send the new commits to the upstream | `git push` | Core | ✅ | Not by `remote.<name>.push` |
| Publish | Push a branch without an upstream and track it | `git push -u <remote> <branch>` | Core | ✅ | With a single remote only |
| Choose the remote | Pick the remote to push or publish to | — | Common | ❌ | Says it's unclear with several remotes |
| Force push | Overwrite the remote branch | `git push --force-with-lease` | Common | ❌ | Refuses to push a diverged branch |
| Push another branch | Push a branch that isn't checked out | `git push <remote> <branch>` | Advanced | ✅ |  |
| Sync | Pull, then push, in one step | `git pull`, `git push` | Advanced | ❌ |  |
| Progress | Show how far a transfer got, and stop it | `--progress` | Common | 🟡 | A clone only; a fetch or push shows no progress and can't be stopped |
| Authentication | Sign in to remotes | credential helpers, SSH agent | Core | 🟡 | Through git's credential helpers and SSH, never a terminal prompt |
| Credentials and keys | Store tokens, make SSH keys | — | Common | ❌ |  |

## Merging and rewriting

| Feature | What it does | Git command | Tier | Fastforward | Notes |
| --- | --- | --- | --- | --- | --- |
| Merge | Merge a branch into the checked-out one | `git merge` | Core | ❌ |  |
| Squash merge | Merge a branch as one commit | `git merge --squash` | Advanced | ❌ |  |
| Rebase | Move commits onto another base | `git rebase` | Core | ❌ |  |
| Interactive rebase | Reorder, squash, edit, reword or drop commits | `git rebase -i` | Common | ❌ |  |
| Cherry-pick | Copy commits onto the checked-out branch | `git cherry-pick` | Core | ❌ |  |
| Revert | Make a commit that undoes another | `git revert` | Core | ❌ |  |
| Reset | Move the branch to a commit, softly, mixed or hard | `git reset` | Common | ❌ |  |
| Reword | Change the message of an older commit | `git rebase -i` | Common | ❌ |  |
| Drag and drop | Merge, rebase or cherry-pick by dragging | — | Advanced | ❌ |  |
| Operation in progress | Show a merge, rebase, cherry-pick, revert or bisect under way, and continue, skip or abort it | `--continue`, `--skip`, `--abort` | Core | ❌ |  |
| Undo | Undo the last operation | `git reflog`, `git reset` | Advanced | ❌ |  |

## Conflicts

| Feature | What it does | Git command | Tier | Fastforward | Notes |
| --- | --- | --- | --- | --- | --- |
| Conflicted files | List and mark the files in conflict | `git ls-files -u` | Core | 🟡 | Marked and diffed; not resolved in the app |
| Ours or theirs | Resolve a file by taking one side | `git checkout --ours`, `--theirs` | Common | ❌ |  |
| Merge editor | Resolve in a three-way editor | — | Common | ❌ |  |
| External merge tool | Resolve in another app | `git mergetool` | Common | ❌ |  |
| Mark resolved | Stage a resolved file | `git add` | Core | ❌ |  |
| Reuse resolutions | Replay resolutions recorded before | `git rerere` | Niche | ❌ |  |

## Stashes

| Feature | What it does | Git command | Tier | Fastforward | Notes |
| --- | --- | --- | --- | --- | --- |
| Stashes | List the stashes | `git stash list` | Core | ✅ |  |
| A stash's changes | Show the files and diff of a stash | `git stash show -p` | Common | ✅ |  |
| Stash | Stash the changes, with a message, untracked files or the index kept | `git stash push -m`, `-u`, `-k` | Core | ❌ |  |
| Stash some files | Stash chosen files only | `git stash push -- <path>` | Advanced | ❌ |  |
| Apply or pop | Bring a stash back, keeping or dropping it | `git stash apply`, `pop` | Core | ❌ |  |
| Drop | Delete a stash, or all | `git stash drop`, `clear` | Core | ❌ |  |
| Branch from a stash | Make a branch where a stash was made and apply it | `git stash branch` | Niche | ❌ |  |

## Worktrees

| Feature | What it does | Git command | Tier | Fastforward | Notes |
| --- | --- | --- | --- | --- | --- |
| Worktrees | List a repository's worktrees | `git worktree list` | Common | ✅ |  |
| Switch worktrees | Move between worktrees | — | Common | ✅ |  |
| Branches in other worktrees | Know where a branch is checked out | — | Common | ✅ |  |
| Add | Make a worktree | `git worktree add` | Common | ❌ |  |
| Remove | Delete a worktree, or prune missing ones | `git worktree remove`, `prune` | Common | ❌ |  |
| Lock and move | Lock a worktree, or move it | `git worktree lock`, `move` | Niche | ❌ |  |

## Submodules and large files

| Feature | What it does | Git command | Tier | Fastforward | Notes |
| --- | --- | --- | --- | --- | --- |
| Submodule changes | Show the commits a submodule moved between | `git diff --submodule` | Common | 🟡 | Untracked content inside left out |
| Open a submodule | Go into a submodule from its parent | — | Common | 🟡 | Only by Open with Git in the menu of its path in the working tree, not of a commit |
| Init and update | Clone and check out the submodules | `git submodule update --init --recursive` | Common | ❌ |  |
| Add and remove | Add or remove a submodule | `git submodule add`, `git rm` | Advanced | ❌ |  |
| Subtrees | Merge and split subtrees | `git subtree` | Niche | ❌ |  |
| Git LFS | Show, fetch and lock LFS files | `git lfs` | Common | ❌ |  |

## More git

| Feature | What it does | Git command | Tier | Fastforward | Notes |
| --- | --- | --- | --- | --- | --- |
| Bisect | Find the commit that brought a bug in | `git bisect` | Advanced | ❌ |  |
| Patches | Export diffs or commits as patches, and apply them | `git diff`, `git format-patch`, `git am`, `git apply` | Advanced | ❌ |  |
| Sparse checkout | Check out some folders only | `git sparse-checkout` | Niche | ❌ |  |
| Archive | Export a revision as a zip or tarball | `git archive` | Niche | ❌ |  |
| Hooks | List and edit the hooks | — | Niche | ❌ |  |
| Range diff | Compare two versions of a series of commits | `git range-diff` | Niche | ❌ |  |
| Any command | Run a git command from the app | — | Advanced | ❌ |  |
| Custom commands | Run commands of one's own on a repository, branch or commit | — | Advanced | ❌ |  |
| Command log | Show the git commands the app ran and what they printed | — | Common | ❌ |  |

## Hosting

| Feature | What it does | Git command | Tier | Fastforward | Notes |
| --- | --- | --- | --- | --- | --- |
| Accounts | Sign in to GitHub, GitLab, Bitbucket or Azure DevOps | — | Common | ❌ |  |
| Clone from an account | Pick a repository of the account to clone | — | Common | ❌ |  |
| Publish a repository | Make a repository on the host and push this one to it | — | Advanced | ❌ |  |
| Pull requests | List, make, check out and review pull requests | — | Common | ❌ |  |
| Open on the web | Open a commit, branch or file on the host | — | Common | ❌ |  |
| Checks | Show the CI status of commits | — | Advanced | ❌ |  |
| Issues | Link and show issues | — | Advanced | ❌ |  |

## App

| Feature | What it does | Git command | Tier | Fastforward | Notes |
| --- | --- | --- | --- | --- | --- |
| Identities | Commit as different people per repository or folder | — | Advanced | ❌ |  |

<!-- prettier-ignore-end -->
