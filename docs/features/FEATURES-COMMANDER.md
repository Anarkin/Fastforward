# FEATURES-COMMANDER

<!-- prettier-ignore-start -->

- Reference apps: Total Commander, Double Commander, Far Manager, Midnight Commander, Directory Opus, XYplorer, ForkLift, Explorer and Finder

## Folders

| Feature | What it does | Tier | Fastforward | Notes |
| --- | --- | --- | --- | --- |
| Two sides | List a folder on each of two sides | Common | ✅ Yes | No bar of buttons |
| Switch sides | Move between the sides | Common | ✅ Yes |  |
| Open a folder | Go into a folder | Core | ✅ Yes |  |
| Parent folder | Go up a folder | Core | ✅ Yes |  |
| Back and forward | Retrace the folders a side went through | Core | ✅ Yes | Up to 100 folders a side |
| Drives | Choose the drive of a side | Common | ✅ Yes | On Windows only |
| Open on the other side | Open the selected folder, or the one shown, on the other side | Common | ✅ Yes |  |
| Swap the sides | Exchange the folders of the two sides | Common | ❌ No |  |
| Type a path | Go to a folder by typing or pasting its path | Core | ✅ Yes |  |
| Breadcrumbs | Go to a folder of the path by clicking it | Common | ❌ No |  |
| Folder tree | Show the folders as a tree | Common | ❌ No |  |
| Folder tabs | Keep several folders open on a side in tabs | Common | 🟡 Partial | Tabs of the app with both sides each; none per side |
| Bookmarks | Keep folders at hand to go to | Common | ✅ Yes |  |
| Recent folders | Go back to a folder visited before | Common | ❌ No | Back and forward keep the folders of each side while the app runs |
| Outside changes | Refresh a folder when something changes it | Core | ✅ Yes |  |
| Reread | Read the folder again | Core | ✅ Yes |  |
| Restore after a restart | Open each side where it was once the app starts again | Common | ✅ Yes | Not their back and forward |
| Folders of an administrator | Read folders only an administrator may open | Advanced | ✅ Yes | On Windows only |

## Listing

| Feature | What it does | Tier | Fastforward | Notes |
| --- | --- | --- | --- | --- |
| Details | List the name, extension, size and date of each file | Core | ✅ Yes |  |
| Thumbnails | Show the files as tiles of their thumbnails | Common | ✅ Yes | None of files kept online only |
| Icons | Show the icon of each file | Core | ✅ Yes |  |
| Sort | Sort by name, extension, size or date, and reverse | Core | ✅ Yes | By clicking a header; no keys |
| Hidden files | Show or hide hidden and system files | Core | ✅ Yes |  |
| File colors | Color files by their extension | Advanced | ✅ Yes |  |
| Group by color | Gather the files of each color together | Niche | ✅ Yes |  |
| Filter | Show only the files whose names match what is typed | Common | ✅ Yes |  |
| Quick search | Jump to a file by typing the start of its name | Common | 🟡 Partial | Alt and a letter starts the filter rather than jumping |
| Folder sizes | Count the size of folders | Common | ✅ Yes | No total of the items marked |
| Flat view | List the files of every subfolder together | Advanced | ✅ Yes | Follows changes on Windows and macOS |
| Large folders | List folders of many thousands of files quickly | Core | ✅ Yes |  |
| Links | Show links and where they lead | Common | 🟡 Partial | Followed when opened; not marked as links |
| Repositories | Mark the folders that are git repositories | Niche | ✅ Yes |  |

## Marking

| Feature | What it does | Tier | Fastforward | Notes |
| --- | --- | --- | --- | --- |
| Mark files | Mark files to act on them together | Core | ✅ Yes |  |
| Mark all | Mark every file | Core | ✅ Yes |  |
| Mark by pattern | Mark or unmark the files that match a pattern | Common | ✅ Yes |  |
| Invert marks | Mark the files not marked | Common | ✅ Yes |  |

## Files

| Feature | What it does | Tier | Fastforward | Notes |
| --- | --- | --- | --- | --- |
| Open a file | Open a file in its app | Core | ✅ Yes |  |
| Copy | Copy files to the other side | Core | ✅ Yes | Not yet in a folder read as administrator; no pipes, sockets or devices |
| Move | Move files to the other side | Core | ✅ Yes | Not yet in a folder read as administrator |
| Rename | Rename a file in place | Core | ✅ Yes | In a dialog rather than in place; not yet in a folder read as administrator |
| Copy as | Copy a file under a new name | Common | ✅ Yes | Not yet inside an archive or in a folder read as administrator |
| New folder | Make a folder | Core | ✅ Yes | One folder, not a path of them; not yet in a folder read as administrator |
| New file | Make an empty file | Common | ✅ Yes |  |
| Delete | Move files to the Recycle Bin or Trash, or delete them | Core | ✅ Yes | Not yet in a folder read as administrator |
| Clipboard | Cut, copy and paste files | Core | 🟡 Partial | No cut |
| Drag and drop | Drag files between the sides and other apps | Core | ✅ Yes | Another app dropped into copies, never moves |
| Context menu | Show the system's menu for files | Common | ✅ Yes | The menu of Windows on Windows only |
| Properties | Show the properties of a file | Common | 🟡 Partial | From the menu of Windows |
| Copy names and paths | Put the names or paths of files on the clipboard | Common | ✅ Yes |  |
| Attributes | Change the attributes, permissions or dates of files | Common | ❌ No |  |
| Multi-rename | Rename many files by a pattern | Advanced | ❌ No |  |
| Undo | Undo the last operation on files | Advanced | ❌ No |  |

## Viewing

| Feature | What it does | Tier | Fastforward | Notes |
| --- | --- | --- | --- | --- |
| View a file | Show a file without its app | Common | ✅ Yes |  |
| Quick view | Show the selected file on the other side as it is selected | Common | ❌ No |  |
| Edit | Edit a file | Core | ✅ Yes |  |
| Compare files | Diff two files | Common | ✅ Yes |  |

## Archives

| Feature | What it does | Tier | Fastforward | Notes |
| --- | --- | --- | --- | --- |
| Browse an archive | Go into an archive as into a folder | Common | ✅ Yes | Whatever 7-Zip opens |
| Follow changes | List an archive again once it changes | Advanced | ✅ Yes |  |
| Archives in archives | Go into an archive inside another | Advanced | ✅ Yes |  |
| Flat view | List every file of an archive together | Advanced | ✅ Yes |  |
| Use its files | View, open, compare and preview the files of an archive | Common | ✅ Yes | Markdown previewed without the images next to it |
| Edit and update | Put a file changed outside the app back into its archive | Common | ✅ Yes | Read-only once no side shows its archive |
| Copy out | Copy items out of an archive | Common | ✅ Yes |  |
| Unpack | Unpack whole archives into a folder | Common | 🟡 Partial | No command of its own; mark every item inside and copy, an archive at a time |
| Move out | Move items out of an archive, deleting them from it | Advanced | ✅ Yes |  |
| Copy and move in | Add items to an archive | Common | ✅ Yes |  |
| Delete inside | Delete items from an archive | Common | ✅ Yes |  |
| Rename inside | Rename an item of an archive | Advanced | ✅ Yes |  |
| New folder inside | Make a folder in an archive | Advanced | ✅ Yes |  |
| How changes are written | Change an archive safely | Common | ✅ Yes |  |
| Change nested archives | Change an archive inside another, or the tar of a compressed tar | Advanced | ❌ No | Refused, saying so; volumes too |
| Pack | Pack items into a new archive | Common | ✅ Yes | zip, 7z, tar, tar.gz or tar.xz |
| Encrypted archives | Open and pack archives with a password | Common | ✅ Yes | The password of a zip in English characters alone |
| Volumes | Cut an archive into parts of a size | Advanced | ✅ Yes |  |
| Test | Check archives against the checksum of every file | Advanced | ✅ Yes |  |
| Drag out | Drag items out of an archive to other apps | Common | ❌ No |  |
| Archive to archive | Copy or move items from one archive into another | Advanced | ✅ Yes | Not moved out of an archive inside another |
| Names in code pages | Read the names a zip keeps in a code page, not UTF-8 | Advanced | 🟡 Partial | On Windows only |
| Self-extracting archives | Pack an archive that unpacks itself | Niche | ❌ No |  |

## More

| Feature | What it does | Tier | Fastforward | Notes |
| --- | --- | --- | --- | --- |
| Search files | Find files by name or content in the subfolders | Core | ❌ No |  |
| Compare folders | Mark the files that differ between the two sides | Common | ❌ No |  |
| Duplicate files | Show the files that have a copy of the same content | Advanced | ✅ Yes | Not inside an archive |
| Synchronize folders | Make two folders the same | Advanced | ❌ No |  |
| Remote file systems | Browse FTP, SFTP, WebDAV and cloud storage | Common | ❌ No |  |
| Cloud files | Show which files are kept online only | Common | 🟡 Partial | No thumbnail made of them; not marked |
| Command line | Run commands in the folder shown | Common | 🟡 Partial | Opens the folder in the terminal of the app; no command line of its own |
| Plugins | Add file systems, viewers and packers | Advanced | ❌ No |  |
| Platforms | Run on Windows, macOS and Linux | Common | ✅ Yes | The drives, the menu of Windows and reading as administrator on Windows only |

<!-- prettier-ignore-end -->
