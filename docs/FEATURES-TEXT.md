# FEATURES-TEXT

<!-- prettier-ignore-start -->

- What the views of text share, the viewer, the editor, the diff and the code blocks of a Markdown preview, drawn as cells by one engine

- Reference apps: VS Code, Sublime Text, Notepad++, WinMerge and the Lister of Total Commander

## Drawing

| Feature | What it does | Tier | State | Notes |
| --- | --- | --- | --- | --- |
| One look | Draw a text alike in every view | Niche | ✅ |  |
| Marks of the app | Draw the signs the app adds to a text | Advanced | ✅ |  |
| Line numbers | Number the lines | Core | 🟡 | In the editor and the diff; empty in the viewer, which reads a file by byte position |
| Syntax highlighting | Color the code | Common | ✅ | Nothing over 10 MB; by color alone, never bold or italic |
| Right-to-left text | Show Arabic and Hebrew right to left, their letters joined | Common | ❌ | Drawn left to right, each letter in the form it has alone |
| Ligatures | Join characters into the ligatures of the font | Advanced | ❌ | The font without them first in the settings |
| Zoom | Make the text larger or smaller for now | Core | ✅ | From half the cell of the font to three times it; not the lists of git and the commander |
| Indent guides | Draw a thin line at each level of indentation | Common | ❌ |  |
| Rulers | Draw a line down the text at a column | Common | ❌ |  |
| Current line | Tint the line the cursor is on | Common | ❌ |  |
| Bracket pair colors | Color each level of brackets apart | Niche | ❌ | The editor marks the bracket matching the one at the cursor |
| Sticky scroll | Keep the lines of the blocks around the top in sight | Niche | ❌ |  |

## Whitespace and characters

| Feature | What it does | Tier | State | Notes |
| --- | --- | --- | --- | --- |
| Show whitespace | Draw the spaces, tabs and line ends | Common | ✅ |  |
| Control characters | Draw the characters that have no shape of their own | Common | ✅ | A NUL copied on Windows as ␀ |
| Invisible characters | Draw the characters that show nothing, take no room or turn text around | Advanced | ✅ |  |
| Confusable characters | Mark a character that passes for another, as a Cyrillic а for a Latin a | Niche | ❌ |  |
| Wrap | Wrap long lines | Core | ✅ |  |
| Line endings | End a line where the file ends it | Common | ✅ |  |
| Encodings | Read a text in its encoding | Common | ✅ | No East Asian encodings, as Shift JIS, GBK or Big5 |

## Scrolling

| Feature | What it does | Tier | State | Notes |
| --- | --- | --- | --- | --- |
| Scrolling | Scroll by whole rows, a few a notch | Common | ✅ |  |
| Sideways | Scroll long lines across | Common | ✅ |  |
| Scrollbar | Show where a text is scrolled to and what it holds | Common | ✅ |  |

## Selecting and finding

| Feature | What it does | Tier | State | Notes |
| --- | --- | --- | --- | --- |
| Select and copy | Select text with the pointer and copy it | Core | ✅ |  |
| Select by keyboard | Select text with Shift and the arrow keys | Core | 🟡 | In the editor; not in the viewer or the diff, whose keys scroll |
| Context menu | Copy, select all and more from a right click | Core | ❌ |  |
| Occurrences | Mark the other copies of the text selected | Common | ✅ | Only in the rows drawn, for a text of one line of 200 characters at most |
| Find toggles | Find in its case, by whole words or by a pattern | Common | ✅ | Regular expressions within a line |
| Find in selection | Find only in the text selected | Common | ❌ |  |
| Find history | Search again for what was searched before | Common | ❌ |  |
| Go to a line | Go to a line by its number | Common | 🟡 | In the editor; not in the viewer or the diff |
| Column selection | Select a column, a stretch of each line | Advanced | 🟡 | In the editor; not in the viewer or the diff |
| Copy with colors | Copy the text with its colors, for a document or a mail | Advanced | ❌ | Copied as plain text |
| Links | Open a URL or a path in the text | Common | ❌ |  |

## App

| Feature | What it does | Tier | State | Notes |
| --- | --- | --- | --- | --- |
| Screen readers | Read the text to assistive technology | Common | ❌ | The text is drawn as cells and is in no element of the page |
| Print | Print the text | Common | ❌ |  |

<!-- prettier-ignore-end -->
