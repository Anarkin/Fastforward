# FEATURES-COMMANDER

<!-- prettier-ignore-start -->

- Reference apps: Total Commander, Double Commander, Far Manager, Midnight Commander, Directory Opus, XYplorer, ForkLift, Explorer and Finder

## Folders

| Feature | What it does | Tier | Fastforward | Notes |
| --- | --- | --- | --- | --- |
| Two sides | List a folder on each of two sides | Common | ✅ | No bar of buttons |
| Switch sides | Move between the sides | Common | ✅ |  |
| Open a folder | Go into a folder | Core | ✅ |  |
| Parent folder | Go up a folder | Core | ✅ |  |
| Back and forward | Retrace the folders a side went through | Core | ✅ | Up to 100 folders a side |
| Drives | Choose the drive of a side | Common | ✅ | On Windows only |
| Free space | Show the free space of the drive of a side | Common | ✅ | Read anew as a side lists, not as another program fills the drive |
| Open on the other side | Open the selected folder, or the one shown, on the other side | Common | ✅ |  |
| Swap the sides | Exchange the folders of the two sides | Common | ❌ |  |
| Type a path | Go to a folder by typing or pasting its path | Core | ✅ |  |
| Breadcrumbs | Go to a folder of the path by clicking it | Common | ❌ |  |
| Folder tree | Show the folders as a tree | Common | ❌ |  |
| Folder tabs | Keep several folders open on a side in tabs | Common | 🟡 | Tabs of the app with both sides each; none per side |
| Bookmarks | Keep folders at hand to go to | Core | ✅ |  |
| Recent folders | Go back to a folder visited before | Common | ❌ | Back and forward keep the folders of each side while the app runs |
| Outside changes | Refresh a folder when something changes it | Core | ✅ |  |
| Reread | Read the folder again | Core | ✅ |  |
| Restore after a restart | Open each side where it was once the app starts again | Common | ✅ | Not their back and forward |
| Folders of an administrator | Read folders only an administrator may open | Advanced | ✅ | Windows only; no copy, move, rename, copy as, new folder or file, edit, delete, pack or test yet |

## Listing

| Feature | What it does | Tier | Fastforward | Notes |
| --- | --- | --- | --- | --- |
| Details | List the name, extension, size and date of each file | Core | ✅ |  |
| Columns | Choose the details the list shows | Common | ❌ | Name, extension, size and date alone |
| Brief | List only the names, in several columns | Common | ❌ |  |
| Thumbnails | Show the files as tiles of their thumbnails | Common | ✅ | None of files kept online only |
| Icons | Show the icon of each file | Core | ✅ |  |
| Sort | Sort by name, extension, size or date, and reverse | Core | ✅ | By clicking a header; no keys |
| Hidden files | Show or hide hidden and system files | Core | ✅ |  |
| File colors | Color files by their extension | Common | ✅ |  |
| Group by color | Gather the files of each color together | Niche | ✅ |  |
| Filter | Show only the files whose names match what is typed | Common | ✅ |  |
| Quick search | Jump to a file by typing the start of its name | Core | 🟡 | Alt and a letter starts the filter rather than jumping |
| Folder sizes | Count the size of folders | Common | ✅ |  |
| Flat view | List the files of every subfolder together | Advanced | ✅ | Follows changes on Windows and macOS |
| Large folders | List folders of many thousands of files quickly | Core | ✅ |  |
| Links | Show links and where they lead | Common | 🟡 | Followed when opened; not marked as links |
| Repositories | Mark the folders that are git repositories | Niche | ✅ |  |

## Marking

| Feature | What it does | Tier | Fastforward | Notes |
| --- | --- | --- | --- | --- |
| Mark files | Mark files to act on them together | Core | ✅ |  |
| Mark all | Mark every file | Core | ✅ |  |
| Mark by pattern | Mark or unmark the files that match a pattern | Common | ✅ |  |
| Invert marks | Mark the files not marked | Common | ✅ |  |
| Totals | Count the items marked and listed, and their size | Core | ❌ |  |

## Files

| Feature | What it does | Tier | Fastforward | Notes |
| --- | --- | --- | --- | --- |
| Open a file | Open a file in its app | Core | ✅ |  |
| Open with | Open a file in an app chosen for it | Core | 🟡 | Through the menu of Windows alone |
| Copy | Copy files to the other side | Core | ✅ | No pipes, sockets or devices |
| Move | Move files to the other side | Core | ✅ |  |
| Pause and queue | Pause a copy, or queue it behind the one running | Common | ❌ | Stop alone; each copy on disk starts at once in a process of its own |
| Rename | Rename a file in place | Core | ✅ | In a dialog rather than in place |
| Copy as | Copy a file under a new name | Common | ✅ | Not yet inside an archive |
| New folder | Make a folder | Core | ✅ | One folder, not a path of them |
| New file | Make an empty file | Common | ✅ |  |
| Make links | Make a symbolic or hard link, or a shortcut, to an item | Common | ❌ |  |
| Delete | Move files to the Recycle Bin or Trash, or delete them | Core | ✅ |  |
| Recycle Bin | Browse the Recycle Bin or Trash, and put items back | Common | ❌ |  |
| Clipboard | Cut, copy and paste files | Core | 🟡 | No cut; files cut in another app are pasted as copies |
| Drag and drop | Drag files between the sides and other apps | Core | ✅ | Another app dropped into copies, never moves |
| Context menu | Show the system's menu for files | Common | ✅ | The menu of Windows on Windows only |
| Properties | Show the properties of a file | Common | 🟡 | From the menu of Windows |
| Copy names and paths | Put the names or paths of files on the clipboard | Common | ✅ |  |
| Attributes | Change the attributes, permissions or dates of files | Common | ❌ |  |
| Tags | Tag files, and list them by their tags | Advanced | ❌ |  |
| Multi-rename | Rename many files by a pattern | Common | ❌ |  |
| Checksums | Make and check files of the checksums of files | Advanced | ❌ |  |
| Split and join | Cut a file into parts, and join them again | Advanced | ❌ |  |
| Undo | Undo the last operation on files | Advanced | ❌ |  |

## Viewing

| Feature | What it does | Tier | Fastforward | Notes |
| --- | --- | --- | --- | --- |
| View a file | Show a file without its app | Common | ✅ |  |
| Quick view | Show the selected file on the other side as it is selected | Common | ❌ |  |
| Edit | Edit a file | Core | ✅ |  |
| Compare files | Diff two files | Common | ✅ |  |

## Archives

| Feature | What it does | Tier | Fastforward | Notes |
| --- | --- | --- | --- | --- |
| Browse an archive | Go into an archive as into a folder | Common | ✅ | Whatever 7-Zip opens |
| Follow changes | List an archive again once it changes | Advanced | ✅ |  |
| Archives in archives | Go into an archive inside another | Advanced | ✅ |  |
| Flat view | List every file of an archive together | Advanced | ✅ |  |
| Use its files | View, open, compare and preview the files of an archive | Common | ✅ | Markdown previewed without the images next to it |
| Edit and update | Put a file changed outside the app back into its archive | Common | ✅ | Read-only once no side shows its archive |
| Copy out | Copy items out of an archive | Common | ✅ |  |
| Unpack | Unpack whole archives into a folder | Core | 🟡 | No command of its own; mark every item inside and copy, an archive at a time |
| Move out | Move items out of an archive, deleting them from it | Advanced | ✅ |  |
| Copy and move in | Add items to an archive | Common | ✅ |  |
| Delete inside | Delete items from an archive | Common | ✅ |  |
| Rename inside | Rename an item of an archive | Advanced | ✅ |  |
| New folder inside | Make a folder in an archive | Advanced | ✅ |  |
| How changes are written | Change an archive safely | Common | ✅ |  |
| Change nested archives | Change an archive inside another, or the tar of a compressed tar | Advanced | ❌ | Refused, saying so; volumes too |
| Pack | Pack items into a new archive | Core | ✅ | zip, 7z, tar, tar.gz or tar.xz |
| Encrypted archives | Open and pack archives with a password | Common | ✅ | The password of a zip in English characters alone |
| Volumes | Cut an archive into parts of a size | Advanced | ✅ |  |
| Test | Check archives against the checksum of every file | Advanced | ✅ |  |
| Drag out | Drag items out of an archive to other apps | Common | ❌ |  |
| Archive to archive | Copy or move items from one archive into another | Advanced | ✅ | Not moved out of an archive inside another |
| Names in code pages | Read the names a zip keeps in a code page, not UTF-8 | Advanced | 🟡 | On Windows only |
| Self-extracting archives | Pack an archive that unpacks itself | Niche | ❌ |  |

## More

| Feature | What it does | Tier | Fastforward | Notes |
| --- | --- | --- | --- | --- |
| Search files | Find files by name or content in the subfolders | Core | 🟡 | By name alone, through flat view and its filter; not by content, size or date |
| Compare folders | Mark the files that differ between the two sides | Common | ❌ |  |
| Duplicate files | Show the files that have a copy of the same content | Advanced | ✅ | Not inside an archive |
| Synchronize folders | Make two folders the same | Advanced | ❌ |  |
| Remote file systems | Browse FTP, SFTP, WebDAV and cloud storage | Common | ❌ |  |
| Cloud files | Show which files are kept online only | Common | 🟡 | No thumbnail made of them; not marked |
| Command line | Run commands in the folder shown | Common | 🟡 | Opens the folder in the terminal of the app; no command line of its own |
| User commands | Run commands of one's own on the items marked, from a menu or a key | Common | ❌ |  |
| Plugins | Add file systems, viewers and packers | Advanced | ❌ |  |
| Platforms | Run on Windows, macOS and Linux | Common | ✅ | The drives, the menu of Windows and reading as administrator on Windows only |

<!-- prettier-ignore-end -->
