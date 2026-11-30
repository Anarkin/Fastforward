# FEATURES-TERMINAL

<!-- prettier-ignore-start -->

- Reference apps: Windows Terminal, iTerm2, WezTerm, kitty, Ghostty, Alacritty, Warp and VS Code's terminal

- The sequence is the escape sequence or variable programs use for the feature, where there is one

## Shells

| Feature | What it does | Sequence | Tier | Fastforward | Notes |
| --- | --- | --- | --- | --- | --- |
| Default shell | Start the user's shell | — | Core | ✅ |  |
| Choose the shell | Run another shell, with its arguments | — | Core | ✅ | The same for every tab |
| Profiles | Keep several shells, each with its own settings, in a menu | — | Common | ❌ | One shell for every tab |
| WSL | List the WSL distributions as shells | — | Advanced | ❌ | `wsl.exe` as the shell runs the default one |
| Restart a shell | Start a new shell once one exits | — | Common | ✅ |  |
| Windows console | Run console programs through ConPTY | — | Common | ✅ |  |
| Environment | Tell programs what terminal they run in | `TERM`, `COLORTERM`, `TERM_PROGRAM` | Common | ✅ |  |
| SSH | Keep remote hosts in a list and connect to them | — | Advanced | ❌ | `ssh` runs in the shell |
| Serial ports | Connect to a serial port | — | Niche | ❌ |  |

## Tabs and sessions

| Feature | What it does | Sequence | Tier | Fastforward | Notes |
| --- | --- | --- | --- | --- | --- |
| Tabs | Run shells side by side in tabs | — | Core | ✅ |  |
| Recent folders | Open a shell in a folder worked in before | — | Advanced | ✅ |  |
| Open from other tools | Open a shell in the folder of a file manager, editor or git client | — | Common | ✅ |  |
| New tab in the same folder | Open another shell where this one is | — | Common | ❌ | Once a command ran there, the Terminal submenu of the + menu offers it |
| Folder of the shell | Know the folder the shell is in | OSC 7, OSC 9;9 | Common | ✅ | Other shells only by telling it themselves; a share only on the server the shell started on |
| Background shells | Keep shells running in the tabs not shown | — | Core | ✅ | Not the cursor a program saved, its character sets or its tab stops |
| Survive a reload | Keep the shells running while the window's page reloads | — | Niche | ✅ |  |
| Restore after a restart | Reopen the tabs and their shells once the app starts again | — | Common | 🟡 | A new shell in the folder it was in, without its output |
| Ask before closing | Ask before closing a tab, or quitting, while a shell runs | — | Common | ✅ | Whether a command runs or not |
| Crash isolation | Keep a crash of the shells' process from taking the window | — | Advanced | ✅ |  |
| Heavy output | Stay responsive while a program prints without end | — | Common | ✅ |  |
| Split panes | Show several shells in one tab | — | Core | ❌ |  |
| Drop-down window | Show a terminal from the top of the screen on a hotkey | — | Advanced | ❌ |  |
| Broadcast input | Type into several shells at once | — | Advanced | ❌ |  |
| Rename a tab | Give a tab a name of one's own | — | Common | ❌ | Named after the folder of its shell |
| Title from programs | Show the title a program sets | OSC 0, OSC 2 | Core | ❌ | Named after the folder of its shell |
| tmux integration | Show the windows and panes of tmux as tabs and panes | tmux control mode | Niche | ❌ |  |

## Display

| Feature | What it does | Sequence | Tier | Fastforward | Notes |
| --- | --- | --- | --- | --- | --- |
| GPU rendering | Draw the screen with the GPU | — | Common | ✅ |  |
| Font | Choose the font, its size and the line height | — | Core | ✅ |  |
| Zoom | Make the text larger or smaller for now | — | Core | ✅ | From half the cell of the font to three times it; its exact steps with WebGL alone |
| Ligatures | Join characters into the ligatures of the font | — | Common | ❌ |  |
| Colors | Set the 16 colors, the background, text and selection | — | Core | ✅ |  |
| Color schemes | Choose from ready-made sets of the colors | — | Common | ❌ | Each color set one by one in the settings |
| Colors from programs | Let programs change the colors | OSC 4, OSC 10, OSC 11, OSC 12 | Common | ✅ |  |
| True color | Draw 24-bit colors | SGR 38;2, SGR 48;2 | Core | ✅ |  |
| Underline styles | Draw curly, dotted, dashed and double underlines, in a color of their own | SGR 4:3, SGR 58 | Common | ✅ |  |
| Minimum contrast | Lighten or darken text too close to its background | — | Advanced | ✅ |  |
| Wide characters | Draw emoji and East Asian characters two cells wide | — | Core | ✅ |  |
| Box drawing | Draw the lines, blocks and Powerline symbols to fill their cells, joined row to row | — | Common | ✅ | Not by the DOM renderer, whose lines of the font leave gaps between rows |
| Cursor style | A block, bar or underline, blinking or steady | DECSCUSR | Common | ✅ |  |
| Synchronized output | Draw a burst of changes at once rather than as it comes | `CSI ? 2026 h` | Common | ✅ |  |
| Images | Show images in the terminal | Sixel, iTerm2 images, kitty graphics | Common | ❌ |  |
| Transparency | Make the background see-through, or an image | — | Common | ❌ |  |

## Input

| Feature | What it does | Sequence | Tier | Fastforward | Notes |
| --- | --- | --- | --- | --- | --- |
| Copy | Copy the selected text | — | Core | ✅ |  |
| Copy with colors | Copy the text with its colors, for a document or a mail | — | Advanced | ❌ | Copied as plain text |
| Paste | Paste the clipboard | — | Core | ✅ |  |
| Bracketed paste | Let the shell tell what is pasted from what is typed | `CSI ? 2004 h` | Common | ✅ |  |
| Paste warnings | Ask before pasting several lines or a lot of text | — | Common | ❌ |  |
| Copy on select | Copy what is selected, and paste on a middle click | — | Common | ❌ |  |
| Context menu | Copy, paste and more from a right click | — | Common | ❌ |  |
| Selection | Select words and lines by clicking | — | Core | ✅ |  |
| Block selection | Select a rectangle of cells by dragging | — | Common | ✅ | Alt+drag, not listed in F1 |
| Select by keyboard | Select and copy text with the keys, without the pointer | — | Advanced | ❌ |  |
| Click to move the cursor | Move the cursor of the prompt to where a click falls | — | Advanced | ✅ | Alt+click, by arrow keys sent to the shell, not while scrolled back; not listed in F1 |
| Keys left to programs | Send the shell the keys the app doesn't need | — | Core | ✅ | All but the few shortcuts the app keeps |
| Option as Meta | Send Option as Meta on macOS | — | Common | ❌ | Option types characters as macOS has it |
| Full keyboard reporting | Tell programs every key and modifier | kitty keyboard protocol | Advanced | ❌ |  |
| Input methods | Compose text with an input method | — | Core | ✅ |  |
| Mouse in programs | Let programs read clicks, drags and the wheel | `CSI ? 1000 h`, `CSI ? 1006 h` | Core | ✅ |  |
| Focus reporting | Tell programs when the terminal gains or loses the focus | `CSI ? 1004 h` | Common | ✅ |  |
| Drop files | Drop a file on the terminal to type its path | — | Common | ❌ |  |

## Scrollback

| Feature | What it does | Sequence | Tier | Fastforward | Notes |
| --- | --- | --- | --- | --- | --- |
| Scrollback | Keep the lines scrolled off the top | — | Core | ✅ | Up to 100,000 lines |
| Scroll | Scroll back through the output | — | Core | ✅ |  |
| Scroll by keyboard | Scroll back a line, a page or to either end by keys | — | Core | 🟡 | Only a page, on Shift+PgUp and Shift+PgDn, not listed in F1 |
| Alternate screen | Keep full-screen programs out of the scrollback | `CSI ? 1049 h` | Core | ✅ |  |
| Reflow | Wrap lines anew when the window is resized | — | Common | ✅ |  |
| Find | Search the scrollback | — | Core | ✅ | Not on the track of the scrollbar yet |
| Clear | Clear the screen and the scrollback from a command | — | Core | ❌ | The shell's `clear` and `cls` work |
| Save the output | Save the scrollback as text | — | Advanced | ❌ |  |

## Shell integration

| Feature | What it does | Sequence | Tier | Fastforward | Notes |
| --- | --- | --- | --- | --- | --- |
| Command marks | Mark where each prompt, command and its output start | OSC 133 | Common | ❌ | The shells are set up to tell only their folder |
| Jump to a prompt | Scroll to the previous or next command | OSC 133 | Common | ❌ |  |
| Exit status | Mark the commands that failed | OSC 133;D | Advanced | ❌ |  |
| Select an output | Select or copy the output of one command | OSC 133 | Advanced | ❌ |  |
| Suggestions | Suggest commands from the history as one types | — | Advanced | ❌ |  |

## Links and clipboard

| Feature | What it does | Sequence | Tier | Fastforward | Notes |
| --- | --- | --- | --- | --- | --- |
| Links | Open the URLs printed | — | Core | ❌ |  |
| Hyperlinks | Open the links programs print | OSC 8 | Common | ❌ | `xterm.js` underlines them, but nothing opens them |
| File paths | Open the paths printed | — | Advanced | ❌ |  |
| Clipboard from programs | Let programs copy, over SSH too | OSC 52 | Common | ❌ |  |

## Notifications

| Feature | What it does | Sequence | Tier | Fastforward | Notes |
| --- | --- | --- | --- | --- | --- |
| Bell | Sound or flash on a bell | BEL | Core | ❌ |  |
| Notifications | Show the desktop notifications programs send | OSC 9, OSC 777 | Advanced | ❌ | OSC 9;9 tells the folder of the shell |
| Progress | Show the progress a program reports on its tab | OSC 9;4 | Advanced | ❌ |  |
| Activity | Mark tabs with new output or a finished command | — | Advanced | ❌ |  |

## App

| Feature | What it does | Sequence | Tier | Fastforward | Notes |
| --- | --- | --- | --- | --- | --- |
| Settings | Change the settings | — | Common | 🟡 | No settings page; a new shell or arguments apply to the shells started after |
| Screen readers | Read the output to assistive technology | — | Common | ❌ | The screen reader mode of `xterm.js` is off |
| Triggers | Act on text that matches a pattern | — | Niche | ❌ |  |
| Recording | Record a session to play back | — | Niche | ❌ |  |

<!-- prettier-ignore-end -->
