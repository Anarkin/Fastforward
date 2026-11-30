# FEATURES-EDITOR

<!-- prettier-ignore-start -->

- Reference apps: VS Code, Sublime Text, Notepad++, Vim and the editor of Total Commander

## Files

| Feature | What it does | Tier | Fastforward | Notes |
| --- | --- | --- | --- | --- |
| Edit a file | Open a file to edit it | Core | ✅ | No Open dialog; from the commander or the menu of a path |
| Recent files | Open a file edited before | Common | ❌ |  |
| New file | Edit a file not there yet | Core | ✅ | Only by Shift+F4 in the commander, named first |
| Save | Write the file | Core | ✅ |  |
| Save as | Write the file under another name | Core | ❌ |  |
| Save all | Write every file changed at once | Common | 🟡 | Only as a window closes or the app quits |
| Unsaved changes | Mark a file changed and ask before dropping its changes | Core | ✅ |  |
| Read-only files | Ask before writing a file that is read-only | Common | ✅ |  |
| Outside changes | Follow a file changed on disk | Common | ✅ |  |
| Restore after a restart | Open the files edited again once the app starts | Common | ✅ |  |
| Survive a reload | Keep the text and its undo while the page reloads | Niche | ✅ |  |
| Large files | Open files of many megabytes | Common | 🟡 | Up to 50 MB; F3 views a larger one |
| Settings files | Edit the settings of the app | Advanced | ✅ | Problems told in notices, not on their lines |
| Files in archives | Edit a file inside an archive and put it back | Advanced | ✅ | Read-only from an archive that can't be changed, and once the app starts again |
| Files read as administrator | Edit a file in a folder only an administrator may read | Advanced | ❌ |  |
| From the viewer | Switch a file viewed to editing it | Common | ✅ |  |
| To the viewer | Switch a file edited to viewing it | Niche | ✅ |  |
| Compare versions | Diff the file with the versions git keeps of it | Advanced | ✅ |  |

## Text and encodings

| Feature | What it does | Tier | Fastforward | Notes |
| --- | --- | --- | --- | --- |
| Byte for byte | Change no byte that was not edited | Advanced | ✅ |  |
| Reopen in an encoding | Read the bytes again in another encoding | Common | ✅ |  |
| Save in an encoding | Write the text in another encoding | Common | ✅ | Refused while the text has characters the encoding lacks |
| Bytes it cannot decode | Keep bytes that are not text of the encoding | Niche | 🟡 | Drawn as a replacement character; saving them in another encoding refused |
| Binary files | Edit a file of binary data | Niche | ❌ | F3 views it as hex |

## Line endings

| Feature | What it does | Tier | Fastforward | Notes |
| --- | --- | --- | --- | --- |
| Keep the line endings | Write every line with the ending it was read with | Advanced | ✅ |  |
| Show the line ending | Say whether the file ends its lines in LF, CRLF or CR | Common | ✅ |  |
| Convert | End every line in LF or CRLF | Common | ✅ | None to CR |
| Line ending of a new file | End the lines of a new file as its project does | Advanced | ✅ |  |
| Where it comes from | Show where the line ending of new lines, the encoding, the indentation and the width of a tab come from | Niche | ✅ |  |

## Editing

| Feature | What it does | Tier | Fastforward | Notes |
| --- | --- | --- | --- | --- |
| Type and delete | Type text, and delete the character or the word beside the cursor | Core | ✅ |  |
| Overwrite | Type over the characters after the cursor | Common | ❌ |  |
| Input methods | Compose text with an input method | Core | ✅ | The underline of the part composed not drawn |
| Clipboard | Cut, copy and paste | Core | ✅ | No dragging of the text selected |
| Undo and redo | Take back and redo changes | Core | ✅ |  |
| Indent | Indent and outdent lines | Core | ✅ |  |
| Convert indentation | Turn the indentation of every line into tabs or into spaces | Common | ❌ | Left to a formatter, which knows the language |
| Keep the indentation | Start a new line as indented as the one before | Core | ✅ |  |
| Comment lines | Comment lines out and back in | Common | ✅ |  |
| Move lines | Move the lines selected up or down | Common | ✅ |  |
| Duplicate and delete lines | Copy or delete the lines selected | Common | ❌ |  |
| Sort and join lines | Sort the lines selected, or join them into one | Common | ❌ |  |
| Change case | Turn the text selected into upper or lower case | Common | ❌ |  |
| Close brackets | Type the closing bracket or quote with the opening one | Common | ✅ |  |
| Trim trailing whitespace | Drop the spaces at the ends of lines as saved | Common | 🟡 | Only by .editorconfig and on Ctrl+S, for the lines edited |
| Final newline | End the file with a line break as saved | Common | 🟡 | Only by .editorconfig and on Ctrl+S |
| Autocompletion | Suggest words and names as typed | Common | ❌ |  |

## Cursors and selections

| Feature | What it does | Tier | Fastforward | Notes |
| --- | --- | --- | --- | --- |
| Characters and words | Move the cursor a character or a word left or right, or to the start of the row | Core | ✅ | Not Alt+Left, Alt+Right, Cmd+Left and Cmd+Right of macOS |
| Smart Home | Go to the first character past the indentation, then to the start of the line | Common | ❌ | Home goes to the start of the row alone |
| Rows and pages | Move the cursor up or down a row or a page, or to either end of the file | Core | ✅ | Not Cmd+Up and Cmd+Down of macOS |
| Several cursors | Type at several places at once | Common | ✅ |  |
| Select all | Select the whole text | Core | ✅ |  |
| Cursors above and below | Add a cursor on the line above or below | Common | ✅ |  |
| Next occurrence | Select the next occurrence of the selection too | Common | ✅ |  |
| All occurrences | Select every occurrence of the selection at once | Common | ❌ | Ctrl+D steps to them one at a time |
| Column selection | Select a column, a cursor on each line | Common | ✅ |  |
| End of a wrapped row | Go to the end of the row rather than the line | Common | ✅ |  |
| Go to a line | Go to a line by its number | Common | ✅ |  |
| Go to a symbol | Go to a function, a class or a heading of the file by its name | Common | ❌ |  |
| Bookmarks | Mark lines to go back to | Common | ❌ |  |
| Bracket matching | Mark the bracket matching the one at the cursor | Common | ✅ | Brackets in strings and comments counted too |
| Go to the bracket | Move the cursor to the bracket matching the one beside it | Common | ❌ |  |

## Finding

| Feature | What it does | Tier | Fastforward | Notes |
| --- | --- | --- | --- | --- |
| Find | Find text in the file | Core | ✅ |  |
| Case, whole words, regular expressions | Find in its case, as whole words or by a pattern | Common | 🟡 | By the toggles of the find bar; no keys |
| Replace | Replace the match or every match | Core | ✅ |  |
| Occurrences | Mark the other copies of the word at the cursor or of the text selected | Common | ✅ | By text rather than by symbol; not on the scrollbar |
| Find in files | Find in every file of a folder | Common | ❌ |  |

## Display

| Feature | What it does | Tier | Fastforward | Notes |
| --- | --- | --- | --- | --- |
| Cursor | Draw the cursor as a block, bar or underline, blinking or steady | Common | ✅ |  |
| Status line | Show the line, column and selection | Common | 🟡 | No line number |
| Minimap | Show the whole file in small beside it | Common | ❌ |  |
| Folding | Fold blocks of code away | Common | ❌ |  |
| Split view | Show two places of a file, or two files, side by side in one tab | Common | ❌ |  |
| Change marks | Mark the lines changed since saved, or against git, beside their numbers | Common | ❌ |  |

## App

| Feature | What it does | Tier | Fastforward | Notes |
| --- | --- | --- | --- | --- |
| Keyboard | List every key of the editor | Common | ✅ |  |
| Settings | Set how new files and indentation are | Common | ✅ |  |
| EditorConfig | Follow the .editorconfig of a project | Common | ✅ |  |

<!-- prettier-ignore-end -->
