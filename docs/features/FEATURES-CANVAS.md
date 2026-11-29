# FEATURES-CANVAS

<!-- prettier-ignore-start -->

- Reference apps: Obsidian's Canvas, Excalidraw, tldraw, Miro, FigJam and Heptabase

## Files

| Feature | What it does | Tier | Fastforward | Notes |
| --- | --- | --- | --- | --- |
| Open a canvas | Open a file of a canvas | Core | ✅ Yes | None over 50 MB, nor inside an archive |
| JSON Canvas | Read the open format of JSON Canvas 1.0 | Core | ✅ Yes | A node or an edge it can't read left out, a notice counting them |
| Restore after a restart | Open the canvases again once the app starts | Common | ✅ Yes |  |
| Follow changes | Draw a canvas anew once its file changes | Common | ✅ Yes |  |
| Save | Write the canvas | Core | ✅ Yes | Written as Obsidian writes a canvas; a read-only file refused |
| New canvas | Make a canvas | Core | ✅ Yes | Only from the commander, by a name ending in .canvas |
| Export | Save the canvas as an image | Core | ❌ No |  |
| Collaboration | Edit a canvas with others at once | Common | ❌ No |  |

## Board

| Feature | What it does | Tier | Fastforward | Notes |
| --- | --- | --- | --- | --- |
| Nodes | Draw the nodes of a canvas | Core | ✅ Yes |  |
| Grid | Snap the nodes to a grid | Common | ✅ Yes |  |
| Pan | Move around the canvas | Core | ✅ Yes | No scrollbars, as a canvas has no ends |
| Zoom | Make the canvas larger or smaller | Core | ✅ Yes | From half the cell of the font to three times it |
| Zoom to fit | Zoom to show every node, or the nodes selected | Core | ❌ No | Home pans back to the top left of the nodes, at the zoom it has |
| Select | Select nodes and edges by a click or a box | Core | ✅ Yes |  |
| Move and resize | Drag a node, or its sides and corners | Core | ✅ Yes | Not by the arrow keys |
| Align and distribute | Line the nodes selected up, or space them evenly | Common | ❌ No |  |
| Lock | Keep nodes, or the whole canvas, from being moved or changed | Common | ❌ No |  |
| Add nodes | Place a new node under the pointer | Core | ✅ Yes | None by a double click on the empty canvas |
| Copy and paste | Copy, cut, paste and duplicate nodes and edges | Core | ❌ No | Only the text typed in a node is copied |
| Delete | Delete the nodes and edges selected | Core | ✅ Yes |  |
| Undo and redo | Take back and redo changes | Core | ✅ Yes | Up to 500 changes |
| Find | Find text in the nodes of the canvas | Common | ✅ Yes | Not in the files or page titles shown in nodes |

## Nodes and edges

| Feature | What it does | Tier | Fastforward | Notes |
| --- | --- | --- | --- | --- |
| Text | Type text in a node | Core | ✅ Yes |  |
| Markdown | Show the text of a node rendered | Common | 🟡 Partial | Colored as the viewer colors Markdown; not rendered |
| Edges | Join two nodes by an arrow from side to side | Core | ✅ Yes | Drawn through the nodes in their way, not around them |
| Arrows | Point an edge one way, the other way, both ways or neither | Core | ✅ Yes |  |
| Edge sides | Join an edge to a side of each node | Common | ✅ Yes |  |
| Edge labels | Write a label on an edge | Core | ✅ Yes | On one line |
| Colors | Color nodes and edges | Core | ✅ Yes |  |
| Order | Draw the nodes in order, those later over those before | Core | ✅ Yes |  |
| Groups | Gather nodes in a labeled frame | Core | ✅ Yes | None made around the nodes selected |
| Group labels | Name a group | Core | ✅ Yes | On one line |
| Group backgrounds | Show an image behind a group, covering it, at its ratio or repeated | Niche | ❌ No | Read and kept, not drawn |
| Files | Show a file in a node | Common | 🟡 Partial | The first 16 KB of a file; no subpath gone to, not followed as it changes |
| Images | Show an image in a node | Core | ❌ No | A file node of an image shows its path alone |
| Links | Show a web page in a node | Common | 🟡 Partial | The title of its page, over https alone; not the page itself |
| Shapes | Draw rectangles, ellipses, diamonds and lines | Common | ❌ No | JSON Canvas has none |
| Drawing | Draw by hand with a pen | Common | ❌ No | JSON Canvas has none |

<!-- prettier-ignore-end -->
