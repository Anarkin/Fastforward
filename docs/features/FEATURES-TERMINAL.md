# FEATURES-TERMINAL

<!-- prettier-ignore-start -->

- Reference apps: Windows Terminal, iTerm2, WezTerm, kitty, Ghostty, Alacritty, Warp and VS Code's terminal

- The sequence is the escape sequence or variable programs use for the feature, where there is one

## Shells

| Feature | What it does | Sequence | Tier | Fastforward | Notes |
| --- | --- | --- | --- | --- | --- |
| Default shell | Start the user's shell | — | Core | ✅ Yes |  |
| Choose the shell | Run another shell, with its arguments | — | Core | ✅ Yes | The same for every tab |
| Profiles | Keep several shells, each with its own settings, in a menu | — | Common | ❌ No | One shell for every tab |
| WSL | List the WSL distributions as shells | — | Advanced | ❌ No | `wsl.exe` as the shell runs the default one |
| Restart a shell | Start a new shell once one exits | — | Common | ✅ Yes |  |
| Windows console | Run console programs through ConPTY | — | Common | ✅ Yes |  |
| Environment | Tell programs what terminal they run in | `TERM`, `COLORTERM`, `TERM_PROGRAM` | Common | ✅ Yes |  |
| SSH | Keep remote hosts in a list and connect to them | — | Advanced | ❌ No | `ssh` runs in the shell |
| Serial ports | Connect to a serial port | — | Niche | ❌ No |  |

## Tabs and sessions

| Feature | What it does | Sequence | Tier | Fastforward | Notes |
| --- | --- | --- | --- | --- | --- |
| Tabs | Run shells side by side in tabs | — | Core | ✅ Yes |  |
| Recent folders | Open a shell in a folder worked in before | — | Advanced | ✅ Yes |  |
| Open from other tools | Open a shell in the folder of a file manager, editor or git client | — | Common | ✅ Yes |  |
| New tab in the same folder | Open another shell where this one is | — | Common | ❌ No | Once a command ran there, the Terminal submenu of the + menu offers it |
| Folder of the shell | Know the folder the shell is in | OSC 7, OSC 9;9 | Common | ✅ Yes | Other shells only by telling it themselves; a share only on the server the shell started on |
| Background shells | Keep shells running in the tabs not shown | — | Core | ✅ Yes | Not the cursor a program saved, its character sets or its tab stops |
| Survive a reload | Keep the shells running while the window's page reloads | — | Niche | ✅ Yes |  |
| Restore after a restart | Reopen the tabs and their shells once the app starts again | — | Common | 🟡 Partial | A new shell in the folder it was in, without its output |
| Ask before closing | Ask before closing a tab, or quitting, while a shell runs | — | Common | ✅ Yes | Whether a command runs or not |
| Crash isolation | Keep a crash of the shells' process from taking the window | — | Advanced | ✅ Yes |  |
| Heavy output | Stay responsive while a program prints without end | — | Common | ✅ Yes |  |
| Split panes | Show several shells in one tab | — | Core | ❌ No |  |
| Drop-down window | Show a terminal from the top of the screen on a hotkey | — | Advanced | ❌ No |  |
| Broadcast input | Type into several shells at once | — | Advanced | ❌ No |  |
| Rename a tab | Give a tab a name of one's own | — | Common | ❌ No | Named after the folder of its shell |
| Title from programs | Show the title a program sets | OSC 0, OSC 2 | Core | ❌ No | Named after the folder of its shell |
| tmux integration | Show the windows and panes of tmux as tabs and panes | tmux control mode | Niche | ❌ No |  |

## Display

| Feature | What it does | Sequence | Tier | Fastforward | Notes |
| --- | --- | --- | --- | --- | --- |
| GPU rendering | Draw the screen with the GPU | — | Common | ✅ Yes |  |
| Font | Choose the font, its size and the line height | — | Core | ✅ Yes |  |
| Zoom | Make the text larger or smaller for now | — | Core | ❌ No |  |
| Ligatures | Join characters into the ligatures of the font | — | Common | ❌ No |  |
| Colors | Set the 16 colors, the background, text and selection | — | Core | ✅ Yes |  |
| Color schemes | Choose from ready-made sets of the colors | — | Common | ❌ No | Each color set one by one in the settings |
| Colors from programs | Let programs change the colors | OSC 4, OSC 10, OSC 11, OSC 12 | Common | ✅ Yes |  |
| True color | Draw 24-bit colors | SGR 38;2, SGR 48;2 | Core | ✅ Yes |  |
| Underline styles | Draw curly, dotted, dashed and double underlines, in a color of their own | SGR 4:3, SGR 58 | Common | ✅ Yes |  |
| Minimum contrast | Lighten or darken text too close to its background | — | Advanced | ✅ Yes |  |
| Wide characters | Draw emoji and East Asian characters two cells wide | — | Core | ✅ Yes |  |
| Box drawing | Draw the lines, blocks and Powerline symbols to fill their cells, joined row to row | — | Common | ✅ Yes | Not by the DOM renderer, whose lines of the font leave gaps between rows |
| Cursor style | A block, bar or underline, blinking or steady | DECSCUSR | Common | ✅ Yes |  |
| Synchronized output | Draw a burst of changes at once rather than as it comes | `CSI ? 2026 h` | Common | ✅ Yes |  |
| Images | Show images in the terminal | Sixel, iTerm2 images, kitty graphics | Common | ❌ No |  |
| Transparency | Make the background see-through, or an image | — | Common | ❌ No |  |

## Input

| Feature | What it does | Sequence | Tier | Fastforward | Notes |
| --- | --- | --- | --- | --- | --- |
| Copy | Copy the selected text | — | Core | ✅ Yes |  |
| Copy with colors | Copy the text with its colors, for a document or a mail | — | Advanced | ❌ No | Copied as plain text |
| Paste | Paste the clipboard | — | Core | ✅ Yes |  |
| Bracketed paste | Let the shell tell what is pasted from what is typed | `CSI ? 2004 h` | Common | ✅ Yes |  |
| Paste warnings | Ask before pasting several lines or a lot of text | — | Common | ❌ No |  |
| Copy on select | Copy what is selected, and paste on a middle click | — | Common | ❌ No |  |
| Context menu | Copy, paste and more from a right click | — | Common | ❌ No |  |
| Selection | Select words and lines by clicking | — | Core | ✅ Yes |  |
| Block selection | Select a rectangle of cells by dragging | — | Common | ✅ Yes | Alt+drag, not listed in F1 |
| Select by keyboard | Select and copy text with the keys, without the pointer | — | Advanced | ❌ No |  |
| Click to move the cursor | Move the cursor of the prompt to where a click falls | — | Advanced | ✅ Yes | Alt+click, by arrow keys sent to the shell, not while scrolled back; not listed in F1 |
| Keys left to programs | Send the shell the keys the app doesn't need | — | Core | ✅ Yes | All but the few shortcuts the app keeps |
| Option as Meta | Send Option as Meta on macOS | — | Common | ❌ No | Option types characters as macOS has it |
| Full keyboard reporting | Tell programs every key and modifier | kitty keyboard protocol | Advanced | ❌ No |  |
| Input methods | Compose text with an input method | — | Core | ✅ Yes |  |
| Mouse in programs | Let programs read clicks, drags and the wheel | `CSI ? 1000 h`, `CSI ? 1006 h` | Core | ✅ Yes |  |
| Focus reporting | Tell programs when the terminal gains or loses the focus | `CSI ? 1004 h` | Common | ✅ Yes |  |
| Drop files | Drop a file on the terminal to type its path | — | Common | ❌ No |  |

## Scrollback

| Feature | What it does | Sequence | Tier | Fastforward | Notes |
| --- | --- | --- | --- | --- | --- |
| Scrollback | Keep the lines scrolled off the top | — | Core | ✅ Yes | Up to 100,000 lines |
| Scroll | Scroll back through the output | — | Core | ✅ Yes |  |
| Scroll by keyboard | Scroll back a line, a page or to either end by keys | — | Core | 🟡 Partial | Only a page, on Shift+PgUp and Shift+PgDn, not listed in F1 |
| Alternate screen | Keep full-screen programs out of the scrollback | `CSI ? 1049 h` | Core | ✅ Yes |  |
| Reflow | Wrap lines anew when the window is resized | — | Common | ✅ Yes |  |
| Find | Search the scrollback | — | Core | ✅ Yes | Not on the track of the scrollbar yet |
| Clear | Clear the screen and the scrollback from a command | — | Core | ❌ No | The shell's `clear` and `cls` work |
| Save the output | Save the scrollback as text | — | Advanced | ❌ No |  |

## Shell integration

| Feature | What it does | Sequence | Tier | Fastforward | Notes |
| --- | --- | --- | --- | --- | --- |
| Command marks | Mark where each prompt, command and its output start | OSC 133 | Common | ❌ No | The shells are set up to tell only their folder |
| Jump to a prompt | Scroll to the previous or next command | OSC 133 | Common | ❌ No |  |
| Exit status | Mark the commands that failed | OSC 133;D | Advanced | ❌ No |  |
| Select an output | Select or copy the output of one command | OSC 133 | Advanced | ❌ No |  |
| Suggestions | Suggest commands from the history as one types | — | Advanced | ❌ No |  |

## Links and clipboard

| Feature | What it does | Sequence | Tier | Fastforward | Notes |
| --- | --- | --- | --- | --- | --- |
| Links | Open the URLs printed | — | Core | ❌ No |  |
| Hyperlinks | Open the links programs print | OSC 8 | Common | ❌ No | `xterm.js` underlines them, but nothing opens them |
| File paths | Open the paths printed | — | Advanced | ❌ No |  |
| Clipboard from programs | Let programs copy, over SSH too | OSC 52 | Common | ❌ No |  |

## Notifications

| Feature | What it does | Sequence | Tier | Fastforward | Notes |
| --- | --- | --- | --- | --- | --- |
| Bell | Sound or flash on a bell | BEL | Core | ❌ No |  |
| Notifications | Show the desktop notifications programs send | OSC 9, OSC 777 | Advanced | ❌ No | OSC 9;9 tells the folder of the shell |
| Progress | Show the progress a program reports on its tab | OSC 9;4 | Advanced | ❌ No |  |
| Activity | Mark tabs with new output or a finished command | — | Advanced | ❌ No |  |

## App

| Feature | What it does | Sequence | Tier | Fastforward | Notes |
| --- | --- | --- | --- | --- | --- |
| Settings | Change the settings | — | Common | 🟡 Partial | No settings page; a new shell or arguments apply to the shells started after |
| Screen readers | Read the output to assistive technology | — | Common | ❌ No | The screen reader mode of `xterm.js` is off |
| Triggers | Act on text that matches a pattern | — | Niche | ❌ No |  |
| Recording | Record a session to play back | — | Niche | ❌ No |  |

<!-- prettier-ignore-end -->
