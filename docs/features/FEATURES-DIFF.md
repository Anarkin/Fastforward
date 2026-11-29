# FEATURES-DIFF

<!-- prettier-ignore-start -->

- Reference apps: WinMerge, Meld, KDiff3, Beyond Compare, Kaleidoscope, the diff editor of VS Code, and the diffs of the git clients Fork, Sublime Merge, GitKraken, Tower, SmartGit, Sourcetree and GitHub Desktop

## Tabs

| Feature | What it does | Tier | Fastforward | Notes |
| --- | --- | --- | --- | --- |
| Compare two files | Diff any two files, in a repository or not | Advanced | ✅ Yes | No Markdown preview |
| Versions of a file | Diff two versions of a file as git keeps them | Advanced | ✅ Yes |  |
| Follow changes | Diff the files again once one changes | Common | ✅ Yes |  |
| Restore after a restart | Open the files compared again once the app starts | Common | ✅ Yes |  |
| Close | Close the files compared | Core | ✅ Yes |  |
| Compare folders | Diff two folders, file by file | Common | ❌ No |  |
| Three-way | Compare three files, or two against their base | Advanced | ❌ No |  |
| Compare text | Diff text pasted or typed rather than files | Advanced | ❌ No |  |

## Showing

| Feature | What it does | Tier | Fastforward | Notes |
| --- | --- | --- | --- | --- |
| Inline and side by side | Show the two sides in one column or two | Core | ✅ Yes |  |
| Select and copy | Select code with the pointer and copy it | Core | ✅ Yes | On one side at a time |
| Changed words | Mark the words that changed within lines | Common | ✅ Yes |  |
| Moved lines | Mark lines moved rather than removed and added | Advanced | ❌ No |  |
| Context | Show more lines around the changes, or the whole file | Common | ✅ Yes | No expanding a few lines at a time |
| Minimap | Mark the changes on a strip beside the diff | Advanced | ✅ Yes | On the track of the scrollbar rather than a strip of its own |

## Whitespace and text

| Feature | What it does | Tier | Fastforward | Notes |
| --- | --- | --- | --- | --- |
| Ignore whitespace | Leave out changes of whitespace alone | Common | ✅ Yes |  |
| Line endings | Show changes of line endings, or ignore them | Advanced | ✅ Yes | Ignored with the whitespace |
| Encodings | Show files that aren't UTF-8 | Advanced | 🟡 Partial | No encoding chosen in the diff |
| Ignore case | Leave out changes of case alone | Advanced | ❌ No |  |

## Moving around

| Feature | What it does | Tier | Fastforward | Notes |
| --- | --- | --- | --- | --- |
| Next change | Move from change to change | Common | ✅ Yes |  |
| Find in the diff | Search the diff's text | Common | ✅ Yes |  |

## Not text

| Feature | What it does | Tier | Fastforward | Notes |
| --- | --- | --- | --- | --- |
| Binary files | Say a file is binary instead of showing a patch | Core | ✅ Yes |  |
| Image diff | Show the two sides of an image | Common | ✅ Yes | No swipe or onion skin |
| Large diffs | Stay responsive on huge changes | Common | ✅ Yes | Large files load when asked for |

## Changing

| Feature | What it does | Tier | Fastforward | Notes |
| --- | --- | --- | --- | --- |
| Edit | Edit a side within the diff | Common | ❌ No | An editor tab from the commander |
| Copy a change | Take a change over to the other side | Common | ❌ No |  |
| Save a patch | Save the diff as a patch | Advanced | ❌ No |  |

<!-- prettier-ignore-end -->
