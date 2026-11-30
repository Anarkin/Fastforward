# FEATURES-DIFF

<!-- prettier-ignore-start -->

- Reference apps: WinMerge, Meld, KDiff3, Beyond Compare, Kaleidoscope, the diff editor of VS Code, and the diffs of the git clients Fork, Sublime Merge, GitKraken, Tower, SmartGit, Sourcetree and GitHub Desktop

## Tabs

| Feature | What it does | Tier | Fastforward | Notes |
| --- | --- | --- | --- | --- |
| Compare two files | Diff any two files, in a repository or not | Advanced | ✅ | Runs the installed git; no Markdown preview |
| Choose the files | Pick the files compared in the diff, by a dialog or by dropping them | Common | ❌ | Two files only from the commander, by Shift+F3 or Open with Diff |
| Command line | Compare two files from a terminal, or as the difftool of git | Common | ❌ | `ff` opens folders alone |
| Versions of a file | Diff two versions of a file as git keeps them | Common | ✅ |  |
| Follow changes | Diff the files again once one changes | Core | ✅ |  |
| Restore after a restart | Open the files compared again once the app starts | Common | ✅ |  |
| Close | Close the files compared | Core | ✅ |  |
| Compare folders | Diff two folders, file by file | Advanced | ❌ |  |
| Three-way | Compare three files, or two against their base | Common | ❌ |  |
| Compare text | Diff text pasted or typed rather than files | Advanced | ❌ |  |

## Showing

| Feature | What it does | Tier | Fastforward | Notes |
| --- | --- | --- | --- | --- |
| Inline and side by side | Show the two sides in one column or two | Core | ✅ |  |
| Swap sides | Exchange the old side and the new | Advanced | ❌ |  |
| Select and copy | Select code with the pointer and copy it | Core | ✅ | On one side at a time |
| Changed words | Mark the words that changed within lines | Core | ✅ |  |
| Moved lines | Mark lines moved rather than removed and added | Advanced | ❌ |  |
| Context | Show more lines around the changes, or the whole file | Core | ✅ | No expanding a few lines at a time |
| Hunk headers | Name the function or section each hunk is in | Advanced | ❌ |  |
| Change counts | Count the lines added and removed | Common | ✅ |  |
| Minimap | Mark the changes on a strip beside the diff | Advanced | ✅ | On the track of the scrollbar rather than a strip of its own |
| Large diffs | Stay responsive on huge changes | Common | ✅ | Large files load when asked for; two files over 16 MB together not compared |

## Whitespace and text

| Feature | What it does | Tier | Fastforward | Notes |
| --- | --- | --- | --- | --- |
| Ignore whitespace | Leave out changes of whitespace alone | Core | ✅ |  |
| Line endings | Show changes of line endings, or ignore them | Advanced | ✅ | Ignored with the whitespace |
| Encodings | Show files that aren't UTF-8 | Advanced | 🟡 | No encoding chosen in the diff |
| Ignore case | Leave out changes of case alone | Advanced | ❌ |  |
| Line filters | Leave out changes of blank lines or of lines that match a pattern | Advanced | ❌ |  |

## Moving around

| Feature | What it does | Tier | Fastforward | Notes |
| --- | --- | --- | --- | --- |
| Next change | Move from change to change | Common | ✅ |  |
| Find in the diff | Search the diff's text | Common | ✅ |  |

## Not text

| Feature | What it does | Tier | Fastforward | Notes |
| --- | --- | --- | --- | --- |
| Binary files | Say a file is binary instead of showing a patch | Core | ✅ |  |
| Image diff | Show the two sides of an image | Core | ✅ | No swipe or onion skin |

## Changing

| Feature | What it does | Tier | Fastforward | Notes |
| --- | --- | --- | --- | --- |
| Edit | Edit a side within the diff | Common | ❌ | Open with Editor in the menu of its path opens an editor tab |
| Copy a change | Take a change over to the other side | Common | ❌ |  |
| Save a patch | Save the diff as a patch | Common | ❌ |  |

<!-- prettier-ignore-end -->
