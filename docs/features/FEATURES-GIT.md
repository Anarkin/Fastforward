# FEATURES-GIT

<!-- prettier-ignore-start -->

- Reference apps: Fork, Sourcetree, GitKraken, Tower, SmartGit, Sublime Merge, GitHub Desktop and VS Code

- The git command is the usual one for the feature

## Repositories

| Feature | What it does | Git command | Tier | Fastforward | Notes |
| --- | --- | --- | --- | --- | --- |
| Open a repository | Open a folder and find the repository it is in | `git rev-parse --show-toplevel` | Core | ✅ Yes | Without git, or one older than 2.52, it opens the folder in the commander |
| Recent repositories | Reopen a repository opened before | — | Core | ✅ Yes |  |
| Repository groups | Group the repositories at hand in folders of one's own | — | Common | ❌ No | Only the list of recent ones |
| Several repositories at once | Keep repositories open side by side | — | Common | ✅ Yes |  |
| Restore after a restart | Reopen the repositories where they were once the app starts again | — | Common | ✅ Yes | Not where the commits were scrolled, the merges expanded or back and forward |
| Create a repository | Start a repository in a folder | `git init` | Core | ✅ Yes |  |
| Clone | Copy a remote repository | `git clone` | Core | ✅ Yes |  |
| Clone options | Clone shallow, partial, one branch, or with submodules | `git clone --depth`, `--filter`, `--single-branch`, `--recurse-submodules` | Advanced | ❌ No |  |
| Shallow repositories | Show a history cut off at a depth | — | Advanced | ✅ Yes |  |
| Outside changes | Refresh when git or an editor changes the repository | — | Core | ✅ Yes | The watchers can miss a change on a share or in WSL; F2 reads it all again |
| Large repositories | Stay fast with long histories and big diffs | — | Core | ✅ Yes |  |
| Repository settings | Edit the name, email and other config of a repository | `git config` | Common | ❌ No | Writes only the upstream of a branch |
| Open in other tools | Open the repository in a terminal, editor or file manager | — | Common | 🟡 Partial | The file manager by Open with OS; a terminal or editor outside only from the menu of Windows |
| Maintenance | Collect garbage, repack, check integrity | `git gc`, `git maintenance`, `git fsck` | Niche | ❌ No |  |

## Working tree

| Feature | What it does | Git command | Tier | Fastforward | Notes |
| --- | --- | --- | --- | --- | --- |
| Status | List the changed, added, deleted and untracked files | `git status --porcelain=v2` | Core | ✅ Yes |  |
| Staged and unstaged apart | Show the index and the working tree separately | `git diff --cached`, `git diff` | Core | ✅ Yes |  |
| Ignored files | List the files `.gitignore` hides | `git status --ignored` | Advanced | ❌ No |  |
| Stage and unstage files | Add files to the index, or take them out | `git add`, `git restore --staged` | Core | ❌ No | The staged and unstaged views are read-only |
| Stage hunks or lines | Stage part of a file | `git add -p` | Core | ❌ No |  |
| Discard changes | Throw away the changes of files, hunks or lines | `git restore`, `git apply -R` | Core | ❌ No |  |
| Remove untracked files | Delete files git doesn't track | `git clean` | Common | ❌ No |  |
| Ignore a file | Add a path or pattern to `.gitignore` | — | Common | ❌ No |  |
| Stop tracking a file | Take a file out of git, keeping it on disk | `git rm --cached` | Common | ❌ No |  |
| Hide local edits | Keep edits of tracked files out of the status | `git update-index --assume-unchanged`, `--skip-worktree` | Niche | ❌ No |  |
| Move and remove tracked files | Rename or delete files through git | `git mv`, `git rm` | Niche | ❌ No |  |
| Symbolic links | Show links as links rather than files | — | Advanced | ✅ Yes |  |

## Committing

| Feature | What it does | Git command | Tier | Fastforward | Notes |
| --- | --- | --- | --- | --- | --- |
| Commit | Record the staged changes | `git commit` | Core | ❌ No |  |
| Message editor | Write a subject and body, with length guides | — | Core | ❌ No |  |
| Amend | Change the last commit | `git commit --amend` | Core | ❌ No |  |
| Sign commits | Sign with GPG or SSH | `git commit -S` | Common | ❌ No |  |
| Verify signatures | Show whether a commit's signature is good | `git log --format=%G?`, `git verify-commit` | Advanced | ❌ No |  |
| Trailers | Add Co-authored-by and other trailers | `git commit --trailer` | Advanced | ❌ No |  |
| Fixup and squash commits | Make commits a rebase folds in | `git commit --fixup`, `--squash` | Advanced | ❌ No |  |
| Commit hooks | Run pre-commit and commit-msg hooks, or skip them | `git commit --no-verify` | Common | ❌ No | The hooks git runs on checkout, pull and push do run |
| Commit templates | Start the message from `commit.template` | — | Advanced | ❌ No |  |
| Generated messages | Draft the message from the diff with AI | — | Common | ❌ No |  |

## History and graph

| Feature | What it does | Git command | Tier | Fastforward | Notes |
| --- | --- | --- | --- | --- | --- |
| Commit list | List the commits, newest first | `git log` | Core | ✅ Yes |  |
| Graph | Draw the lanes of branches and merges | `git log --graph` | Core | ✅ Yes | Up to 12 lanes in 8 colors |
| All branches or one | Show every ref's history, or HEAD's only | `git log --all`, `git log HEAD` | Common | ✅ Yes |  |
| Chosen branches | Show the history of chosen branches only | `git log <ref>...` | Common | ❌ No | Solo shows HEAD's only |
| Hidden branches | Leave chosen branches out of the graph | `git log --exclude=<pattern> --all` | Advanced | ❌ No |  |
| Collapsed merges | Fold the commits a merge brought in into its row | — | Advanced | ✅ Yes |  |
| First parent | Follow the mainline only | `git log --first-parent` | Advanced | 🟡 Partial | Collapsed merges come close |
| Sort order | Sort by date or topology | `--date-order`, `--topo-order`, `--author-date-order` | Advanced | 🟡 Partial | Date order only |
| Ref labels | Show branches, remote branches, tags and HEAD on their commits | `git log --decorate` | Core | ✅ Yes |  |
| Uncommitted changes in the graph | Draw the working tree as a row leading to HEAD | — | Common | ✅ Yes |  |
| Stashes in the graph | Draw stashes on the commits they were made on | — | Common | ✅ Yes |  |
| Commit details | Show the author, committer, date and whole message | `git show -s` | Core | 🟡 Partial | No committer, emails or whole hash |
| Copy a hash or message | Put a commit's hash or message on the clipboard | — | Core | 🟡 Partial | No command copies a hash |
| Jumps | Select HEAD, the upstream or the first parent | — | Common | ✅ Yes |  |
| Back and forward | Retrace the selected commits like a browser | — | Advanced | ✅ Yes | No list of where they went |
| Bookmarks | Keep branches, tags or commits at hand | — | Advanced | ✅ Yes | Kept by the app for each repository, not as refs |
| Search messages and people | Find commits by message, author or committer | `git log --grep`, `--author`, `--committer` | Core | ✅ Yes | Up to 1000 commits, listed without the graph |
| Find a hash | Go to a commit from the start of its hash | `git rev-parse --disambiguate` | Common | ✅ Yes | Up to 20 commits a start may be |
| Branches containing a commit | List the branches and tags a commit is on | `git branch --contains`, `git tag --contains` | Advanced | ❌ No |  |
| Search the content | Find commits that add or remove some text | `git log -S`, `-G` | Advanced | ❌ No |  |
| Filter by date | Narrow the list to a span of dates | `git log --since`, `--until` | Advanced | ❌ No |  |
| Reflog | List where HEAD and the branches have been | `git reflog` | Advanced | ❌ No |  |
| Notes | Show the notes attached to commits | `git notes` | Niche | ❌ No |  |
| Avatars | Show the authors' pictures | — | Common | ❌ No |  |
| Links in messages | Link issue numbers and URLs in messages | — | Advanced | ❌ No |  |
| Statistics | Count commits per author and over time | `git shortlog -sn` | Niche | ❌ No |  |

## Diffs

| Feature | What it does | Git command | Tier | Fastforward | Notes |
| --- | --- | --- | --- | --- | --- |
| Commit diff | Show the files a commit changed and their patch | `git show` | Core | ✅ Yes |  |
| Merge diff | Show what a merge changed | `git show --diff-merges=<format>` | Common | 🟡 Partial | Against the first parent only, no combined diff |
| Working tree diffs | Diff the unstaged, the staged, or all against HEAD | `git diff`, `git diff --cached`, `git diff HEAD` | Core | ✅ Yes |  |
| Compare two commits | Diff any two commits | `git diff <a> <b>` | Common | ✅ Yes |  |
| Compare with the working tree | Diff a commit against the uncommitted changes | `git diff <a>` | Common | ✅ Yes |  |
| Compare from the merge base | Show what a branch adds since it forked | `git diff <a>...<b>` | Common | ❌ No | Comparing two tips shows the changes of both |
| Diff view | Show a diff, its layout, words, colors, whitespace, find, marks on the scrollbar and images | — | Core | ✅ Yes |  |
| Renames and copies | Pair a moved file's old and new path | `git diff -M`, `-C` | Core | 🟡 Partial | Renames only |
| Mode and type changes | Show changes of mode, and files that became links | — | Common | ✅ Yes |  |
| Rendered Markdown | Show Markdown rendered | — | Niche | ✅ Yes | In a viewer tab, not in the diff |
| Diff algorithm | Choose Myers, patience or histogram | `git diff --diff-algorithm=<name>` | Advanced | 🟡 Partial | Always histogram |
| External diff tool | Open a diff in another app | `git difftool` | Common | ❌ No |  |
| Diff drivers | Diff through the drivers and filters of `.gitattributes` | `git diff --ext-diff`, `--textconv` | Niche | ❌ No | Turned off with `--no-ext-diff --no-textconv` |

## Files

| Feature | What it does | Git command | Tier | Fastforward | Notes |
| --- | --- | --- | --- | --- | --- |
| Browse a revision | List every file of a commit | `git ls-tree -r` | Common | ✅ Yes |  |
| A file at a revision | Show a file as a commit has it | `git show <rev>:<path>` | Common | ✅ Yes |  |
| Filter the files | Narrow the files to those matching a search | — | Common | ✅ Yes |  |
| Tree or list | Show the files as a tree of folders or as a flat list | — | Common | 🟡 Partial | A tree only |
| File history | List the commits that changed a file | `git log --follow -- <path>` | Core | 🟡 Partial | In the Version button of the viewer; no list in git |
| Blame | Show who last changed each line | `git blame` | Core | ❌ No |  |
| Line history | List the commits that changed some lines | `git log -L` | Advanced | ❌ No |  |
| Restore a file | Put back a file as a revision has it | `git restore --source=<rev> -- <path>` | Common | ❌ No |  |
| Save a file | Save a file as a revision has it | `git show <rev>:<path>` | Advanced | ❌ No |  |
| Open a file | Open a file in an editor, or show it in its folder | — | Common | ✅ Yes | From the menu of its path; the version of a commit or the index only in the viewer |

## Branches

| Feature | What it does | Git command | Tier | Fastforward | Notes |
| --- | --- | --- | --- | --- | --- |
| Local branches | List the local branches | `git branch` | Core | ✅ Yes |  |
| Remote branches | List the remote branches | `git branch -r` | Core | ✅ Yes |  |
| Switch | Check out a branch | `git switch` | Core | ✅ Yes | Never overwrites ignored files |
| Check out a remote branch | Make a local branch that tracks it | `git switch -c <name> --track <remote>/<name>` | Core | ✅ Yes |  |
| Check out a commit | Detach HEAD at a commit or tag | `git switch --detach` | Common | ✅ Yes |  |
| Carry changes | Keep the local changes when switching | `git switch --merge` | Common | ❌ No | Says why git refused |
| Create | Make a branch | `git branch`, `git switch -c` | Core | ❌ No |  |
| Rename | Rename a branch | `git branch -m` | Core | ❌ No |  |
| Delete | Delete a branch | `git branch -d`, `-D` | Core | ❌ No |  |
| Delete a remote branch | Delete a branch on its remote | `git push --delete` | Common | ❌ No |  |
| Merged branches | List the branches merged into another, to delete them | `git branch --merged` | Advanced | ❌ No |  |
| Upstream | Set or unset the branch a branch tracks | `git branch --set-upstream-to`, `--unset-upstream` | Common | 🟡 Partial | Set by checking out a remote branch or publishing; never changed or unset |
| Ahead and behind | Count the commits to pull and to push | `git rev-list --left-right --count` | Core | ✅ Yes | Since the last fetch |
| Fast-forward another branch | Move a branch that isn't checked out to its upstream | `git fetch . <upstream>:<branch>` | Advanced | ✅ Yes |  |
| Find a branch | Search the branches | — | Common | ✅ Yes |  |
| Branching models | Start and finish features and releases | `git flow` | Common | ❌ No |  |

## Tags

| Feature | What it does | Git command | Tier | Fastforward | Notes |
| --- | --- | --- | --- | --- | --- |
| Tags | List the tags | `git tag` | Core | ✅ Yes |  |
| Remote tags | Show the tags each remote has | `git ls-remote --tags` | Advanced | ✅ Yes | Listed after each fetch and kept by the app, not as refs |
| Push a tag | Send a tag to a remote | `git push <remote> <tag>` | Core | ✅ Yes | Refused when the remote has it on another commit |
| Push all tags | Send every tag, or those of pushed commits | `git push --tags`, `--follow-tags` | Common | ❌ No |  |
| Create | Make a lightweight or annotated tag | `git tag`, `git tag -a` | Core | ❌ No |  |
| Signed tags | Sign a tag, or verify one | `git tag -s`, `git tag -v` | Advanced | ❌ No |  |
| Delete | Delete a tag | `git tag -d` | Core | ❌ No |  |
| Delete a remote tag | Delete a tag on a remote | `git push --delete <remote> <tag>` | Common | ❌ No |  |
| Prune tags | Delete the tags deleted on a remote | `git fetch --prune-tags` | Advanced | ❌ No | The remote tags are listed afresh after each fetch |
| Tag message | Show an annotated tag's message | `git tag -n` | Common | ❌ No |  |

## Remotes

| Feature | What it does | Git command | Tier | Fastforward | Notes |
| --- | --- | --- | --- | --- | --- |
| Remotes | List the remotes and their URLs | `git remote -v` | Core | 🟡 Partial | Remote branches grouped by remote; no URLs |
| Manage remotes | Add, rename and remove remotes, change their URLs | `git remote add`, `rename`, `remove`, `set-url` | Common | ❌ No |  |
| Fetch | Fetch every remote | `git fetch --all` | Core | ✅ Yes |  |
| Fetch one remote | Fetch a chosen remote | `git fetch <remote>` | Common | ❌ No |  |
| Prune | Drop the branches deleted on the remote | `git fetch --prune` | Common | ✅ Yes | Only for remotes whose fetch writes into `refs/remotes` |
| Fetch in the background | Fetch every few minutes | — | Common | ✅ Yes | Of repositories fetched by hand once or cloned here, never an ext remote |
| Fetch status | Show when the last fetch ran, and whether it failed | — | Advanced | ✅ Yes |  |
| Pull by fast-forward | Fetch, then fast-forward to the upstream | `git pull --ff-only` | Core | ✅ Yes | Says why when ahead or diverged |
| Pull by merging | Fetch, then merge the upstream | `git pull --no-rebase` | Core | ❌ No |  |
| Pull by rebasing | Fetch, then rebase onto the upstream | `git pull --rebase` | Core | ❌ No |  |
| Push | Send the new commits to the upstream | `git push` | Core | ✅ Yes | Not by `remote.<name>.push` |
| Publish | Push a branch without an upstream and track it | `git push -u <remote> <branch>` | Core | ✅ Yes | With a single remote only |
| Choose the remote | Pick the remote to push or publish to | — | Common | ❌ No | Says it's unclear with several remotes |
| Force push | Overwrite the remote branch | `git push --force-with-lease` | Common | ❌ No | Refuses to push a diverged branch |
| Push another branch | Push a branch that isn't checked out | `git push <remote> <branch>` | Advanced | ✅ Yes |  |
| Sync | Pull, then push, in one step | `git pull`, `git push` | Advanced | ❌ No |  |
| Progress | Show how far a transfer got, and stop it | `--progress` | Common | 🟡 Partial | A clone only; a fetch or push shows no progress and can't be stopped |
| Authentication | Sign in to remotes | credential helpers, SSH agent | Core | 🟡 Partial | Through git's credential helpers and SSH, never a terminal prompt |
| Credentials and keys | Store tokens, make SSH keys | — | Common | ❌ No |  |

## Merging and rewriting

| Feature | What it does | Git command | Tier | Fastforward | Notes |
| --- | --- | --- | --- | --- | --- |
| Merge | Merge a branch into the checked-out one | `git merge` | Core | ❌ No |  |
| Squash merge | Merge a branch as one commit | `git merge --squash` | Advanced | ❌ No |  |
| Rebase | Move commits onto another base | `git rebase` | Core | ❌ No |  |
| Interactive rebase | Reorder, squash, edit, reword or drop commits | `git rebase -i` | Common | ❌ No |  |
| Cherry-pick | Copy commits onto the checked-out branch | `git cherry-pick` | Core | ❌ No |  |
| Revert | Make a commit that undoes another | `git revert` | Core | ❌ No |  |
| Reset | Move the branch to a commit, softly, mixed or hard | `git reset` | Common | ❌ No |  |
| Reword | Change the message of an older commit | `git rebase -i` | Common | ❌ No |  |
| Drag and drop | Merge, rebase or cherry-pick by dragging | — | Advanced | ❌ No |  |
| Operation in progress | Show a merge, rebase, cherry-pick, revert or bisect under way, and continue, skip or abort it | `--continue`, `--skip`, `--abort` | Core | ❌ No |  |
| Undo | Undo the last operation | `git reflog`, `git reset` | Advanced | ❌ No |  |

## Conflicts

| Feature | What it does | Git command | Tier | Fastforward | Notes |
| --- | --- | --- | --- | --- | --- |
| Conflicted files | List and mark the files in conflict | `git ls-files -u` | Core | 🟡 Partial | Marked and diffed; not resolved in the app |
| Ours or theirs | Resolve a file by taking one side | `git checkout --ours`, `--theirs` | Common | ❌ No |  |
| Merge editor | Resolve in a three-way editor | — | Common | ❌ No |  |
| External merge tool | Resolve in another app | `git mergetool` | Common | ❌ No |  |
| Mark resolved | Stage a resolved file | `git add` | Core | ❌ No |  |
| Reuse resolutions | Replay resolutions recorded before | `git rerere` | Niche | ❌ No |  |

## Stashes

| Feature | What it does | Git command | Tier | Fastforward | Notes |
| --- | --- | --- | --- | --- | --- |
| Stashes | List the stashes | `git stash list` | Core | ✅ Yes |  |
| A stash's changes | Show the files and diff of a stash | `git stash show -p` | Common | ✅ Yes |  |
| Stash | Stash the changes, with a message, untracked files or the index kept | `git stash push -m`, `-u`, `-k` | Core | ❌ No |  |
| Stash some files | Stash chosen files only | `git stash push -- <path>` | Advanced | ❌ No |  |
| Apply or pop | Bring a stash back, keeping or dropping it | `git stash apply`, `pop` | Core | ❌ No |  |
| Drop | Delete a stash, or all | `git stash drop`, `clear` | Core | ❌ No |  |
| Branch from a stash | Make a branch where a stash was made and apply it | `git stash branch` | Niche | ❌ No |  |

## Worktrees

| Feature | What it does | Git command | Tier | Fastforward | Notes |
| --- | --- | --- | --- | --- | --- |
| Worktrees | List a repository's worktrees | `git worktree list` | Common | ✅ Yes |  |
| Switch worktrees | Move between worktrees | — | Common | ✅ Yes |  |
| Branches in other worktrees | Know where a branch is checked out | — | Common | ✅ Yes |  |
| Add | Make a worktree | `git worktree add` | Common | ❌ No |  |
| Remove | Delete a worktree, or prune missing ones | `git worktree remove`, `prune` | Common | ❌ No |  |
| Lock and move | Lock a worktree, or move it | `git worktree lock`, `move` | Niche | ❌ No |  |

## Submodules and large files

| Feature | What it does | Git command | Tier | Fastforward | Notes |
| --- | --- | --- | --- | --- | --- |
| Submodule changes | Show the commits a submodule moved between | `git diff --submodule` | Common | 🟡 Partial | Untracked content inside left out |
| Open a submodule | Go into a submodule from its parent | — | Common | 🟡 Partial | Only by Open with Git in the menu of its path in the working tree, not of a commit |
| Init and update | Clone and check out the submodules | `git submodule update --init --recursive` | Common | ❌ No |  |
| Add and remove | Add or remove a submodule | `git submodule add`, `git rm` | Advanced | ❌ No |  |
| Subtrees | Merge and split subtrees | `git subtree` | Niche | ❌ No |  |
| Git LFS | Show, fetch and lock LFS files | `git lfs` | Common | ❌ No |  |

## More git

| Feature | What it does | Git command | Tier | Fastforward | Notes |
| --- | --- | --- | --- | --- | --- |
| Bisect | Find the commit that brought a bug in | `git bisect` | Advanced | ❌ No |  |
| Patches | Export diffs or commits as patches, and apply them | `git diff`, `git format-patch`, `git am`, `git apply` | Advanced | ❌ No |  |
| Sparse checkout | Check out some folders only | `git sparse-checkout` | Niche | ❌ No |  |
| Archive | Export a revision as a zip or tarball | `git archive` | Niche | ❌ No |  |
| Hooks | List and edit the hooks | — | Niche | ❌ No |  |
| Range diff | Compare two versions of a series of commits | `git range-diff` | Niche | ❌ No |  |
| Any command | Run a git command from the app | — | Advanced | ❌ No |  |
| Custom commands | Run commands of one's own on a repository, branch or commit | — | Advanced | ❌ No |  |
| Command log | Show the git commands the app ran and what they printed | — | Common | ❌ No |  |

## Hosting

| Feature | What it does | Git command | Tier | Fastforward | Notes |
| --- | --- | --- | --- | --- | --- |
| Accounts | Sign in to GitHub, GitLab, Bitbucket or Azure DevOps | — | Common | ❌ No |  |
| Clone from an account | Pick a repository of the account to clone | — | Common | ❌ No |  |
| Publish a repository | Make a repository on the host and push this one to it | — | Advanced | ❌ No |  |
| Pull requests | List, make, check out and review pull requests | — | Common | ❌ No |  |
| Open on the web | Open a commit, branch or file on the host | — | Common | ❌ No |  |
| Checks | Show the CI status of commits | — | Advanced | ❌ No |  |
| Issues | Link and show issues | — | Advanced | ❌ No |  |

## App

| Feature | What it does | Git command | Tier | Fastforward | Notes |
| --- | --- | --- | --- | --- | --- |
| Identities | Commit as different people per repository or folder | — | Advanced | ❌ No |  |

<!-- prettier-ignore-end -->
