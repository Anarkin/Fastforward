# FEATURES-VIEWER

<!-- prettier-ignore-start -->

- Reference apps: the viewers of Total Commander, Double Commander, Far Manager, Midnight Commander, Directory Opus, XYplorer and the preview of Explorer and Finder

## Files

| Feature | What it does | Tier | State | Notes |
| --- | --- | --- | --- | --- |
| View a file | Show a file without its app | Core | ✅ |  |
| Open from other tools | View a file from the commander or a git client | Common | ✅ |  |
| Next file | Show the next or previous file of the folder | Core | ❌ | Back to the commander and F3 on the next |
| Follow changes | Show a file anew once it changes | Advanced | ✅ | Misses a change in its middle that keeps its size and dates; F2 reads it anew |
| Follow the end | Keep a growing file scrolled to its end, as a log | Advanced | ❌ |  |
| Restore after a restart | Open the files viewed again once the app starts | Niche | ✅ |  |
| Versions | Show a file as git kept it at a commit or in the index | Niche | ✅ |  |
| Edit | Turn the file viewed into one edited | Core | ✅ | Not a copy taken out of an archive or a commit, nor a version of git |

## Text and bytes

| Feature | What it does | Tier | State | Notes |
| --- | --- | --- | --- | --- |
| Text | Show a file as text, of any size | Core | ✅ | Lines over 64 KiB cut into rows of 4 KiB; copies a whole file of up to 50 MB |
| Hex | Show a file as bytes | Common | ✅ | No cursor; copies a whole file of up to 16 MB |
| Encodings | Read a text in its encoding | Common | ✅ |  |
| Tab width | Show how wide a tab is drawn and why | Advanced | ✅ | No width of its own for one tab |
| Find in the file | Search the text of a file | Core | ✅ | Regular expressions within a line, none in a PDF; gives up after 3 s on a part |
| Find bytes | Search for bytes typed as hex | Common | ❌ |  |

## Previews

| Feature | What it does | Tier | State | Notes |
| --- | --- | --- | --- | --- |
| Images | Preview images | Common | ✅ | No TIFF, HEIC or camera RAW; none over 192 MB |
| Image zoom | Zoom an image in and out | Common | ✅ | From 10% to 1600% of its real size, around the pointer by the wheel; not in the diff |
| Rotate images | Turn an image a quarter at a time | Common | ❌ |  |
| Copy an image | Put the image shown on the clipboard | Advanced | ❌ |  |
| Markdown | Preview Markdown rendered | Advanced | ✅ | None over 1 MB; invisible characters not drawn in its prose; web images over https alone |
| PDF | Preview PDFs | Common | ✅ | None locked with a password; its zoom forgotten once its tab closes |
| Web pages | Preview HTML files rendered | Advanced | ❌ |  |
| Media | Play audio and video | Common | ❌ |  |
| Other documents | Preview office documents and others | Advanced | ❌ |  |

<!-- prettier-ignore-end -->
