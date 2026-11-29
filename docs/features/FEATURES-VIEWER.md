# FEATURES-VIEWER

<!-- prettier-ignore-start -->

- What a file viewer can do, and how much of it Fastforward's viewer does

- Fastforward: ✅ Yes, 🟡 Partial, ❌ No

- Tier, a judgement call from what the viewers of Total Commander, Double Commander, Far Manager, Midnight Commander, Directory Opus, XYplorer and the preview of Explorer and Finder offer: Core is in nearly every viewer, Common in most, Advanced in a few, Niche in one or two, if any

- What the viewer shares with the other views of text and with every tool, [FEATURES](FEATURES.md) lists

## Files

| Feature | What it does | Tier | Fastforward | Notes |
| --- | --- | --- | --- | --- |
| View a file | Show a file without its app | Common | ✅ Yes |  |
| Open from other tools | View a file from the commander or a git client | Common | ✅ Yes | From the menu of any path too, files of archives and versions of git included |
| Follow changes | Show a file anew once it changes | Advanced | ✅ Yes | Misses a change in its middle that keeps its size and dates; F2 reads it anew |
| Restore after a restart | Open the files viewed again once the app starts | Common | ✅ Yes |  |
| Versions | Show a file as git kept it at a commit or in the index | Niche | ✅ Yes | Every commit that changed it, following renames, and the index |
| Edit | Turn the file viewed into one edited | Core | ✅ Yes | Not a copy taken out of an archive or a commit, nor a version of git |

## Text and bytes

| Feature | What it does | Tier | Fastforward | Notes |
| --- | --- | --- | --- | --- |
| Text | Show a file as text, of any size | Core | ✅ Yes | Copies a whole file of up to 50 MB |
| Hex | Show a file as bytes | Common | ✅ Yes | No cursor; copies a whole file of up to 16 MB |
| Encodings | Read a text in its encoding | Common | ✅ Yes | Or as its bytes, as many a row as fit |
| Tab width | Show how wide a tab is drawn and why | Advanced | ✅ Yes | No width of its own for one tab |
| Find in the file | Search the text of a file | Common | ✅ Yes | Regular expressions within a line, none in a PDF; gives up after 3 s on a part |

## Previews

| Feature | What it does | Tier | Fastforward | Notes |
| --- | --- | --- | --- | --- |
| Images | Preview images | Common | ✅ Yes | Fitted or at their real size, SVG too |
| Markdown | Preview Markdown rendered | Advanced | ✅ Yes | `markdown-it`, with its Mermaid diagrams, images, links and find |
| PDF | Preview PDFs | Common | ✅ Yes | `pdfjs-dist`; none locked with a password |
| Media | Play audio and video | Common | ❌ No |  |
| Other documents | Preview office documents and others | Advanced | ❌ No |  |

<!-- prettier-ignore-end -->
