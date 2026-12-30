# FEATURES

Feature checklist and backlog across the app and its tools: App (shared across all tools), Text (shared cell engine used by Viewer, Editor, Diff, HTTP, and Markdown code blocks), and each tool in its own section.

- States: ✅ = Yes, 🟡 = Partial, ❌ = No
- Format: one bullet per feature under each subgroup, grouped in ✅, 🟡, ❌ order, with an optional limit, gap, or workaround after an em dash (at most 100 characters; tests describe full behavior)

[App](#app) · [Text](#text) · [Awake](#awake) · [Capture](#capture) · [Sizer](#sizer) · [Terminal](#terminal) · [Commander](#commander) · [Git](#git) · [Viewer](#viewer) · [Diff](#diff) · [Editor](#editor) · [Canvas](#canvas) · [HTTP](#http) · [Paint](#paint) · [Settings](#settings)

## App

### Tabs and windows

- ✅ Tabs
- ✅ Windows — On Wayland no tab dragged between windows, nor sized in steps of a cell; no least size
- ✅ Opening
- ✅ Restore after a restart
- ✅ Survive a reload — Not the text zoom of a tab
- ✅ Open from outside
- ✅ Path menu
- 🟡 Drag a tab to another window — On Linux its window covers the tabs under it
- 🟡 Full screen — On macOS alone, by its window button or View menu; none on Windows or Linux
- ❌ Go to a tab — Ctrl+Tab steps through them in their order
- ❌ Close several tabs — Closing a window closes its tabs
- ❌ Reopen a closed tab
- ❌ Split the window — Two windows side by side

### Keyboard, menus and lists

- ✅ Keyboard
- ✅ Paths — The menu of Windows on Windows only
- ✅ Menus
- ✅ Lists
- ✅ Filters
- ✅ Text boxes
- ❌ Key bindings
- ❌ Command palette

### Look and settings

- ✅ Scrollbars
- ✅ Themes
- ✅ Tooltips
- ✅ Notices
- ✅ Settings — In a tab of their own, or as JSON

### General

- ✅ Updates
- ✅ Run as administrator
- ✅ Platforms — Windows x64, macOS on Apple silicon, Linux x64; none without a GPU Chromium allows
- 🟡 Screen readers — Not the rows of the lists drawn on a canvas; menus only by their role
- ❌ Languages — English only; every sentence is in one dictionary

## Text

### Drawing

- ✅ One look
- ✅ Marks of the app
- ✅ Syntax highlighting — Up to 10 MB; 5,000 lines per file and 20,000 total in diffs; by color alone
- ✅ Zoom — From half the cell of the font to three times it; not the lists of git and the commander
- 🟡 Line numbers — In the editor, HTTP raw bodies and the diff; empty in the viewer, which reads by bytes
- ❌ Right-to-left text — Drawn left to right, each letter in the form it has alone
- ❌ Ligatures — The font without them first in the settings
- ❌ Indent guides
- ❌ Rulers
- ❌ Current line
- ❌ Bracket pair colors — The editor marks the bracket matching the one at the cursor
- ❌ Sticky scroll

### Whitespace and characters

- ✅ Show whitespace
- ✅ Control characters — A NUL copied on Windows as ␀
- ✅ Invisible characters
- ✅ Wrap
- ✅ Line endings
- ✅ Encodings — No East Asian encodings, as Shift JIS, GBK or Big5
- ❌ Confusable characters

### Scrolling

- ✅ Scrolling
- ✅ Sideways
- ✅ Scrollbar

### Selecting and finding

- ✅ Select and copy
- ✅ Occurrences — Only in the rows drawn, for a text of one line of 200 characters at most
- ✅ Find toggles — Regular expressions within a line; across lines in the editor and HTTP raw bodies
- 🟡 Select by keyboard — In the editor and HTTP raw bodies; not in the viewer or the diff, whose keys scroll
- 🟡 Go to a line — In the editor; not in HTTP raw bodies, the viewer or the diff
- 🟡 Column selection — In the editor and HTTP raw bodies; not in the viewer or the diff
- ❌ Context menu
- ❌ Find in selection
- ❌ Find history
- ❌ Links

### App

- ❌ Screen readers — The text is drawn as cells and is in no element of the page

## Awake

### Activity

- ✅ Keep awake — Injects a zero-move mouse event after 30 s idle; enabled in settings, Windows and macOS only
- ✅ Idle-only — Sends nothing while active, and pauses while asleep or locked

## Capture

### Screen capture

- ✅ Global shortcut — Configurable in settings (`Ctrl+Í` by default); native layout lookup on Windows and macOS
- ✅ Select area or screen — Drag for a rectangle, click for the whole screen, Esc or right-click cancels
- ✅ Capture image — Copies to clipboard (`C`/`Ctrl+C`) or opens in Paint (`E`) as an unsaved PNG
- ✅ Capture video — Records MP4 (WebM fallback) into `saveFolder` (`V`) until shortcut pressed again
- ❌ Audio — Silent screen video only

## Sizer

### Window sizing

- ✅ Global shortcut — Configurable in settings (`Ctrl+Shift+Í` by default); native layout lookup on Windows and macOS
- ✅ Preset sizes — Resizes to configured physical or logical sizes, switchable in the menu; Windows and macOS only
- ✅ Live dimensions — Shows physical and DPI-scaled size in the popup and while drag-resizing; Windows and macOS only
- ❌ Border right-click — Opens by global shortcut rather than a global mouse hook

## Terminal

### Shells

- ✅ Default shell
- ✅ Choose the shell — The same for every tab
- ✅ Restart a shell
- ✅ Windows console
- ✅ Environment
- ❌ Profiles — One shell for every tab
- ❌ WSL — `wsl.exe` as the shell runs the default one

### Tabs and sessions

- ✅ Tabs
- ✅ Recent folders
- ✅ Open from other tools
- ✅ Folder of the shell — Other shells only by telling it themselves; a share only on the server the shell started on
- ✅ Background shells — Not the cursor a program saved, its character sets or its tab stops
- ✅ Survive a reload
- ✅ Ask before closing — Whether a command runs or not
- ✅ Crash isolation
- ✅ Heavy output
- 🟡 Restore after a restart — A new shell in the folder it was in, without its output
- ❌ New tab in the same folder — Once a command ran there, the Terminal submenu of the + menu offers it
- ❌ Split panes
- ❌ Broadcast input
- ❌ Rename a tab — Named after the folder of its shell
- ❌ Title from programs — Named after the folder of its shell

### Display

- ✅ GPU rendering
- ✅ Font
- ✅ Zoom — From half the cell of the font to three times it
- ✅ Colors
- ✅ Colors from programs
- ✅ True color
- ✅ Underline styles
- ✅ Minimum contrast
- ✅ Wide characters
- ✅ Box drawing
- ✅ Cursor style
- ✅ Synchronized output
- ❌ Ligatures
- ❌ Color schemes — Each color set one by one in the settings
- ❌ Images

### Input

- ✅ Copy
- ✅ Paste
- ✅ Bracketed paste
- ✅ Selection
- ✅ Block selection — Alt+drag, not listed in F1
- ✅ Click to move the cursor — Alt+click, by arrow keys sent to the shell, not while scrolled back; not listed in F1
- ✅ Keys left to programs — All but the few shortcuts the app keeps
- ✅ Input methods
- ✅ Mouse in programs
- ✅ Focus reporting
- ❌ Paste warnings
- ❌ Copy on select
- ❌ Context menu
- ❌ Select by keyboard
- ❌ Option as Meta — Option types characters as macOS has it
- ❌ Full keyboard reporting
- ❌ Drop files

### Scrollback

- ✅ Scrollback — Up to 100,000 lines
- ✅ Scroll
- ✅ Alternate screen
- ✅ Reflow
- ✅ Find
- 🟡 Scroll by keyboard — Only a page, on Shift+PgUp and Shift+PgDn, not listed in F1
- ❌ Save the output

### Shell integration

- ❌ Command marks — The shells are set up to tell only their folder
- ❌ Jump to a prompt
- ❌ Exit status
- ❌ Select an output
- ❌ Suggestions

### Links and clipboard

- ❌ Links
- ❌ Hyperlinks — `xterm.js` underlines them, but nothing opens them
- ❌ File paths
- ❌ Clipboard from programs

### Notifications

- ❌ Bell
- ❌ Notifications — OSC 9;9 tells the folder of the shell
- ❌ Progress
- ❌ Activity

### App

- ✅ Settings — A new shell or arguments apply to the shells started after
- ❌ Screen readers — The screen reader mode of `xterm.js` is off

## Commander

### Folders

- ✅ Two sides — No bar of buttons
- ✅ Switch sides
- ✅ Open a folder
- ✅ Parent folder
- ✅ Back and forward — Up to 100 folders a side
- ✅ Drives — On Windows only
- ✅ Free space — Read anew as a side lists, not as another program fills the drive
- ✅ Open on the other side
- ✅ Type a path
- ✅ Bookmarks
- ✅ Outside changes
- ✅ Reread
- ✅ Restore after a restart — Not their back and forward
- ✅ Folders of an administrator — Windows only; no copy, move, rename, change files, copy as, new item, edit, delete, pack or test yet
- 🟡 Folder tabs — Tabs of the app with both sides each; none per side
- ❌ Swap the sides
- ❌ Breadcrumbs
- ❌ Folder tree
- ❌ Recent folders — Back and forward keep the folders of each side while the app runs

### Listing

- ✅ Details
- ✅ Thumbnails — Visible online-only files fetch and cache thumbnails; background prefetch skips them
- ✅ Icons
- ✅ Sort — By clicking a header; no keys
- ✅ Hidden files
- ✅ File colors
- ✅ Group by color
- ✅ Filter
- ✅ Folder sizes
- ✅ Flat view — Follows changes on Windows and macOS
- ✅ Large folders
- ✅ Repositories
- 🟡 Quick search — Alt and a letter starts the filter rather than jumping
- 🟡 Links — Followed when opened; not marked as links
- ❌ Columns — Name, extension, size and date alone
- ❌ Brief

### Marking

- ✅ Mark files
- ✅ Mark all
- ✅ Mark by pattern
- ✅ Invert marks
- ❌ Totals

### Files

- ✅ Open a file
- ✅ Copy — No pipes, sockets or devices
- ✅ Move
- ✅ Rename — In a dialog rather than in place
- ✅ Copy as — Not yet inside an archive
- ✅ New folder — One folder, not a path of them
- ✅ New file
- ✅ Delete
- ✅ Empty Recycle Bin — Shortcut shows per-drive item count and size before emptying
- ✅ Drag and drop — Another app dropped into copies, never moves
- ✅ Context menu — The menu of Windows on Windows only
- ✅ Copy names and paths
- ✅ Multi-rename — Change Files window (`Ctrl+M`, on disk) with tokens, regex replace, media dates, presets and Undo
- ✅ Attributes — Change Files window (on disk) for media EXIF/QuickTime dates, OS timestamps and file flags
- ✅ Batch resize images — Change Files Images tab (`Ctrl+M`): Fit/Percent, JPEG/WebP/PNG/BMP, metadata, dates and presets
- 🟡 Open with — Through the menu of Windows alone
- 🟡 Clipboard — No cut; files cut in another app are pasted as copies
- 🟡 Properties — From the menu of Windows
- ❌ Pause and queue — Stop alone; each copy on disk starts at once in a process of its own
- ❌ Make links
- ❌ Checksums
- ❌ Undo — File operations have no undo; only multi-rename in Change Files has undo

### Viewing

- ✅ View a file
- ✅ Edit
- ✅ Compare files
- ❌ Quick view

### Archives

- ✅ Browse an archive — Whatever 7-Zip opens
- ✅ Follow changes
- ✅ Archives in archives
- ✅ Flat view
- ✅ Use its files — Markdown previewed without the images next to it
- ✅ Edit and update — Read-only once no side shows its archive
- ✅ Copy out
- ✅ Move out
- ✅ Copy and move in
- ✅ Delete inside
- ✅ Rename inside
- ✅ New folder inside
- ✅ How changes are written
- ✅ Pack — zip, 7z, tar, tar.gz or tar.xz
- ✅ Encrypted archives — The password of a zip in English characters alone
- ✅ Volumes
- ✅ Test
- ✅ Archive to archive — Not moved out of an archive inside another
- 🟡 Unpack — No command of its own; mark every item inside and copy, an archive at a time
- 🟡 Names in code pages — On Windows only
- ❌ Change nested archives — Refused, saying so; volumes too
- ❌ Drag out

### More

- ✅ Duplicate files — Not inside an archive
- ✅ Platforms — The drives, the menu of Windows and reading as administrator on Windows only
- ✅ Search files — By name and text content; not by size or date, and not by content inside an archive
- 🟡 Cloud files — Visible thumbnails fetched and cached, prefetch skips them; not marked
- 🟡 Command line — Opens the folder in the terminal of the app; no command line of its own
- ❌ Compare folders
- ❌ Synchronize folders
- ❌ User commands

## Git

### Repositories

- ✅ Open a repository — Without git, or one older than 2.52, it opens the folder in the commander
- ✅ Recent repositories
- ✅ Several repositories at once
- ✅ Restore after a restart — Not where the commits were scrolled, the merges expanded or back and forward
- ✅ Create a repository
- ✅ Clone
- ✅ Shallow repositories
- ✅ Outside changes — The watchers can miss a change on a share or in WSL; F2 reads it all again
- ✅ Large repositories
- 🟡 Open in other tools — The file manager by Open with OS; a terminal or editor outside only from the menu of Windows
- ❌ Repository groups — Only the list of recent ones
- ❌ Clone options
- ❌ Repository settings — Writes only the upstream of a branch
- ❌ Maintenance

### Working tree

- ✅ Status
- ✅ Staged and unstaged apart
- ✅ Symbolic links
- ✅ Stage and unstage files — Files, multi-selections, folders, drag and drop, and all staged or unstaged changes
- ✅ Stage hunks or lines — Line, selection, or hunk in the staged and unstaged diff views
- ✅ Discard changes — Unstaged files, folders, lines, hunks, or all changes, with confirmation
- ✅ Remove untracked files — Moves untracked files to the OS Recycle Bin or Trash when discarded
- ❌ Ignored files
- ❌ Ignore a file
- ❌ Stop tracking a file
- ❌ Hide local edits
- ❌ Move and remove tracked files

### Committing

- ✅ Commit
- ✅ Message editor — Multiline editor with first-line count and draft kept per worktree
- ✅ Amend
- ✅ Commit hooks — Runs git hooks by default, with an option to bypass them
- ✅ Commit templates — Pre-fills from commit.template, MERGE_MSG, or SQUASH_MSG
- ❌ Sign commits
- ❌ Verify signatures
- ❌ Trailers
- ❌ Fixup and squash commits

### History and graph

- ✅ Commit list
- ✅ Graph — Up to 12 lanes in 8 colors
- ✅ All branches or one
- ✅ Collapsed merges
- ✅ Ref labels
- ✅ Uncommitted changes in the graph
- ✅ Stashes in the graph
- ✅ Jumps
- ✅ Back and forward — No list of where they went
- ✅ Bookmarks — Kept by the app for each repository, not as refs
- ✅ Search messages and people — Up to 1000 commits, listed without the graph
- ✅ Find a hash — Up to 20 commits a start may be
- 🟡 First parent — Collapsed merges come close
- 🟡 Sort order — Date order only
- 🟡 Commit details — No committer, emails or whole hash
- 🟡 Copy a hash or message — No command copies a hash
- ❌ Chosen branches — Solo shows HEAD's only
- ❌ Hidden branches
- ❌ Branches containing a commit
- ❌ Search the content
- ❌ Filter by date
- ❌ Reflog
- ❌ Notes
- ❌ Links in messages

### Diffs

- ✅ Commit diff
- ✅ Working tree diffs
- ✅ Compare two commits
- ✅ Compare with the working tree
- ✅ Diff view
- ✅ Mode and type changes
- ✅ Rendered Markdown — In a viewer tab, not in the diff
- 🟡 Merge diff — Against the first parent only, no combined diff
- 🟡 Renames and copies — Renames only
- 🟡 Diff algorithm — Always histogram
- ❌ Compare from the merge base — Comparing two tips shows the changes of both
- ❌ External diff tool

### Files

- ✅ Browse a revision
- ✅ A file at a revision
- ✅ Select multiple files — Ctrl+click, Shift+click, Ctrl+A, and folder click to diff selected files
- ✅ Fold folders to a depth — Press 1–9 to collapse to a tree depth, or 0 to expand all
- ✅ Filter the files
- ✅ Open a file — From the menu of its path; the version of a commit or the index only in the viewer
- 🟡 Tree or list — A tree only
- 🟡 File history — In the Version button of the viewer; no list in git
- ❌ Blame
- ❌ Line history
- ❌ Restore a file
- ❌ Save a file

### Branches

- ✅ Local branches
- ✅ Remote branches
- ✅ Switch — Never overwrites ignored files
- ✅ Check out a remote branch
- ✅ Check out a commit
- ✅ Ahead and behind — Since the last fetch
- ✅ Fast-forward another branch
- ✅ Find a branch
- ✅ Create — From any commit or ref, with optional checkout and no automatic tracking
- ✅ Rename — Preserves upstream tracking and updates bookmarks
- ✅ Delete — Safe delete first, then prompts to force delete if unmerged
- ✅ Delete a remote branch — Confirmed before pushing deletion to the remote
- ✅ Carry changes — Offers Stash & Switch or Stash, Switch & Pop when local edits block checkout
- 🟡 Upstream — Set by checking out a remote branch or publishing; never changed or unset
- ❌ Merged branches

### Tags

- ✅ Tags
- ✅ Remote tags — Listed after each fetch and kept by the app, not as refs
- ✅ Push a tag — Refused when the remote has it on another commit
- ✅ Create — Lightweight or annotated with an optional message
- ✅ Delete — Local tag with confirmation
- ✅ Delete a remote tag — Confirmed; updates remote tags immediately
- 🟡 Tag message — Written when creating an annotated tag; not shown in the history
- ❌ Push all tags
- ❌ Signed tags
- ❌ Prune tags — The remote tags are listed afresh after each fetch

### Remotes

- ✅ Fetch
- ✅ Prune — Only for remotes whose fetch writes into `refs/remotes`
- ✅ Fetch in the background — Of repositories fetched by hand once or cloned here, never an ext remote
- ✅ Fetch status
- ✅ Pull by fast-forward — Says why when ahead or diverged
- ✅ Pull by merging — Checked-out branch; stops on conflicts to resolve and commit or abort
- ✅ Pull by rebasing — Checked-out branch, with optional autostash; continue, skip, or abort
- ✅ Push — Not by `remote.<name>.push`
- ✅ Force push — With pinned lease or without lease, both confirmed
- ✅ Publish — Choose any remote, including re-publishing a gone upstream
- ✅ Push another branch
- 🟡 Choose the remote — Picks the remote when publishing a branch; tags use the upstream remote
- 🟡 Remotes — Remote branches grouped by remote; no URLs
- 🟡 Progress — A clone only; a fetch or push shows no progress and can't be stopped
- 🟡 Authentication — Through git's credential helpers and SSH, never a terminal prompt
- ❌ Manage remotes
- ❌ Fetch one remote
- ❌ Sync

### Merging and rewriting

- ✅ Operation in progress — Abort a merge; continue, skip, or abort rebase, cherry-pick, and revert
- ✅ Merge — Fast-forward or no-fast-forward merge from any commit or ref except remote tags
- ✅ Squash merge — Squashes changes into staged edits in Working Tree without committing
- ✅ Rebase — Rebase onto any commit or ref except remote tags, with optional autostash
- ✅ Cherry-pick — Applies a commit onto HEAD, supporting mainline parent 1 on merge commits
- ✅ Revert — Creates a revert commit, supporting mainline parent 1 on merge commits
- ✅ Reset — Soft, mixed, or hard reset to any commit or ref except HEAD and remote tags
- ❌ Interactive rebase
- ❌ Reword
- ❌ Undo

### Conflicts

- ✅ Ours or theirs — Resolve conflicted files by taking ours or theirs, including delete conflicts
- ✅ Mark resolved — Stage conflicted files from Working Tree to mark them resolved
- 🟡 Conflicted files — Marked, diffed, and resolved via ours, theirs, or staging; no merge editor
- ❌ Merge editor
- ❌ External merge tool
- ❌ Reuse resolutions

### Stashes

- ✅ Stashes
- ✅ A stash's changes
- ✅ Stash — All or staged changes, optional message, include untracked, and keep staged
- ✅ Apply or pop — Plain apply or pop from a stash's menu, jumping to Working Tree
- ✅ Drop — Confirmed before dropping a stash
- ✅ Branch from a stash — Creates and checks out a branch at the stash's base commit
- ❌ Stash some files

### Worktrees

- ✅ Worktrees
- ✅ Switch worktrees
- ✅ Branches in other worktrees
- ✅ Add — From any commit or ref as an existing branch, new branch, or detached HEAD
- ✅ Remove — Safe remove first, then prompts to force remove if dirty; cleans up missing entries
- ❌ Lock and move

### Submodules and large files

- 🟡 Submodule changes — Untracked content inside left out
- 🟡 Open a submodule — Only by Open with Git in the menu of its path in the working tree, not of a commit
- ❌ Init and update
- ❌ Add and remove
- ❌ Subtrees
- ❌ Git LFS

### More git

- ❌ Bisect
- ❌ Patches
- ❌ Sparse checkout
- ❌ Archive
- ❌ Hooks
- ❌ Range diff
- ❌ Any command
- ❌ Custom commands
- ❌ Command log

### App

- ❌ Identities

## Viewer

### Files

- ✅ View a file
- ✅ Open from other tools
- ✅ Follow changes — Misses a change in its middle that keeps its size and dates; F2 reads it anew
- ✅ Restore after a restart
- ✅ Versions
- ✅ Edit — Not a copy taken out of an archive or a commit, nor a version of git
- ❌ Next file — Back to the commander and F3 on the next
- ❌ Follow the end

### Text and bytes

- ✅ Text — Lines over 64 KiB cut into rows of 4 KiB; copies a whole file of up to 50 MB
- ✅ Hex — No cursor; copies a whole file of up to 16 MB
- ✅ Encodings
- ✅ Tab width — No width of its own for one tab
- ✅ Find in the file — Regular expressions within a line, none in a PDF; gives up after 3 s on a part
- ❌ Find bytes

### Previews

- ✅ Images — No TIFF, HEIC or camera RAW; none over 192 MB
- ✅ Image zoom — From 10% to 1600% of its real size, around the pointer by the wheel; not in the diff
- ✅ Markdown — None over 1 MB; invisible characters not drawn in its prose; web images over https alone
- ✅ PDF — None locked with a password; its zoom forgotten once its tab closes
- ✅ Videos — MP4 and WebM, with `1:1` real size and 10% to 1600% zoom around the pointer
- ❌ Rotate images
- ❌ Copy an image

## Diff

### Tabs

- ✅ Compare two files — Runs the installed git; no Markdown preview
- ✅ Versions of a file
- ✅ Follow changes
- ✅ Restore after a restart
- ✅ Close
- ❌ Choose the files — Two files only from the commander, by Shift+F3 or Open with Diff
- ❌ Command line — The terminal command opens folders or a single file, not a two-file diff
- ❌ Compare folders
- ❌ Three-way
- ❌ Compare text

### Showing

- ✅ Inline and side by side
- ✅ Select and copy — On one side at a time
- ✅ Changed words
- ✅ Context — No expanding a few lines at a time
- ✅ Change counts
- ✅ Minimap — On the track of the scrollbar rather than a strip of its own
- ✅ Large diffs — Large files load when asked for; two files over 16 MB together not compared
- ❌ Swap sides
- ❌ Moved lines
- ❌ Hunk headers

### Whitespace and text

- ✅ Ignore whitespace — Lines alike but for it show the new text on both sides
- ✅ Line endings — Ignored with the whitespace
- 🟡 Encodings — No encoding chosen in the diff
- ❌ Ignore case
- ❌ Line filters

### Moving around

- ✅ Next change
- ✅ Find in the diff

### Not text

- ✅ Binary files
- ✅ Image diff — No swipe or onion skin

### Changing

- ❌ Edit — Open with Editor in the menu of its path opens an editor tab
- ❌ Copy a change
- ❌ Save a patch

## Editor

### Files

- ✅ Edit a file — No Open dialog; from the commander or the menu of a path
- ✅ New file — From the + menu, named by date and time in `saveFolder`, or Shift+F4; unsaved until saved
- ✅ Save — On macOS and Linux loses extended attributes and ACLs, as Finder tags
- ✅ Unsaved changes
- ✅ Read-only files
- ✅ Outside changes
- ✅ Restore after a restart
- ✅ Survive a reload
- ✅ Settings files — Problems told in notices, not on their lines
- ✅ Files in archives — Read-only from an archive that can't be changed, and once the app starts again
- ✅ From the viewer
- ✅ To the viewer
- ✅ Compare versions
- ✅ Open an HTTP request — Alt+Enter in an .http or .rest file opens the request at the cursor
- 🟡 Save all — Only as a window closes or the app quits
- 🟡 Large files — Up to 50 MB; F3 views a larger one
- ❌ Recent files
- ❌ Save as
- ❌ Files read as administrator

### Text and encodings

- ✅ Byte for byte
- ✅ Reopen in an encoding
- ✅ Save in an encoding — Refused while the text has characters the encoding lacks
- 🟡 Bytes it cannot decode — Drawn as a replacement character; saving them in another encoding refused

### Line endings

- ✅ Keep the line endings
- ✅ Show the line ending
- ✅ Convert — None to CR
- ✅ Line ending of a new file
- ✅ Where it comes from

### Editing

- ✅ Type and delete
- ✅ Input methods — The underline of the part composed not drawn
- ✅ Clipboard — No dragging of the text selected
- ✅ Undo and redo
- ✅ Indent
- ✅ Keep the indentation
- ✅ Comment lines
- ✅ Move lines
- ✅ Close brackets
- 🟡 Trim trailing whitespace — Only by .editorconfig, for the lines edited
- 🟡 Final newline — Only by .editorconfig, when the last line was edited
- ❌ Overwrite
- ❌ Duplicate and delete lines
- ❌ Sort and join lines
- ❌ Change case

### Cursors and selections

- ✅ Characters and words — Not Alt+Left, Alt+Right, Cmd+Left and Cmd+Right of macOS
- ✅ Rows and pages — Not Cmd+Up and Cmd+Down of macOS
- ✅ Several cursors
- ✅ Select all
- ✅ Cursors above and below
- ✅ Next occurrence
- ✅ Column selection
- ✅ End of a wrapped row
- ✅ Go to a line
- ✅ Bracket matching — Brackets in strings and comments counted too
- ❌ Smart Home — Home goes to the start of the row alone
- ❌ All occurrences — Ctrl+D steps to them one at a time
- ❌ Bookmarks
- ❌ Go to the bracket

### Finding

- ✅ Find
- ✅ Replace
- ✅ Occurrences — By text rather than by symbol; not on the scrollbar
- 🟡 Case, whole words, regular expressions — By the toggles of the find bar; no keys
- ❌ Find in files

### Display

- ✅ Cursor
- 🟡 Status line — No line number
- ❌ Minimap
- ❌ Folding
- ❌ Split view
- ❌ Change marks

### App

- ✅ Keyboard
- ✅ Settings
- ✅ EditorConfig

## Canvas

### Files

- ✅ Open a canvas — None over 50 MB, nor inside an archive
- ✅ JSON Canvas — A node or an edge it can't read left out, a notice counting them
- ✅ Restore after a restart
- ✅ Follow changes
- ✅ Save — Written as Obsidian writes a canvas; a read-only file refused
- ✅ New canvas — From the + menu, named by date and time in `saveFolder`, unsaved until saved
- ❌ Export

### Board

- ✅ Nodes
- ✅ Grid
- ✅ Pan — No scrollbars, as a canvas has no ends
- ✅ Zoom — From half the cell of the font to three times it
- ✅ Select
- ✅ Move and resize — Not by the arrow keys
- ✅ Add nodes — None by a double click on the empty canvas
- ✅ Delete
- ✅ Undo and redo — Up to 500 changes
- ✅ Find — Not in the files or page titles shown in nodes
- 🟡 Copy and paste — Text in nodes, plus pasting URLs or file paths onto the board; no node copy
- ❌ Zoom to fit — Home pans back to the top left of the nodes, at the zoom it has
- ❌ Align and distribute
- ❌ Lock

### Nodes and edges

- ✅ Text
- ✅ Edges — Drawn through the nodes in their way, not around them
- ✅ Arrows
- ✅ Edge sides
- ✅ Edge labels — On one line
- ✅ Colors
- ✅ Order
- ✅ Groups — None made around the nodes selected
- ✅ Group labels — On one line
- 🟡 Markdown — Colored as the viewer colors Markdown; not rendered
- 🟡 Files — The first 16 KB of a file; no subpath gone to, not followed as it changes
- 🟡 Links — The title of its page, over https alone; not the page itself
- ❌ Group backgrounds — Read and kept, not drawn
- ❌ Images — A file node of an image shows its path alone

## HTTP

### Tabs and .http files

- ✅ New request tab — From the + menu
- ✅ Open an .http file — Open with HTTP in the menu of an .http or .rest file opens its first request
- ✅ Open from the editor — Alt+Enter inside a ### block of an .http or .rest file
- ✅ Inline cURL — Opens curl blocks inside .http and .rest files
- ✅ Survive a reload — Kept in memory across settings reloads and tab moves between windows
- ❌ Restore after a restart — Tabs are for the running session alone
- ❌ Save back to an .http file
- ❌ Collections

### Requests

- ✅ Methods and URL
- ✅ Query parameters — Synced both ways with the URL while keeping {{variables}} and unchecked rows
- ✅ Headers — Duplicate header names kept
- ✅ Raw body — Edited in the code editor as JSON, XML, GraphQL, HTML or plain text
- ✅ Form and multipart bodies — URL-encoded fields, multipart text fields and file attachments
- ✅ Authentication — Bearer token, Basic auth and API key in a header or query parameter
- ✅ Variables — Pre-filled from @name = value lines, with built-in dynamic tokens at send time
- ✅ Redirects, TLS and timeout — Per-request toggles and timeout menu, pre-filled from # @no-redirect and # @timeout
- ✅ Cancel a request
- 🟡 External body files — Sends < ./file and <@ ./file paths relative to the .http file; not watched
- ❌ Pre-request and test scripts — Stripped when opening a request from an .http file
- ❌ Cookie jar — Explicit Cookie headers and Set-Cookie responses only
- ❌ Client certificates and proxies

### Responses

- ✅ Status, time and size
- ✅ Pretty and raw text — Paged viewer with syntax highlighting, encodings, word wrap, whitespace and find
- ✅ Hex — Byte offsets, hex pairs and characters for binary responses
- ✅ Image preview — Raster and SVG responses with zoom and pan; HTML shown as source alone
- ✅ Decompression — gzip, Brotli and deflate
- ✅ Response headers and redirects
- 🟡 Large responses — Capped at 32 MB per request
- ❌ Save response to a file
- ❌ Request history

## Paint

### Files

- ✅ Open an image — PNG, JPEG, WebP and BMP on disk, up to 192 MB; not inside an archive
- ✅ Screen captures — Unsaved PNG tabs from Capture, with confirmation before closing
- ✅ New image — From the + menu, fills the window at 100%, in the background of the theme
- ✅ Save — `Ctrl+S` saves in place keeping its format, or into `saveFolder` when never saved
- ✅ Save to folder — `Ctrl+Shift+S` writes a timestamped copy into `saveFolder` (Downloads by default)
- ✅ Unsaved changes — Prompts to save edited files, captures and new images on close or quit
- ✅ Restore after a restart — Saved files on disk; unsaved captures and objects are for the running session
- ✅ Follow changes

### Viewing and editing

- ✅ Status — Size in bytes and pixel dimensions
- ✅ Zoom and pan — `1:1` real size, 10% to 1600% zoom around the pointer, drag and keyboard pan
- ✅ Resize the canvas — By the handles outside of it; extends or cuts the area, never stretches it
- ✅ Tools and objects — Select, Text, Pencil, Rectangle and pasted images; 16 colors, 1–12px strokes, 1–15em text
- ✅ Fill — Floods joined pixels of exactly one color, with a smooth edge under the strokes around it
- ✅ Tool options — Remembers the active tool and per-tool color, stroke width, font and text size across restarts
- ✅ Layers — Tiles of the objects over the image; click to select, drag to reorder, cross to delete
- ✅ Edit objects — Move, recolor, duplicate, undo; resize boxes and images; double-click to type
- ✅ Copy to clipboard — `Ctrl+C` copies the selected object in Paint, or the composited image to the OS clipboard
- 🟡 Cropping — By the handles of the canvas; not to a selection
- ❌ Filters

## Settings

### Tabs

- ✅ Open the settings — From the + menu, a single tab for the whole app
- ✅ Open from other tools — From the menus of the editor and the viewer that name a setting
- ✅ Edit as JSON — The button opens the user settings in an editor tab
- ✅ Restore after a restart
- ✅ Survive a reload — The text being typed and the cursor in it too

### Listing

- ✅ Every setting — By its key, grouped as the settings file groups them, its default beside it
- ✅ Light and dark sides — Of one color, in one row
- ✅ Changed settings — Marked, in the left menu too, and listed alone by Changed Only
- ✅ Search — By key; not by value
- ✅ Wrong values — Told on the setting the file has wrong, and removed from there
- ❌ Color picker — Colors are typed, drawn beside the field

### Changing

- ✅ Edit a value — Saved at once; a value the app would refuse is told why and not saved
- ✅ Lists — File colors, presets, bookmarks and the rest, their items added, edited and removed
- ✅ Reset — One setting at a time
- ✅ Apply at once — Fonts, colors and a few more load the windows again once typing stops
- ✅ Outside changes
- ❌ Reorder lists — Only as JSON, as the first file color that has an extension wins
- ❌ Undo
