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

## Board

| Feature | What it does | Tier | Fastforward | Notes |
| --- | --- | --- | --- | --- |
| Nodes | Draw the nodes of a canvas | Core | ✅ Yes |  |
| Grid | Snap the nodes to a grid | Common | ✅ Yes |  |
| Pan | Move around the canvas | Core | ✅ Yes | No scrollbars, as a canvas has no ends |
| Zoom | Make the canvas larger or smaller | Core | ✅ Yes | From half the cell of the font to three times it |
| Select | Select nodes and edges by a click or a box | Core | ✅ Yes |  |
| Move and resize | Drag a node, or its sides and corners | Core | ✅ Yes |  |
| Add nodes | Place a new node under the pointer | Core | ✅ Yes |  |
| Delete | Delete the nodes and edges selected | Core | ✅ Yes |  |
| Undo and redo | Take back and redo changes | Core | ✅ Yes | Up to 500 changes |

## Nodes and edges

| Feature | What it does | Tier | Fastforward | Notes |
| --- | --- | --- | --- | --- |
| Text | Type text in a node | Core | ✅ Yes |  |
| Markdown | Show the text of a node rendered | Common | 🟡 Partial | Colored as the viewer colors Markdown; not rendered |
| Edges | Join two nodes by an arrow from side to side | Core | ✅ Yes | Drawn through the nodes in their way, not around them |
| Arrows | Point an edge one way, the other way, both ways or neither | Core | ✅ Yes |  |
| Edge sides | Join an edge to a side of each node | Common | ✅ Yes |  |
| Edge labels | Write a label on an edge | Common | ✅ Yes | On one line |
| Colors | Color nodes and edges | Common | ✅ Yes |  |
| Order | Draw the nodes in order, those later over those before | Core | ✅ Yes |  |
| Groups | Gather nodes in a labeled frame | Common | ✅ Yes |  |
| Group labels | Name a group | Common | ✅ Yes | On one line |
| Group backgrounds | Show an image behind a group, covering it, at its ratio or repeated | Advanced | ❌ No | Read and kept, not drawn |
| Files | Show a file in a node | Common | 🟡 Partial | The first 16 KB of a file; no image drawn, no subpath gone to, not followed as it changes |
| Links | Show a web page in a node | Common | 🟡 Partial | The title of its page, over https alone; not the page itself |

<!-- prettier-ignore-end -->
