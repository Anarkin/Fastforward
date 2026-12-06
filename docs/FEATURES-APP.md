# FEATURES-APP

<!-- prettier-ignore-start -->

- What every tool shares, the tabs and windows, the keyboard, the menus, the lists, the look and the settings of the app

- Reference apps: VS Code, Windows Terminal, Total Commander and Fork

## Tabs and windows

| Feature | What it does | Tier | State | Notes |
| --- | --- | --- | --- | --- |
| Tabs | Keep the tools open side by side in tabs | Core | ✅ |  |
| Go to a tab | Show a tab by its number, or from a list of them all | Common | ❌ | Ctrl+Tab steps through them in their order |
| Close several tabs | Close the other tabs, or those to the right | Common | ❌ | Closing a window closes its tabs |
| Reopen a closed tab | Open the tabs closed last again | Common | ❌ |  |
| Windows | Open the tools in more than one window | Common | ✅ | On Wayland no tab dragged between windows, nor sized in steps of a cell; no least size |
| Split the window | Show two tabs side by side in one window | Common | ❌ | Two windows side by side |
| Full screen | Fill the screen with a window | Common | 🟡 | On macOS alone, by its window button or View menu; none on Windows or Linux |
| Opening | Play the logo as a window opens | Niche | ✅ |  |
| Restore after a restart | Open every window and tab again once the app starts | Common | ✅ |  |
| Survive a reload | Keep a tab as it was while its page reloads | Niche | ✅ |  |
| Open from outside | Open the app from a terminal or the file manager | Common | ✅ |  |
| Path menu | Show the menu of the path of a tab, as a right click on the path does | Niche | ✅ |  |

## Keyboard, menus and lists

| Feature | What it does | Tier | State | Notes |
| --- | --- | --- | --- | --- |
| Keyboard | Work every list, column and popup by keyboard | Common | ✅ |  |
| Key bindings | Change the shortcuts | Common | ❌ |  |
| Command palette | Find any command by typing | Common | ❌ |  |
| Paths | Act on any path the app shows | Niche | ✅ | Open with Paint does nothing yet; the menu of Windows on Windows only |
| Menus | Pick from a menu | Core | ✅ |  |
| Lists | Scroll a list | Core | ✅ |  |
| Filters | Narrow a list or a search to what is typed | Common | ✅ |  |
| Text boxes | Type into the boxes of the app | Core | ✅ |  |

## Look and settings

| Feature | What it does | Tier | State | Notes |
| --- | --- | --- | --- | --- |
| Scrollbars | Show where a list or a text is scrolled to, and scroll it | Core | ✅ |  |
| Themes | Light and dark, colors and fonts | Common | ✅ |  |
| Tooltips | Say what a control does, and show text cut short | Core | ✅ |  |
| Notices | Say what happened, and why something wasn't done | Core | ✅ |  |
| Settings | Change the settings | Core | 🟡 | JSON files; no settings page |

## App

| Feature | What it does | Tier | State | Notes |
| --- | --- | --- | --- | --- |
| Updates | Update the app | Common | ✅ |  |
| Run as administrator | Show that the app runs as administrator or root | Common | ✅ |  |
| Platforms | Run on Windows, macOS and Linux | Niche | ✅ | Windows x64, macOS on Apple silicon, Linux x64; none without a GPU Chromium allows |
| Portable | Run from a folder of its own, its settings kept in it | Common | ❌ | `--user-data-dir` keeps the settings and state in a folder of one's choosing |
| Languages | Show the app in other languages | Common | ❌ | English only; every sentence is in one dictionary |
| Screen readers | Name every control to assistive technology | Common | 🟡 | Not the rows of the lists drawn on a canvas; menus only by their role |
| AI | Explain, write and fix with AI | Advanced | ❌ |  |

<!-- prettier-ignore-end -->
