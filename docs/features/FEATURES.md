# FEATURES

- Keep the tables of `FEATURES.md` and `FEATURES-*.md` compact, one space either side of each cell and `---` under each heading, between the `prettier-ignore-start` and `prettier-ignore-end` comments; never run prettier on them, as it pads every cell to the widest of its column and more than doubles their size, which every session loads

- Leave a note empty, or name a limit, a gap or a workaround in at most 100 characters; the tests say what a feature does

<!-- prettier-ignore-start -->

- What the tools of Fastforward can do, and how much of it they do: what every tool shares and what the views of text share here, and each tool in a file of its own

- Fastforward: ✅ Yes, 🟡 Partial, ❌ No

- Tier, a judgement call from what the reference apps of each list offer: Core is in nearly every one, Common in most, Advanced in a few, Niche in one or two, if any

## Common: App

- What every tool shares, the tabs and windows, the keyboard, the menus, the lists, the look and the settings of the app

- Reference apps: VS Code, Windows Terminal, Total Commander and Fork

### Tabs and windows

| Feature | What it does | Tier | Fastforward | Notes |
| --- | --- | --- | --- | --- |
| Tabs | Keep the tools open side by side in tabs | Core | ✅ Yes |  |
| Go to a tab | Show a tab by its number, or from a list of them all | Common | ❌ No | Ctrl+Tab steps through them in their order |
| Close several tabs | Close the other tabs, or those to the right | Common | ❌ No | Closing a window closes its tabs |
| Reopen a closed tab | Open the tabs closed last again | Common | ❌ No |  |
| Windows | Open the tools in more than one window | Common | ✅ Yes | On Wayland no tab dragged between windows, nor sized in steps of a cell; no least size |
| Split the window | Show two tabs side by side in one window | Common | ❌ No | Two windows side by side |
| Full screen | Fill the screen with a window | Common | 🟡 Partial | On macOS alone, by its window button or View menu; none on Windows or Linux |
| Opening | Play the logo as a window opens | Niche | ✅ Yes |  |
| Restore after a restart | Open every window and tab again once the app starts | Common | ✅ Yes |  |
| Survive a reload | Keep a tab as it was while its page reloads | Niche | ✅ Yes |  |
| Open from outside | Open the app from a terminal or the file manager | Common | ✅ Yes |  |
| Open in another tool | Open the folder of a tab in another tool of the app | Niche | ✅ Yes | Not from the diff |

### Keyboard, menus and lists

| Feature | What it does | Tier | Fastforward | Notes |
| --- | --- | --- | --- | --- |
| Keyboard | Work every list, column and popup by keyboard | Common | ✅ Yes |  |
| Key bindings | Change the shortcuts | Common | ❌ No |  |
| Command palette | Find any command by typing | Common | ❌ No |  |
| Paths | Act on any path the app shows | Niche | ✅ Yes | Open with Paint does nothing yet; the menu of Windows on Windows only |
| Menus | Pick from a menu | Core | ✅ Yes |  |
| Lists | Scroll a list | Core | ✅ Yes |  |
| Filters | Narrow a list or a search to what is typed | Common | ✅ Yes |  |
| Text boxes | Type into the boxes of the app | Core | ✅ Yes |  |

### Look and settings

| Feature | What it does | Tier | Fastforward | Notes |
| --- | --- | --- | --- | --- |
| Scrollbars | Show where a list or a text is scrolled to, and scroll it | Core | ✅ Yes |  |
| Themes | Light and dark, colors and fonts | Common | ✅ Yes |  |
| Tooltips | Say what a control does, and show text cut short | Core | ✅ Yes |  |
| Notices | Say what happened, and why something wasn't done | Core | ✅ Yes |  |
| Settings | Change the settings | Core | 🟡 Partial | JSON files; no settings page |

### App

| Feature | What it does | Tier | Fastforward | Notes |
| --- | --- | --- | --- | --- |
| Updates | Update the app | Common | ✅ Yes |  |
| Run as administrator | Show that the app runs as administrator or root | Common | ✅ Yes |  |
| Platforms | Run on Windows, macOS and Linux | Niche | ✅ Yes | Windows x64, macOS on Apple silicon, Linux x64; none without a GPU Chromium allows |
| Portable | Run from a folder of its own, its settings kept in it | Common | ❌ No | `--user-data-dir` keeps the settings and state in a folder of one's choosing |
| Languages | Show the app in other languages | Common | ❌ No | English only; every sentence is in one dictionary |
| Screen readers | Name every control to assistive technology | Common | 🟡 Partial | Not the rows of the lists drawn on a canvas; menus only by their role |
| AI | Explain, write and fix with AI | Advanced | ❌ No |  |

## Common: Text

- What the views of text share, the viewer, the editor, the diff and the code blocks of a Markdown preview, drawn as cells by one engine

- Reference apps: VS Code, Sublime Text, Notepad++, WinMerge and the Lister of Total Commander

### Drawing

| Feature | What it does | Tier | Fastforward | Notes |
| --- | --- | --- | --- | --- |
| One look | Draw a text alike in every view | Niche | ✅ Yes |  |
| Marks of the app | Draw the signs the app adds to a text | Advanced | ✅ Yes |  |
| Line numbers | Number the lines | Core | 🟡 Partial | In the editor and the diff; empty in the viewer, which reads a file by byte position |
| Syntax highlighting | Color the code | Common | ✅ Yes | Nothing over 10 MB; by color alone, never bold or italic |
| Right-to-left text | Show Arabic and Hebrew right to left, their letters joined | Common | ❌ No | Drawn left to right, each letter in the form it has alone |
| Ligatures | Join characters into the ligatures of the font | Advanced | ❌ No | The font without them first in the settings |
| Zoom | Make the text larger or smaller for now | Core | ❌ No | Only by the size of the font in the settings |
| Indent guides | Draw a thin line at each level of indentation | Common | ❌ No |  |
| Rulers | Draw a line down the text at a column | Common | ❌ No |  |
| Current line | Tint the line the cursor is on | Common | ❌ No |  |
| Bracket pair colors | Color each level of brackets apart | Niche | ❌ No | The editor marks the bracket matching the one at the cursor |
| Sticky scroll | Keep the lines of the blocks around the top in sight | Niche | ❌ No |  |

### Whitespace and characters

| Feature | What it does | Tier | Fastforward | Notes |
| --- | --- | --- | --- | --- |
| Show whitespace | Draw the spaces, tabs and line ends | Common | ✅ Yes |  |
| Control characters | Draw the characters that have no shape of their own | Common | ✅ Yes | A NUL copied on Windows as ␀ |
| Invisible characters | Draw the characters that show nothing, take no room or turn text around | Advanced | ✅ Yes |  |
| Confusable characters | Mark a character that passes for another, as a Cyrillic а for a Latin a | Niche | ❌ No |  |
| Wrap | Wrap long lines | Core | ✅ Yes |  |
| Line endings | End a line where the file ends it | Common | ✅ Yes |  |
| Encodings | Read a text in its encoding | Common | ✅ Yes | No East Asian encodings, as Shift JIS, GBK or Big5 |

### Scrolling

| Feature | What it does | Tier | Fastforward | Notes |
| --- | --- | --- | --- | --- |
| Scrolling | Scroll by whole rows, a few a notch | Common | ✅ Yes |  |
| Sideways | Scroll long lines across | Common | ✅ Yes |  |
| Scrollbar | Show where a text is scrolled to and what it holds | Common | ✅ Yes |  |

### Selecting and finding

| Feature | What it does | Tier | Fastforward | Notes |
| --- | --- | --- | --- | --- |
| Select and copy | Select text with the pointer and copy it | Core | ✅ Yes |  |
| Select by keyboard | Select text with Shift and the arrow keys | Core | 🟡 Partial | In the editor; not in the viewer or the diff, whose keys scroll |
| Context menu | Copy, select all and more from a right click | Core | ❌ No |  |
| Occurrences | Mark the other copies of the text selected | Common | ✅ Yes | Only in the rows drawn, for a text of one line of 200 characters at most |
| Find toggles | Find in its case, by whole words or by a pattern | Common | ✅ Yes | Regular expressions within a line |
| Find in selection | Find only in the text selected | Common | ❌ No |  |
| Find history | Search again for what was searched before | Common | ❌ No |  |
| Go to a line | Go to a line by its number | Common | 🟡 Partial | In the editor; not in the viewer or the diff |
| Column selection | Select a column, a stretch of each line | Advanced | 🟡 Partial | In the editor; not in the viewer or the diff |
| Copy with colors | Copy the text with its colors, for a document or a mail | Advanced | ❌ No | Copied as plain text |
| Links | Open a URL or a path in the text | Common | ❌ No |  |

### App

| Feature | What it does | Tier | Fastforward | Notes |
| --- | --- | --- | --- | --- |
| Screen readers | Read the text to assistive technology | Common | ❌ No | The text is drawn as cells and is in no element of the page |
| Print | Print the text | Common | ❌ No |  |

<!-- prettier-ignore-end -->

## Tools

- @FEATURES-CANVAS.md
- @FEATURES-COMMANDER.md
- @FEATURES-DIFF.md
- @FEATURES-EDITOR.md
- @FEATURES-GIT.md
- @FEATURES-TERMINAL.md
- @FEATURES-VIEWER.md
