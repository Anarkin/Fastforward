import {
  filesBetween,
  hashed,
  hashesBetween,
  labeled,
  named,
  namesBetween,
  sentence,
  type Line,
  type Sentence,
  type Value,
  namedFile,
  namedFolder,
  namedItem,
} from './sentences';
import { brand } from './brand';

type OperationName = 'merge' | 'rebase' | 'cherry-pick' | 'revert';

type StepOperationName = Exclude<OperationName, 'merge'>;

function byOperation<T>(
  kind: OperationName,
  choices: Readonly<Record<OperationName, T>>,
): T {
  return choices[kind];
}

function byStepOperation<T>(
  kind: StepOperationName,
  choices: Readonly<Record<StepOperationName, T>>,
): T {
  return choices[kind];
}

interface ElapsedSentences {
  readonly now: string;
  readonly minutes: (count: number) => string;
  readonly hours: (count: number) => string;
  readonly days: (count: number) => string;
}

function byElapsed(elapsed: number, sentences: ElapsedSentences): string {
  const minutes = Math.floor(elapsed / 60_000);
  if (minutes < 1) {
    return sentences.now;
  }
  if (minutes < 60) {
    return sentences.minutes(minutes);
  }
  const hours = Math.floor(minutes / 60);
  return hours < 24
    ? sentences.hours(hours)
    : sentences.days(Math.floor(hours / 24));
}

const fewest = 5;

const firstFew = (paths: readonly string[]): Sentence =>
  paths.length > fewest
    ? sentence`${filesBetween(paths.slice(0, fewest), ', ')}, …`
    : filesBetween(paths, ', ');

const fetchedAgo = (elapsed: number) =>
  byElapsed(elapsed, {
    now: 'Fetched just now',
    minutes: (count) =>
      count === 1 ? 'Fetched 1 minute ago' : `Fetched ${count} minutes ago`,
    hours: (count) =>
      count === 1 ? 'Fetched 1 hour ago' : `Fetched ${count} hours ago`,
    days: (count) =>
      count === 1 ? 'Fetched 1 day ago' : `Fetched ${count} days ago`,
  });

const couldNotFetchAgo = (elapsed: number) =>
  byElapsed(elapsed, {
    now: "Couldn't fetch just now",
    minutes: (count) =>
      count === 1
        ? "Couldn't fetch 1 minute ago"
        : `Couldn't fetch ${count} minutes ago`,
    hours: (count) =>
      count === 1
        ? "Couldn't fetch 1 hour ago"
        : `Couldn't fetch ${count} hours ago`,
    days: (count) =>
      count === 1
        ? "Couldn't fetch 1 day ago"
        : `Couldn't fetch ${count} days ago`,
  });

const lastFetchedAgo = (elapsed: number) =>
  byElapsed(elapsed, {
    now: 'Last fetched just now',
    minutes: (count) =>
      count === 1
        ? 'Last fetched 1 minute ago'
        : `Last fetched ${count} minutes ago`,
    hours: (count) =>
      count === 1
        ? 'Last fetched 1 hour ago'
        : `Last fetched ${count} hours ago`,
    days: (count) =>
      count === 1 ? 'Last fetched 1 day ago' : `Last fetched ${count} days ago`,
  });

function fileSize(bytes: number): string {
  if (bytes < 1024) {
    return `${bytes} B`;
  }
  const kilobytes = bytes / 1024;
  if (kilobytes < 1024) {
    return `${kilobytes.toFixed(1)} KB`;
  }
  const megabytes = kilobytes / 1024;
  return megabytes < 1024
    ? `${megabytes.toFixed(1)} MB`
    : `${(megabytes / 1024).toFixed(1)} GB`;
}

function gigabytes(bytes: number): string {
  const shown = bytes / 1024 ** 3;
  return shown < 10
    ? (Math.round(shown * 10) / 10).toLocaleString('en-US')
    : Math.round(shown).toLocaleString('en-US');
}

function binItemCount(items: number): string {
  return items === 1 ? '1 item' : `${items.toLocaleString('en-US')} items`;
}

function binAmount(items: number, bytes: number | undefined): string {
  return bytes === undefined
    ? binItemCount(items)
    : `${binItemCount(items)}, ${fileSize(bytes)}`;
}

function binAmountParens(items: number, bytes: number | undefined): string {
  return bytes === undefined
    ? binItemCount(items)
    : `${binItemCount(items)} (${fileSize(bytes)})`;
}

export const strings = {
  app: {
    name: (version: string, development: boolean) =>
      `${brand.name} ${version}${development ? ' Dev' : ''}`,
    windowTitle: (root: string, app: string) => `${root} - ${app}`,
    couldNotStart: (error: string) =>
      `${brand.name} couldn't start.\n\n${error}`,
    needsGit: (reason: Sentence) => sentence`The git tool needs git. ${reason}`,
    installGit: (needed: string) =>
      `Install git ${needed} or later, make sure it is on the PATH, then try again.`,
    gitTooOld: (version: string, path: string, needed: string) =>
      sentence`Git ${version} at ${namedFile(path)} is too old. Install git ${needed} or later, then try again.`,
    openRepositories: 'Open Repositories',
    initRepository: 'Init a Repository',
    init: 'Init',
    cloneInto: 'Clone Into',
    worktreeFolder: 'Worktree Folder',
    choose: 'Choose',
    openInTerminal: 'Open in Terminal',
    open: 'Open',
    crashed: (error: string) => `Something went wrong: ${error}`,
    reload: 'Reload',
    explorerMenuEntry: `Open in ${brand.name}`,
  },
  common: {
    zoom: 'Zoom',
    zoomOut: 'Zoom Out',
    zoomIn: 'Zoom In',
    resetZoom: 'Reset Zoom',
    zoomed: (percent: number) => `${percent}%`,
    sizeHint: 'Size in bytes',
    sizesHint: 'Size in bytes, before and after',
    dimensionsHint: 'Dimensions in pixels',
    dimensions: (width: number, height: number) => `${width} × ${height}`,
    whitespaceFace: 'WS',
    wrapFace: 'Wrap',
    goToFace: 'Go to',
    fileSize: (bytes: number) => bytes.toLocaleString('en-US'),
    noGpu: `${brand.name} draws with the GPU, and this computer lets it use none.`,
    gpuLost: `${brand.name} lost the GPU it draws with. Restart it to draw again.`,
    close: 'Close',
    showWhitespace: 'Show Whitespace',
    wrap: 'Wrap Long Lines',
    language: 'Language',
    findLanguage: 'Find a language',
    findEncoding: 'Find an encoding',
    auto: 'Auto',
    autoChoice: (chosen: string) => `Auto: ${chosen}`,
    plainText: 'Plain Text',
    reading: 'Reading…',
    gone: (name: string) => `${name} doesn't exist anymore`,
    fromTo: (from: string, to: string) => `${from} → ${to}`,
    fromToSaid: (from: Sentence, to: Sentence) => sentence`${from} → ${to}`,
    folderGone: (folder: string) =>
      sentence`${namedFolder(folder)} doesn't exist anymore`,
    renamed: (from: Sentence | Value, to: Sentence | Value) =>
      sentence`${from} → ${to}`,
    renamedWithin: (
      start: Sentence | Value,
      from: Sentence | Value,
      to: Sentence | Value,
      end: Sentence | Value,
    ) => sentence`${start}{${from} → ${to}}${end}`,
  },
  characters: {
    line: (code: string, name: string) => `${code} ${name}`,
    byte: (value: string, name: string | undefined) =>
      name === undefined ? `Byte ${value}` : `Byte ${value} ${name}`,
    noncharacter: 'Noncharacter',
    unassigned: 'Unassigned',
  },
  menus: {
    view: 'View',
  },
  symbols: {
    zoomOut: '‹',
    zoomIn: '›',
    checked: '✓',
    open: '▾',
    closed: '▸',
    hunk: '⋯',
    breaks: '⏎',
    tab: '→',
    carriageReturn: '␍',
    lineFeed: '␊',
    invisible: '¤',
    nul: '␀',
    foldersLeftOut: '…',
    ascending: '▴',
    descending: '▾',
    moveUp: '↑',
    moveDown: '↓',
    arrowRight: '→',
    dash: '−',
    cross: '×',
    unsaved: '*',
  },
  about: {
    title: 'About',
    version: (version: string, development: boolean) =>
      `Version ${version}${development ? ' Dev' : ''}`,
    git: (version: string | undefined) =>
      version === undefined ? 'No git' : `git ${version}`,
    windows: (version: string, build: string, arch: string) =>
      `Windows ${version}, build ${build}, ${arch}`,
    macos: (version: string, arch: string) => `macOS ${version}, ${arch}`,
    linux: (distribution: string | undefined, kernel: string, arch: string) =>
      distribution === undefined
        ? `Linux ${kernel}, ${arch}`
        : `${distribution}, Linux ${kernel}, ${arch}`,
    otherSystem: (platform: string, release: string, arch: string) =>
      `${platform} ${release}, ${arch}`,
    address: brand.repository,
    authorAddress: brand.authorSite,
    copy: 'Copy to the Clipboard',
    copied: 'Copied',
  },
  tools: {
    terminal: 'Terminal',
    commander: 'Commander',
    git: 'Git',
    viewer: 'Viewer',
    editor: 'Editor',
    diff: 'Diff',
    canvas: 'Canvas',
    http: 'HTTP',
    paint: 'Paint',
    settings: 'Settings',
  },
  openWith: {
    title: 'Path Menu',
  },
  confirm: {
    closeTitle: 'Close Tab',
    closeTabLines: (tab: string, folder?: string): Line[] => [
      folder === undefined ? named(tab) : namedFolder(folder),
    ],
    close: 'Close',
    closeWindowTitle: 'Close Window',
    quitTitle: 'Quit',
    quit: 'Quit',
    initTitle: 'Init',
    initInside: 'This folder is inside another repository.',
    initInsideLines: (folder: string, repository: string) => [
      labeled('', namedFolder(folder)),
      labeled('Repository', namedFolder(repository)),
    ],
    init: 'Init',
    saveTitle: 'Unsaved Changes',
    filesLines: (names: readonly string[]): Line[] =>
      names.map((name) => namedItem(name)),
    save: 'Save',
    saveAll: 'Save All',
    dontSave: "Don't Save",
    cancel: 'Cancel',
    ok: 'OK',
  },
  tabs: {
    elevated: {
      administrator: `${brand.name} runs as administrator, so the shells, git and the programs it opens run as administrator too.`,
      root: `${brand.name} runs as root, so the shells, git and the programs it opens run as root too.`,
    },
    tabs: 'Tabs',
    pin: 'Pin',
    unpin: 'Unpin',
    newTab: 'New Tab',
    newWindow: 'New Window',
    minimize: 'Minimize',
    maximize: 'Maximize',
    restore: 'Restore',
    moveToNewWindow: 'Move to New Window',
    moveToWindow: 'Move to Window',
    noTabWindow: 'Window with no tab',
    worktrees: 'Worktrees',
    browse: 'Browse...',
    open: 'Open...',
    clone: 'Clone...',
    init: 'Init...',
    removeRecent: (name: string) => `Remove ${name} from this list`,
    label: (name: string, folder?: string) =>
      folder === undefined ? name : `${name} (${folder})`,
    labelVersion: (name: string, version: string) =>
      sentence`${name} (${named(version)})`,
    sides: (left: string, right: string) => `${left} · ${right}`,
    settings: 'Settings',
    about: 'About',
    checkForUpdates: 'Check for Updates',
    checkingForUpdates: 'Check for Updates (checking...)',
    upToDate: 'Check for Updates (up to date)',
    downloading: (version: string, percent: number) =>
      `Check for Updates (downloading ${version}, ${percent}%)`,
    checkFailed: 'Check for Updates (failed)',
    restartToUpdate: (version: string) => `Restart to Update to ${version}`,
    download: (version: string) => `Download ${version}`,
    installCommand: `Install the ${brand.command} Command`,
    quit: 'Quit',
  },
  actions: {
    newTab: 'Open a new tab',
    newWindow: 'Open a new window',
    openIn: 'Path Menu',
    tab: 'Next or previous tab',
    worktree: 'Next or previous worktree',
    closeTab: 'Close a tab',
    moveTab: 'Move a tab among the tabs',
    head: 'Select the checked-out commit',
    upstream: 'Select the upstream of the checked-out branch',
    places: 'Go to a bookmark, a branch, a tag or a commit',
    commits: 'Show or hide the commit list',
    move: 'Move in a list',
    page: 'Move a page, or to either end',
    parent: 'Select the first parent',
    merge: 'Expand or collapse the selected merge',
    compare: 'Compare with the selected commit',
    message: "Hold to peek at a commit's message",
    pin: 'Pin it, to scroll or copy it',
    peekStep: 'Peek through the commits',
    navigate: 'Go back or forward through the selected commits',
    column: 'Next or previous column',
    folder: 'Open or close a folder',
    folderLevel: 'Collapse folders to a depth, or 0 to expand all',
    selectGitFiles: 'Select multiple files or a range of files',
    selectAllFiles: 'Select every file in the section',
    change: 'Next or previous change',
    sideways: 'Scroll sideways, then change column at the edge',
    wheelSideways: 'Scroll sideways with the wheel',
    panCanvas: 'Move around the canvas',
    panCanvasAcross: 'Move across the canvas with the wheel',
    panCanvasHeld: 'Hold to move around the canvas by dragging it',
    placeTextNode: 'Place a text node, which follows the pointer until a click',
    placeGroupNode: 'Place a group, which follows the pointer until a click',
    pasteOnCanvas:
      'Place a link node of the URL on the clipboard, or file nodes of the paths on it, a line each, at the pointer, as files dropped on the canvas are placed',
    selectNodes:
      'Select a node or an edge, or add it to the selection or take it out',
    pointEdges:
      'Point the edges selected the other way, both ways, neither way or back',
    connectNodes:
      'Join two nodes by an edge, dragged from the mark beside a side of one to the other',
    selectArea: 'Select the nodes a box drawn over the empty canvas touches',
    moveNodes: 'Move the nodes selected, a cell at a time',
    resizeNode: 'Size a node selected by a side or a corner, a cell at a time',
    deleteNodes: 'Delete the nodes selected and their edges',
    selectAllNodes: 'Select every node',
    leaveNodes: 'Stop placing a node, or clear the selection',
    saveCanvas: 'Save the canvas',
    typeInNode:
      'Type in the node selected, its text, the label of a group, the path of a file or the URL of a link, or in the one double-clicked where it was clicked',
    stopTyping: 'Stop typing, the node staying selected',
    newLineInNode: 'Start a new line',
    cursorTextEnd:
      'Move the cursor to the start or the end of the text, or select up to it',
    placeCaret: 'Place the cursor, or select from it',
    wrap: 'Turn line wrapping on or off',
    showWhitespace: 'Show or hide whitespace',
    showGrid: 'Show or hide the grid',
    find: "Search the column you're in",
    toFiles: 'Go from the file filter to the files',
    match: 'Next or previous match',
    stopFinding: 'Close the search',
    mainMenu: 'Open the main menu',
    shortcuts: 'Show or hide these shortcuts',
    dismissNotice: 'Close the newest notice',
    about: 'Show About',
    quit: 'Quit the app',
    devTools: 'Developer tools',
    close: 'Close a menu or popup',
    dialogFocus: 'Move between the controls of a popup',
    menuItem: 'Move in a menu',
    menuFilter:
      'Move from the filter of a menu into its items, or choose the first',
    removeItem: 'Remove a recent item from a menu',
    shortcutsTool: 'Show the shortcuts of the next or previous tool',
    shortcutsGroup: 'Go to the next or previous group of shortcuts',
    shortcutsPage: 'Scroll the shortcuts by a page',
    submenu: 'Open a submenu, or go back from it',
    result: 'Move in the search results',
    go: 'Go to the search result',
    submit: 'Submit the form',
    drag: 'Drag a scrollbar',
    copySelection: 'Copy the selection',
    paste: 'Paste',
    leftToApp: 'Go to the app rather than the shell',
    side: 'Go to the other side',
    openFolder: 'Open the selected folder, or the selected file in its app',
    selectItem: 'Select the item clicked',
    parentFolder: 'Go up to the parent folder',
    showHidden: 'Show or hide the hidden files',
    layout: 'Show the side as details or as thumbnails',
    groupByColor: 'Group the files of the side by their colors, or stop',
    duplicates:
      'Show only the files of the side that have a copy of the same content, grouped, or every file again',
    moveAcross: 'Move to the thumbnail on the left or right',
    drive: 'Choose the drive of the left or right side',
    sort: 'Sort by a column, or reverse the order',
    folderHistory: 'Back or forward through the folders of the side',
    bookmarks:
      'Open the bookmarks of the side, to go to one or to bookmark the folder of the side',
    goToPath:
      'Go to a folder by typing or pasting its path, or to the folder of a file with the file selected',
    reread: 'Read the folder of the side again',
    readFileAgain: 'Read the file again',
    selectWholeFile: 'Select the whole file',
    selectWholeSide: 'Select the whole side',
    compareAgain: 'Compare the files again',
    readRepositoryAgain: 'Read the repository again',
    viewFile: 'View the selected file in a tab of its own',
    editFile: 'Edit the selected file in a tab of its own',
    saveFile: 'Save the file',
    undo: 'Undo the last change',
    redo: 'Redo the change undone last',
    newLine: 'Start a new line, indented as the one before',
    deleteCharacter: 'Delete the character before or after the cursor',
    deleteWord: 'Delete the word before or after the cursor',
    indent: 'Indent the lines selected, or less',
    toggleComment: 'Comment the lines selected out, or back in',
    moveLines: 'Move the lines selected up or down',
    goToLine: 'Go to a line by its number',
    addCursor: 'Add a cursor where clicked',
    columnSelection: 'Select a column, a cursor on each line',
    nextOccurrence:
      'Select the word at the cursor, then the next occurrence of the selection too, each with a cursor of its own',
    cursorRows: 'Add a cursor on the line above or below',
    singleCursor: 'Leave one cursor, or drop the selection',
    tabLeaves: 'Let the next Tab move the focus on',
    closeEditor: 'Close the file being edited, once nothing is selected',
    viewEdited: 'View the file being edited in this tab',
    compareEditedVersions: 'Compare the file as saved with its versions in git',
    openHttpRequest: 'Open the HTTP request at the cursor in a new HTTP tab',
    sendHttpRequest: 'Send the HTTP request',
    cancelHttpRequest: 'Cancel the HTTP request in flight',
    focusHttpUrl: 'Focus the request URL',
    replaceInFile: 'Replace in the file',
    dialogButton: 'Move between the buttons of a dialog',
    newFolder: 'Make a folder in the folder of the side',
    newFile: 'Edit a new file in the folder of the side, made once saved',
    renameItem: 'Rename the selected file or folder',
    copyAs:
      'Copy the selected file or folder under a new name into the folder of the other side',
    packItems:
      'Pack the marked items, or the selected one, into an archive in the folder of the other side',
    testArchives:
      'Test the marked archives, or the selected one, against the checksum of every file in them',
    openWithSevenZip:
      'Open the selected file with 7-Zip, going into it as a folder',
    copyToClipboard:
      'Put the marked items, or the selected one, on the clipboard, to paste them here or into another app',
    pasteFiles: 'Copy the files on the clipboard into the folder of the side',
    markPattern:
      'Mark the files and folders whose names match a pattern, or unmark them with minus',
    markExtension:
      'Mark the files with the extension of the selected one, or unmark them with minus',
    invertMarks:
      'Mark the files and folders not marked, and unmark those marked',
    copyPaths:
      'Copy the paths of the marked items, or of the selected one, as text, or the path of the folder of the side on ..',
    copyNames:
      'Copy the names of the marked items, or of the selected one, as text, or the name of the folder of the side on ..',
    transferItems:
      'Copy the marked items, or the selected one, into the folder of the other side, or move them there with F6',
    deleteItems: (bin: string) =>
      `Move the marked items, or the selected one, to ${bin}, or with Shift delete them permanently`,
    emptyBin: (bin: string) => `Empty ${bin} after confirming`,
    contextMenu:
      'Show the menu of the marked items, the one clicked or selected, or the folder of the side',
    compareFiles:
      'Compare the marked files, or the selected file of each side, in a diff tab',
    editViewed: 'Edit the file being viewed in this tab',
    chooseVersion: 'Choose the version of the file to show, as git keeps them',
    compareVersions: 'Compare the version shown with the one before it',
    closeViewer: 'Close the file being viewed',
    closePaint:
      'Close the image, once nothing is selected and Select is active',
    leavePaint: 'Stop typing, clear the selection, or return to Select',
    stopTypingPaint: 'Finish typing in a text box',
    savePaint: 'Save the image',
    saveToSaveFolder: 'Save in the save folder',
    copyImage:
      'Copy the selected object in Paint, or copy the whole image to the clipboard',
    pastePaint: 'Paste the copied object or an image from the clipboard',
    deletePaint: 'Delete the selected object',
    nudgePaint: 'Move the selected object a pixel, or ten pixels with Shift',
    paintSelect: 'Choose the Select tool',
    paintText: 'Choose the Text tool',
    paintPencil: 'Choose the Pencil tool',
    paintRectangle: 'Choose the Rectangle tool',
    paintFill: 'Choose the Fill tool',
    startOrStopCapture:
      'Select an area of the screen to capture, or stop recording a video',
    selectCaptureArea: 'Select a rectangle of the screen',
    selectWholeScreen: 'Select the whole screen',
    copyCaptureImage: 'Copy the selected area to the clipboard',
    openCaptureInPaint: 'Open the selected area in Paint',
    recordCaptureVideo: 'Record a video of the selected area',
    cancelCapture: 'Stop selecting an area',
    openSizer: 'Open or close window sizer',
    pickSizerPreset: 'Resize window to numbered preset',
    closeSizer: 'Close window sizer',
    closeCanvas: 'Close the canvas, once nothing is selected or typed in',
    followLink: 'Follow a link of a Markdown preview',
    closeCompare: 'Close the files being compared',
    viewAs: 'View the file as hex, text or a preview',
    scrollFile: 'Scroll by a row, a page, or to the start or end',
    rowStart: 'Move to the start of the row, or select up to it',
    rowEnd: 'Move to the end of the row, or select up to it',
    cursorCharacter:
      'Move the cursor a character left or right, or select up to it',
    cursorWord: 'Move the cursor a word left or right, or select up to it',
    cursorRow: 'Move the cursor up or down a row, or select up to it',
    cursorPage: 'Move the cursor up or down a page, or select up to it',
    cursorFileEnd:
      'Move the cursor to the start or the end of the file, or select up to it',
    scrollSideways: 'Scroll sideways',
    chooseEncoding: 'Choose the encoding of the text',
    selectAllText: 'Select the whole text',
    selectText: 'Select text, or reach from where the selection began',
    chooseLanguage: 'Choose the language the text is colored in',
    findInFile: 'Search the file',
    findInViewer: 'Search the file, or with F3 go to the next match',
    findOnCanvas: 'Search the canvas',
    findInTerminal: 'Search the output of the terminal',
    viewDiffFile: 'View the file shown in a tab of its own',
    zoom: 'Zoom in or out',
    wheelZoom: 'Zoom in or out with the wheel',
    terminalWheelZoom:
      'Zoom in or out with the wheel, with Shift too while a program takes the wheel',
    resetZoom: 'Reset the zoom',
    canvasHome: 'Go back to where the canvas opens, the top left of its nodes',
    realSize: 'Show an image at its real size, or fit it to the viewer',
    panImage: 'Move around an image larger than the viewer',
    filterFolder: 'Filter the folder by name',
    filterLetter: 'Filter the folder by the letters typed with Alt',
    stopFiltering: 'Clear the filter',
    leaveFilter: 'Open the selected folder, or go to the files',
    filterMove: 'Move in the files filtered',
    markMoving: 'Mark the files passed while moving, or unmark them',
    toggleMark:
      'Mark or unmark the selected file and move down, counting with Space the size of a folder it marks',
    markAll: 'Mark every file, or unmark them all once all are marked',
    markClick: 'Mark or unmark a file, or mark the files up to it',
    openOnSide:
      'Open the selected folder, or the one you are in, on the left or right side',
    flatView:
      'List the files of every folder in the folder of the side, or the folder alone again',
    searchFiles:
      'Search for files and folders by name or file contents and show the matches in the side',
    stopReading:
      'Stop reading the folders of the side listed flat, searching them, or counting the sizes of its folders',
    countSizes: 'Count the sizes of the folders of the side',
    changeFiles:
      'Open Change files to batch-rename, edit dates and attributes, or resize marked images',
    changeFilesTab: 'Switch between tabs in Change files',
    findSetting: 'Search the settings',
    clearSettingSearch: 'Clear the search',
    commitSetting: 'Save the value typed',
    revertSetting: 'Go back to the value saved',
  },
  shortcuts: {
    title: 'Shortcuts',
    joiner: '+',
    filter: 'Filter by words or keys',
    none: 'This tool has no shortcuts.',
    noMatches: 'No shortcut here has all of these words.',
    tools: 'Tools',
    viewer: 'Viewer',
    diff: 'Diff',
    editor: 'Editor',
    canvas: 'Canvas',
    http: 'HTTP',
    paint: 'Paint',
    settings: 'Settings',
    awake: 'Awake',
    capture: 'Capture',
    sizer: 'Sizer',
    everywhere: 'General',
    groups: {
      Tabs: 'Tabs',
      App: 'App',
      Lists: 'Lists and popups',
      Moving: 'Moving around',
      Zooming: 'Zoom',
      Listing: 'Listing',
      Filtering: 'Filtering',
      Marking: 'Marking',
      Operations: 'File operations',
      Viewing: 'Viewing and comparing',
      Archives: 'Archives',
      Scrolling: 'Scrolling',
      Showing: 'Showing the file',
      Text: 'Text',
      Searching: 'Searching',
      Commits: 'Commits',
      Messages: 'Commit messages',
      Files: 'Files',
      Diff: 'Diff',
      Clipboard: 'Clipboard',
      Kept: 'Kept from the shell',
      Editing: 'Editing',
      Cursors: 'Cursors and selections',
      Typing: 'Typing in a node',
      Creating: 'Creating',
      Requests: 'Requests',
      Capturing: 'Capturing',
      Sizing: 'Sizing',
    },
  },
  keys: {
    Command: '⌘',
    Option: '⌥',
    Win: 'Win',
    Ctrl: 'Ctrl',
    Alt: 'Alt',
    Shift: 'Shift',
    Tab: 'Tab',
    Enter: 'Enter',
    Escape: 'Esc',
    Space: 'Space',
    Plus: '+',
    Minus: '-',
    Asterisk: '*',
    Home: 'Home',
    End: 'End',
    Delete: 'Delete',
    ArrowUp: '↑',
    ArrowDown: '↓',
    ArrowLeft: '←',
    ArrowRight: '→',
    PageUp: 'PgUp',
    PageDown: 'PgDn',
    Click: 'Click',
    MiddleClick: 'Middle-click',
    MiddleDrag: 'Middle-drag',
    RightClick: 'Right-click',
    ContextMenu: 'Menu key',
    Drag: 'Drag',
    BackButton: 'Back',
    ForwardButton: 'Forward',
    Wheel: 'Wheel',
    Hover: 'Hover',
    Letter: 'A–Z',
    Digit: '0–9',
  },
  navigation: {
    fetchFace: 'Fetch',
    autoFetchFace: 'Auto',
    fetch: 'Fetch every remote, dropping branches deleted there',
    fetchedTitle: (elapsed: number) =>
      `Fetch every remote, dropping branches deleted there\n${fetchedAgo(elapsed)}`,
    couldNotFetchTitle: (elapsed: number, sinceFetched: number | undefined) =>
      sinceFetched === undefined
        ? `Fetch every remote, dropping branches deleted there\n${couldNotFetchAgo(elapsed)}`
        : `Fetch every remote, dropping branches deleted there\n${couldNotFetchAgo(elapsed)}\n${lastFetchedAgo(sinceFetched)}`,
    fetchEvery: (minutes: number) =>
      minutes === 0
        ? 'Fetch Every Few Minutes'
        : minutes === 1
          ? 'Fetch Every Minute'
          : `Fetch Every ${minutes} Minutes`,
  },
  search: {
    placeholder: 'Search…',
    moreMatches: (count: number) =>
      `${count.toLocaleString('en-US')} more match; type more to narrow them down`,
    localBranches: 'Local branches',
    remoteBranches: 'Remote branches',
    tags: 'Tags',
    stashes: 'Stashes',
    noCommitStartsWith: (hash: string) =>
      sentence`No commit starts with ${hashed(hash)}`,
    commitsStartWith: (count: number, hash: string) =>
      sentence`${String(count)} commits start with ${hashed(hash)}`,
  },
  commits: {
    soloFace: 'Solo',
    collapseMergesFace: 'Collapse',
    counted: (count: number) =>
      count === 1 ? '1 commit' : `${count.toLocaleString()} commits`,
    uncommitted: 'Uncommitted changes',
    uncommittedSide: 'uncommitted',
    uncommittedChanges: (count: number) =>
      count === 0
        ? 'No uncommitted changes'
        : count === 1
          ? '1 uncommitted change'
          : `${count} uncommitted changes`,
    list: 'Commits',
    collapseMerges: 'Collapse merge commits',
    moreLines: (count: number) =>
      count === 1 ? '1 more line' : `${count} more lines`,
    solo: 'Solo: show only the history of the checked-out commit',
    collapseMerge: 'Collapse merge',
    expandMerge: 'Expand merge',
    merged: (count: number) =>
      count === 1
        ? '1 commit merged, click to expand'
        : `${count} commits merged, click to expand`,
    head: (hash: string) => `HEAD ${hash}`,
    headSaid: (hash: string) => sentence`HEAD ${hashed(hash)}`,
    detachedAt: (hash: string) => sentence`HEAD is detached at ${hashed(hash)}`,
    commit: (hash: string) => sentence`Commit ${hashed(hash)}`,
    checkedOut: (name: string) => sentence`${named(name)}, checked out`,
    gone: (name: string) => sentence`${named(name)} doesn't exist anymore`,
    checkout: 'Checkout',
    stash: 'stash',
    addBookmark: 'Add bookmark',
    removeBookmark: 'Remove bookmark',
    notInHistory: (hash: string) =>
      sentence`${hashed(hash)} is not in the history`,
  },
  files: {
    showAllFace: 'All',
    changedHint: 'Files changed',
    keptHint: 'Files the filter keeps, of those changed',
    commitHint: 'Commit shown',
    comparedHint: 'Commits compared',
    collapseAllFace: '[-]',
    expandAllFace: '[+]',
    title: 'Files',
    changedCount: (count: number) => count.toLocaleString(),
    keptCount: (kept: number, count: number) =>
      `${kept.toLocaleString()} / ${count.toLocaleString()}`,
    noChanges: 'No changes',
    noDifferences: 'No differences, both have the same files',
    showAll: 'Show All Files',
    collapseAll: 'Collapse All',
    expandAll: 'Expand All',
    allChanges: 'All Changes',
    staged: 'Staged',
    unstaged: 'Unstaged',
    stage: 'Stage',
    unstage: 'Unstage',
    stageFiles: (count: number) => `Stage ${count.toLocaleString()} Files`,
    unstageFiles: (count: number) => `Unstage ${count.toLocaleString()} Files`,
    stageAll: 'Stage All',
    unstageAll: 'Unstage All',
    markResolved: 'Mark Resolved',
    useOurs: 'Use Ours (current)',
    useTheirs: 'Use Theirs (incoming)',
    useOursRebase: 'Use Ours (target)',
    useTheirsRebase: 'Use Theirs (replayed)',
    discard: 'Discard...',
    discardFiles: (count: number) =>
      `Discard ${count.toLocaleString()} Files...`,
    discardAll: 'Discard All...',
    dragFiles: (count: number) => `${count.toLocaleString()} files`,
    dropToStage: 'Drop here to stage',
    dropToUnstage: 'Drop here to unstage',
    pathMenu: 'Path Menu',
    noMatches: 'No files match',
    statuses: {
      A: 'Added',
      M: 'Modified',
      D: 'Deleted',
      R: 'Renamed',
      C: 'Copied',
      T: 'Type changed',
      U: 'Untracked',
      '?': 'Changed',
    },
    linkStatuses: {
      A: 'Added symbolic link',
      M: 'Modified symbolic link',
      D: 'Deleted symbolic link',
      R: 'Renamed symbolic link',
      C: 'Copied symbolic link',
      T: 'Changed to a symbolic link',
      U: 'Untracked symbolic link',
      '?': 'Changed symbolic link',
    },
    conflict: 'In conflict',
    linkConflict: 'Symbolic link in conflict',
  },
  diff: {
    entireFace: 'Entire',
    whitespaceChangesFace: '±WS',
    sideBySideFace: 'Split',
    linesHint: 'Lines added and removed',
    linesCounted: (added: number, removed: number) =>
      `+${added.toLocaleString()} −${removed.toLocaleString()}`,
    linesCountedLeavingOut: (added: number, removed: number, left: number) =>
      `+${added.toLocaleString()} −${removed.toLocaleString()}, ${left === 1 ? '1 file' : `${left.toLocaleString()} files`} not counted`,
    viewMissing: (file: string) =>
      sentence`${namedFile(file)} isn't there to view.`,
    noEarlierVersion: (file: string) =>
      sentence`git keeps no earlier version of ${namedFile(file)} to compare it with.`,
    viewTooLarge: (file: string) =>
      sentence`${namedFile(file)} is too large to view.`,
    couldNotView: (file: string, reason: Sentence) =>
      sentence`Couldn't view ${namedFile(file)}. ${reason}`,
    showEntireFile: 'Show the Entire File',
    showWhitespaceChanges: 'Show Whitespace Changes',
    layout: 'Layout',
    inline: 'Inline',
    sideBySide: 'Side by Side',
    unchanged: 'Unchanged',
    show: 'Show',
    binary: 'Binary file',
    binaryOrLarge: 'Binary or very large file',
    emptyFile: 'Empty file',
    diagram: 'Diagram',
    diagramFailed: 'This diagram could not be drawn.',
    onlyWhitespace: 'Only whitespace changed',
    onlyEncoding: 'Only the encoding changed',
    identical: 'Identical',
    readAs: (old: string, changed: string) =>
      old === changed ? `Read as ${old}` : `Read as ${old} → ${changed}`,
    noNewlineAtEnd: 'No newline at end of file',
    renamedWithoutChanges: 'Renamed without changes',
    copiedWithoutChanges: 'Copied without changes',
    modeChanged: (from: string, to: string) =>
      `Mode changed from ${from} to ${to}`,
    symbolicLink: (target: string) =>
      sentence`Symbolic link to ${namedFolder(target)}`,
    imageTooLarge: (megabytes: number) =>
      `Images over ${megabytes} MB are not previewed`,
    imageFailed: "Couldn't show this image",
    largeFile: 'Large file',
    notLoaded: 'Not loaded',
    largeDiff: (lines: number) =>
      `Large diff: ${lines.toLocaleString()} changed lines`,
    notLoadedLines: (lines: number) =>
      lines === 1
        ? 'Not loaded: 1 changed line'
        : `Not loaded: ${lines.toLocaleString()} changed lines`,
    stageSelection: 'Stage Selection',
    unstageSelection: 'Unstage Selection',
    stageLine: 'Stage Line',
    unstageLine: 'Unstage Line',
    stageHunk: 'Stage Hunk',
    unstageHunk: 'Unstage Hunk',
    discardSelection: 'Discard Selection...',
    discardLine: 'Discard Line...',
    discardHunk: 'Discard Hunk...',
  },
  discard: {
    title: 'Discard Changes',
    titleUntracked: 'Discard Untracked File',
    titleAllUnstaged: 'Discard All Unstaged Changes',
    titleAll: 'Discard All Changes',
    titleLine: 'Discard Line',
    titleSelection: 'Discard Selection',
    titleHunk: 'Discard Hunk',
    confirm: 'Discard',
    confirmAll: 'Discard All',
    file: "Discard uncommitted changes to this file? This can't be undone.",
    untrackedFile: (bin: string) => `Move this untracked file to ${bin}?`,
    trackedCount: (count: number) =>
      count === 1
        ? "Discard uncommitted changes in 1 file? This can't be undone."
        : `Discard uncommitted changes in ${count.toLocaleString()} files? This can't be undone.`,
    untrackedCount: (count: number, bin: string) =>
      count === 1
        ? `Move 1 untracked file to ${bin}?`
        : `Move ${count.toLocaleString()} untracked files to ${bin}?`,
    mixedCount: (tracked: number, untracked: number, bin: string) =>
      `Discard changes in ${tracked === 1 ? '1 file' : `${tracked.toLocaleString()} files`} and move ${untracked === 1 ? '1 untracked file' : `${untracked.toLocaleString()} untracked files`} to ${bin}? Tracked changes can't be undone.`,
    allChanges: (tracked: number, untracked: number, bin: string) =>
      untracked === 0
        ? tracked === 1
          ? "Reset staged and unstaged changes in 1 file back to HEAD? This can't be undone."
          : `Reset staged and unstaged changes in ${tracked.toLocaleString()} files back to HEAD? This can't be undone.`
        : tracked === 0
          ? untracked === 1
            ? `Move 1 untracked file to ${bin}?`
            : `Move ${untracked.toLocaleString()} untracked files to ${bin}?`
          : `Reset ${tracked === 1 ? '1 file' : `${tracked.toLocaleString()} files`} back to HEAD and move ${untracked === 1 ? '1 untracked file' : `${untracked.toLocaleString()} untracked files`} to ${bin}? Tracked changes can't be undone.`,
    line: "Discard the selected line in this file? This can't be undone.",
    selection:
      "Discard the selected changes in this file? This can't be undone.",
    hunk: "Discard this hunk in this file? This can't be undone.",
    inTheWay: (file: string, obstacle: string) => {
      const blocking = obstacle.endsWith('/')
        ? namedFolder(obstacle)
        : namedFile(obstacle);
      return file.startsWith(`${obstacle}/`)
        ? sentence`${blocking} is now a file where the folder of ${namedFile(file)} was, and bringing that back would delete it. Move it away first.`
        : sentence`${blocking} is now where ${namedFile(file)} was, and bringing that back would delete it. Move it away first.`;
    },
    binTrimsPath: (file: string) =>
      sentence`${namedFile(file)} cannot be moved to the Recycle Bin because a name in its path ends in a dot or space.`,
  },
  commit: {
    title: 'Commit',
    open: 'Commit staged changes',
    commit: 'Commit',
    committing: 'Committing...',
    amend: 'Amend',
    amending: 'Amending...',
    withoutHooks: 'Without hooks',
    amendedMovedOn:
      'Another commit was made since Amend was ticked, so nothing was amended. Tick it again to amend the latest one.',
    messageLabel: 'Commit message',
    placeholder: 'Commit message',
    firstLineCount: (count: number, limit: number) => `${count} / ${limit}`,
    amendNeedsHead: 'There is no commit yet to amend',
    amendDuringMerge: 'Cannot amend during a merge',
    conflictsPreventCommit: 'Resolve conflicts before committing',
    rebasingPreventCommit: 'Finish or abort the rebase instead of committing',
    messageTooLong: (limit: number) =>
      `Commit message is longer than ${limit.toLocaleString()} characters`,
  },
  remoteMenu: {
    pull: 'Pull',
    push: 'Push',
    pullFastForward: 'Pull (fast-forward)',
    pullMerge: 'Pull (merge)',
    pullRebase: 'Pull (rebase)',
    pullRebaseAutostash: 'Pull (rebase, autostash)',
    pushNormal: 'Push',
    forcePush: 'Force Push (with lease)...',
    forcePushNoLease: 'Force Push (without lease)...',
    publishTo: (remote: string) => `Publish to ${remote}`,
    noRemote: 'No remote configured',
  },
  refMenu: {
    create: 'Create',
    createBranch: 'Branch...',
    createTag: 'Tag...',
    createWorktree: 'Worktree...',
    rename: 'Rename...',
    delete: 'Delete...',
  },
  refForm: {
    createBranchTitle: 'Create Branch',
    createTagTitle: 'Create Tag',
    renameBranchTitle: 'Rename Branch',
    fromLines: (commit: string, ref?: string): Line[] =>
      ref === undefined
        ? [labeled('From', hashed(commit))]
        : [labeled('From', named(ref)), labeled('Commit', hashed(commit))],
    onLines: (commit: string, ref?: string): Line[] =>
      ref === undefined
        ? [labeled('On', hashed(commit))]
        : [labeled('On', named(ref)), labeled('Commit', hashed(commit))],
    branchLines: (name: string): Line[] => [labeled('Branch', named(name))],
    name: 'Name',
    newName: 'New name',
    message: 'Message',
    messagePlaceholder: 'Optional tag message',
    checkout: 'Check out',
    checkoutBlockedByOperation: (kind: OperationName) =>
      byOperation(kind, {
        merge: 'Finish or abort the merge before checking out',
        rebase: 'Finish or abort the rebase before checking out',
        'cherry-pick': 'Finish or abort the cherry-pick before checking out',
        revert: 'Finish or abort the revert before checking out',
      }),
    create: 'Create',
    creating: 'Creating...',
    rename: 'Rename',
    noName: 'Type a name.',
    nameTooLong: (max: number) =>
      `A name can't be longer than ${max} characters.`,
    startsWithDash: "A name can't start with -.",
    badSlashes: "A name can't start or end with /, or hold //.",
    dotStart: 'No part of a name can start with a dot.',
    lockEnd: 'No part of a name can end with .lock.',
    doubleDot: "A name can't hold ..",
    reflogSyntax: "A name can't hold @{.",
    trailingDot: "A name can't end with a dot.",
    badCharacters:
      "A name can't hold spaces, control characters, or ~ ^ : ? * [ \\.",
    reservedAt: "A name can't be @.",
    reservedHead: "A branch can't be named HEAD.",
    branchExists: (name: string) =>
      sentence`A branch named ${named(name)} already exists.`,
    branchAlikeButCase: (name: string) =>
      sentence`A branch named ${named(name)} differs only by case.`,
    branchConflictsWith: (name: string) =>
      sentence`This name conflicts with the branch ${named(name)}.`,
    tagExists: (name: string) =>
      sentence`A tag named ${named(name)} already exists.`,
    tagAlikeButCase: (name: string) =>
      sentence`A tag named ${named(name)} differs only by case.`,
    tagConflictsWith: (name: string) =>
      sentence`This name conflicts with the tag ${named(name)}.`,
  },
  refConfirm: {
    deleteBranchTitle: 'Delete Branch',
    deleteBranchMessage: 'Delete this local branch?',
    deleteBranchLines: (name: string): Line[] => [
      labeled('Branch', named(name)),
    ],
    deleteConfirm: 'Delete',
    forceDeleteBranchTitle: 'Force Delete Branch',
    forceDeleteBranchMessage:
      'This branch has unmerged commits. Force delete it anyway?',
    forceDeleteConfirm: 'Force Delete',
    deleteRemoteBranchTitle: 'Delete Remote Branch',
    deleteRemoteBranchMessage:
      "Delete this branch on the remote? This can't be undone from here.",
    deleteRemoteBranchLines: (remote: string, name: string): Line[] => [
      labeled('Remote', named(remote)),
      labeled('Branch', named(name)),
    ],
    deleteTagTitle: 'Delete Tag',
    deleteTagMessage: 'Delete this local tag?',
    deleteTagLines: (name: string): Line[] => [labeled('Tag', named(name))],
    deleteRemoteTagTitle: 'Delete Remote Tag',
    deleteRemoteTagMessage:
      "Delete this tag on the remote? This can't be undone from here.",
    deleteRemoteTagLines: (remote: string, name: string): Line[] => [
      labeled('Remote', named(remote)),
      labeled('Tag', named(name)),
    ],
  },
  stash: {
    open: 'Stash uncommitted changes',
    button: 'Stash',
    title: 'Stash Changes',
    message: 'Message',
    placeholder: 'Optional stash message',
    allChanges: 'All changes',
    stagedOnly: 'Staged changes only',
    includeUntracked: 'Include untracked files',
    keepStaged: 'Keep staged changes in working tree',
    stash: 'Stash',
    stashing: 'Stashing...',
    nothingToStash: 'There are no matching changes to stash.',
    unbornHead: 'Make an initial commit before stashing.',
    conflictsPreventStash: 'Resolve conflicts before stashing.',
    operationPreventsStash: (kind: OperationName) =>
      byOperation(kind, {
        merge: 'Finish or abort the merge before stashing.',
        rebase: 'Finish or abort the rebase before stashing.',
        'cherry-pick': 'Finish or abort the cherry-pick before stashing.',
        revert: 'Finish or abort the revert before stashing.',
      }),
    noChanges: 'There are no uncommitted changes to stash',
    noStagedChanges: 'There are no staged changes to stash',
    autoMessage: (target: string) => `Before switching to ${target}`,
  },
  stashMenu: {
    apply: 'Apply',
    pop: 'Pop',
    createBranch: 'Create Branch...',
    drop: 'Drop...',
  },
  stashForm: {
    branchTitle: 'Create Branch from Stash',
    stashLines: (name: string, commit: string): Line[] => [
      labeled('Stash', named(name)),
      labeled('Commit', hashed(commit)),
    ],
  },
  stashConfirm: {
    dropTitle: 'Drop Stash',
    dropMessage: "Drop this stash? This can't be undone.",
    dropLines: (name: string, message: string): Line[] =>
      message === ''
        ? [labeled('Stash', named(name))]
        : [
            labeled('Stash', named(name)),
            labeled('Message', { text: message }),
          ],
    dropConfirm: 'Drop',
    dirtyCheckoutTitle: 'Uncommitted Changes',
    dirtyCheckoutMessage:
      'Local changes would be overwritten by switching. Stash them first?',
    dirtyCheckoutLines: (ref: string): Line[] => [
      labeled('Target', named(ref)),
    ],
    dirtyCheckoutHashLines: (hash: string): Line[] => [
      labeled('Target', hashed(hash)),
    ],
    stashAndSwitch: 'Stash & Switch',
    stashSwitchAndPop: 'Stash, Switch & Pop',
  },
  historyMenu: {
    merge: 'Merge',
    mergeDefault: 'Merge...',
    mergeNoFf: 'Merge (no fast-forward)...',
    mergeSquash: 'Squash...',
    rebase: 'Rebase',
    rebaseDefault: 'Rebase...',
    rebaseAutostash: 'Rebase (autostash)...',
    cherryPick: 'Cherry-pick...',
    revert: 'Revert...',
    reset: 'Reset',
    resetSoft: 'Reset (soft)...',
    resetMixed: 'Reset (mixed)...',
    resetHard: 'Reset (hard)...',
  },
  historyConfirm: {
    mergeTitle: 'Merge',
    mergeNoFfTitle: 'Merge Without Fast-Forward',
    mergeSquashTitle: 'Squash Merge',
    mergeMessage: 'Merge these changes into the current branch?',
    mergeNoFfMessage:
      'Merge these changes into the current branch with a merge commit?',
    mergeSquashMessage:
      'Squash these changes into staged edits in the working tree without committing?',
    mergeConfirm: 'Merge',
    mergeSquashConfirm: 'Squash',
    mergeLines: (current: Value, source: Value): Line[] => [
      labeled('Into', current),
      labeled('From', source),
    ],
    rebaseTitle: 'Rebase',
    rebaseAutostashTitle: 'Rebase (Autostash)',
    rebaseMessage: 'Rebase the current branch onto this commit?',
    rebaseAutostashMessage:
      'Stash local changes, rebase the current branch onto this commit, and reapply them?',
    rebaseConfirm: 'Rebase',
    rebaseLines: (current: Value, onto: Value): Line[] => [
      labeled('Branch', current),
      labeled('Onto', onto),
    ],
    cherryPickTitle: 'Cherry-Pick',
    cherryPickMessage: 'Apply this commit onto the current branch?',
    cherryPickConfirm: 'Cherry-Pick',
    revertTitle: 'Revert',
    revertMessage:
      'Create a new commit that undoes the changes of this commit?',
    revertConfirm: 'Revert',
    commitLines: (current: Value, commit: Value): Line[] => [
      labeled('Onto', current),
      labeled('Commit', commit),
    ],
    resetSoftTitle: 'Reset (Soft)',
    resetMixedTitle: 'Reset (Mixed)',
    resetHardTitle: 'Reset (Hard)',
    resetSoftMessage:
      'Move HEAD to this commit? Differences from the current commit will stay staged.',
    resetMixedMessage:
      'Move HEAD to this commit? Differences from the current commit will be kept as unstaged changes.',
    resetHardMessage:
      "Move HEAD to this commit and discard all uncommitted tracked changes? Untracked files are kept, and discarded changes can't be undone.",
    resetConfirm: 'Reset',
    resetHardConfirm: 'Reset Hard',
    resetLines: (current: Value, to: Value): Line[] => [
      labeled('Current', current),
      labeled('To', to),
    ],
  },
  worktreeMenu: {
    remove: 'Remove Worktree...',
  },
  worktree: {
    addTitle: 'Add Worktree',
    existingBranch: 'Existing branch',
    newBranch: 'New branch',
    detachHead: 'Detached HEAD',
    branchPlaceholder: 'New branch name',
    branchInUse: 'This branch is already checked out in a worktree',
    folder: 'Folder',
    chooseFolder: 'Choose the parent folder for the worktree',
    name: 'Name',
    target: 'Target',
    switchTo: 'Switch to new worktree',
    create: 'Create',
    creating: 'Creating...',
    lockedTip: (folder: string, reason?: string): Sentence =>
      reason !== undefined && reason !== ''
        ? sentence`${namedFolder(folder)}\nLocked: ${reason}`
        : sentence`${namedFolder(folder)}\nLocked`,
    removeTitle: 'Remove Worktree',
    removeMessage:
      'Remove this worktree and delete its folder from disk? Its branch will be kept.',
    removeMissingMessage:
      'Remove this missing worktree entry from the repository?',
    removeLines: (name: string, folder: string): Line[] => [
      labeled('Worktree', named(name)),
      labeled('Folder', namedFolder(folder)),
    ],
    removeConfirm: 'Remove',
    forceRemoveTitle: 'Force Remove Worktree',
    forceRemoveMessage:
      "This worktree has modified or untracked files. Force remove it and delete its folder? Discarded changes can't be undone, and its branch will be kept.",
    forceRemoveConfirm: 'Force Remove',
  },
  overwrites: {
    ignored: (paths: readonly string[]) =>
      paths.length === 1
        ? sentence`It would write over ${namedFile(paths[0])}, which git ignores here and keeps no copy of. Move it away first.`
        : sentence`It would write over files git ignores here and keeps no copy of. Move them away first: ${firstFew(paths)}`,
    untracked: (paths: readonly string[]) =>
      paths.length === 1
        ? sentence`It would write over ${namedFile(paths[0])}, which git doesn't track here and keeps no copy of. Move it away first.`
        : sentence`It would write over files git doesn't track here and keeps no copy of. Move them away first: ${firstFew(paths)}`,
  },
  remoteConfirm: {
    forcePushTitle: 'Force Push',
    forcePushNoLeaseTitle: 'Force Push (Without Lease)',
    forcePushMessage: (behind: number) =>
      behind > 0
        ? `Force push this branch? This will replace ${behind === 1 ? '1 commit' : `${behind.toLocaleString()} commits`} on the remote if nothing new was pushed there.`
        : 'Force push this branch? This will overwrite the remote branch if nothing new was pushed there.',
    forcePushNoLeaseMessage: (behind: number) =>
      behind > 0
        ? `Force push this branch without checking for new remote commits? This will replace ${behind === 1 ? '1 commit' : `${behind.toLocaleString()} commits`} and any unfetched work on the remote.`
        : 'Force push this branch without checking for new remote commits? Any unfetched work on the remote will be overwritten.',
    forcePushLines: (branch: string, upstream: string): Line[] => [
      labeled('Branch', named(branch)),
      labeled('Remote', named(upstream)),
    ],
    forcePushConfirm: 'Force Push',
    abortMergeTitle: 'Abort Merge',
    abortMergeMessage:
      'Abort this merge and return to the state before it started? Conflict edits in the working tree will be lost.',
    abortMergeConfirm: 'Abort Merge',
    skipRebaseTitle: 'Skip Rebase Commit',
    skipRebaseMessage:
      "Skip the current commit and continue rebasing? Its changes won't be included.",
    skipRebaseConfirm: 'Skip Commit',
    abortRebaseTitle: 'Abort Rebase',
    abortRebaseMessage:
      'Abort this rebase and return the branch to where it started?',
    abortRebaseConfirm: 'Abort Rebase',
    skipCherryPickTitle: 'Skip Cherry-Pick',
    skipCherryPickMessage:
      "Skip the current commit and end this cherry-pick? Its changes won't be included.",
    skipCherryPickConfirm: 'Skip Commit',
    abortCherryPickTitle: 'Abort Cherry-Pick',
    abortCherryPickMessage:
      'Abort this cherry-pick and return the working tree to where it started?',
    abortCherryPickConfirm: 'Abort Cherry-Pick',
    skipRevertTitle: 'Skip Revert',
    skipRevertMessage:
      "Skip the current commit and end this revert? Its changes won't be undone.",
    skipRevertConfirm: 'Skip Commit',
    abortRevertTitle: 'Abort Revert',
    abortRevertMessage:
      'Abort this revert and return the working tree to where it started?',
    abortRevertConfirm: 'Abort Revert',
  },
  operation: {
    continueFace: 'Continue',
    skipFace: 'Skip',
    abortFace: 'Abort',
    continueOperation: (kind: StepOperationName) =>
      byStepOperation(kind, {
        rebase: 'Continue the rebase with the resolved files',
        'cherry-pick': 'Continue the cherry-pick with the resolved files',
        revert: 'Continue the revert with the resolved files',
      }),
    continueBlocked: (kind: StepOperationName) =>
      byStepOperation(kind, {
        rebase: 'Resolve all conflicts before continuing the rebase',
        'cherry-pick':
          'Resolve all conflicts before continuing the cherry-pick',
        revert: 'Resolve all conflicts before continuing the revert',
      }),
    skipOperation: (kind: StepOperationName) =>
      byStepOperation(kind, {
        rebase: 'Skip this commit and continue the rebase',
        'cherry-pick': 'Skip this commit and end the cherry-pick',
        revert: 'Skip this commit and end the revert',
      }),
    abortOperation: (kind: OperationName) =>
      byOperation(kind, {
        merge: 'Abort the merge and restore the working tree',
        rebase: 'Abort the rebase and restore the branch',
        'cherry-pick': 'Abort the cherry-pick and restore the working tree',
        revert: 'Abort the revert and restore the working tree',
      }),
  },
  clone: {
    title: 'Clone a Repository',
    url: 'URL',
    folder: 'Folder',
    name: 'Name',
    chooseFolder: 'Choose the folder to clone into',
    target: 'Target',
    clone: 'Clone',
    stop: 'Stop',
    runningLines: (url: string, target: string): Line[] => [
      labeled('', named(url)),
      labeled('Into', namedFolder(target)),
    ],
    connecting: 'Connecting',
    percent: (percent: number) => `${percent}%`,
    noUrl: 'Paste the URL of the repository to clone',
    urlOneLine: 'The URL must be one line',
    urlDash: "The URL can't start with -",
    urlExt: "ext:: URLs run commands, so they aren't cloned",
    urlUnsupported: "That repository address isn't supported",
    noName: 'Name the folder to clone into',
    badName: (name: string) =>
      sentence`${namedFolder(name)} can't be the name of a folder`,
    notFullPath: (folder: string) =>
      sentence`${namedFolder(folder)} is not a full path`,
    noFolder: (folder: string) =>
      sentence`${namedFolder(folder)} is not a folder`,
    taken: (target: string) =>
      sentence`${namedFolder(target)} already exists and isn't an empty folder`,
    keptAside: (target: string, cloned: string) =>
      sentence`${namedFolder(target)} was taken while cloning, so the clone is kept in ${namedFolder(cloned)}`,
  },
  terminal: {
    newTab: 'New',
    exited: (code: number) => `The shell exited with code ${code}.`,
    couldNotStart: (shell: string, reason: string) =>
      `Couldn't start ${shell}. ${reason}`,
    stopped: 'The terminal process stopped, so the shell did too.',
    noGpu: `The terminal couldn't use the GPU it draws with. Restart ${brand.name} to try again.`,
  },
  commander: {
    driveSpace: (free: number, total: number) =>
      `${gigabytes(free)} / ${gigabytes(total)} GB free`,
    openFailed: (item: string, reason: Sentence) =>
      sentence`${namedItem(item)} could not be opened: ${reason}`,
    deleteFailed: (item: string, reason: Sentence) =>
      sentence`${namedItem(item)} could not be deleted: ${reason}`,
    deleteFailedMany: (count: number, item: string, reason: Sentence) =>
      sentence`${String(count)} items could not be deleted, among them ${namedItem(item)}: ${reason}`,
    deletedIn: (what: Value | string, folder: string) =>
      sentence`Deleted ${what} in ${namedFolder(folder)}`,
    deletingInStopped: (folder: string) =>
      sentence`Deleting in ${namedFolder(folder)} stopped unexpectedly.`,
    deletingIn: (what: Value, folder: string) => [
      labeled('', what),
      labeled('In', namedFolder(folder)),
    ],
    itemsDone: (items: number, total: number) =>
      `${items.toLocaleString()} of ${total.toLocaleString()} items`,
    notArchive: (item: string, reason: Sentence) =>
      sentence`${namedItem(item)} could not be opened as an archive: ${reason}`,
    openWithSevenZip: "Open with Commander's 7-Zip",
    passwordTitle: 'Password',
    passwordWrong: 'The password is wrong. Type it again.',
    archiveLines: (archive: string) => [labeled('Archive', namedItem(archive))],
    passwordLabel: 'Password',
    passwordOpen: 'Open',
    noPassword: 'No password is typed.',
    passwordLineBreak: "A password can't hold a line break.",
    zipPasswordAscii:
      "A zip's password can hold only the letters, digits and signs of English, as 7-Zip writes no other into a zip.",
    nothingTakenOut: '7-Zip took nothing out.',
    unsafeLeftOut: (items: readonly string[]) =>
      items.length > fewest
        ? sentence`Left out ${items.length.toLocaleString()} items, as a link there leads outside of what is taken out: ${namesBetween(items.slice(0, fewest), ', ')}, …`
        : sentence`Left out ${namesBetween(items, ', ')}, as a link there leads outside of what is taken out.`,
    movedOntoItself:
      'What is moved holds a folder of its own name, so it would land on what is then deleted. Rename one of the two first.',
    quitStopsTransfers:
      'A copy, a move or a change of an archive is still running, and quitting stops it unfinished.',
    quitStopsChangeFiles:
      'A batch change of files is still running, and quitting stops it unfinished.',
    quitDropsChanges:
      'A file opened from an archive was changed and not put back yet, and quitting leaves the change in its copy alone, named at the next start.',
    lineBreakInName:
      "7-Zip can't be told the name of an item that holds a line break.",
    namesAlike: (name: string) =>
      sentence`More than one of the files is named ${namedFile(name)}, and only one of them can go into a folder.`,
    couldNotExtract: (reason: Sentence) =>
      sentence`Nothing could be taken out of the archive: ${reason}`,
    sevenZipEnded: (code: number | null) =>
      code === null ? '7-Zip was stopped.' : `7-Zip ended with code ${code}.`,
    noSevenZip: 'The app has no 7-Zip to open archives with.',
    dotEntries: (archive: string) =>
      sentence`7-Zip can't change the entries of ${namedFile(archive)} whose names start with ./, so nothing was changed.`,
    notAFile: 'It is not a file.',
    deleteAsAdministrator:
      "Items can't be deleted yet in a folder read as administrator.",
    menuOfOneFolder:
      'The menu of Windows can show the files of only one folder at once.',
    deleteTitle: 'Delete',
    deletePermanentlyTitle: 'Delete Permanently',
    bin: (platform: string | undefined) =>
      platform === 'win32' ? 'the Recycle Bin' : 'the Trash',
    moveToBin: (bin: string) => `Move to ${bin}`,
    binOff: 'The Recycle Bin of this drive is turned off.',
    emptyBinTitle: (platform: string | undefined) =>
      platform === 'win32' ? 'Empty Recycle Bin' : 'Empty Trash',
    emptyBinMessage: (platform: string | undefined) =>
      platform === 'win32'
        ? "Permanently delete everything in the Recycle Bin? This can't be undone."
        : "Permanently delete everything in the Trash? This can't be undone.",
    emptyBinConfirm: (platform: string | undefined) =>
      platform === 'win32' ? 'Empty Recycle Bin' : 'Empty Trash',
    emptyBinOther: 'Other',
    emptyBinTotal: 'Total',
    emptyBinDetails: (items: number, bytes: number | undefined) =>
      binAmount(items, bytes),
    binEmpty: (platform: string | undefined) =>
      platform === 'win32'
        ? 'The Recycle Bin is already empty.'
        : 'The Trash is already empty.',
    binEmptying: (platform: string | undefined) =>
      platform === 'win32'
        ? 'The Recycle Bin is already being emptied.'
        : 'The Trash is already being emptied.',
    binEmptied: (
      platform: string | undefined,
      items: number,
      bytes: number | undefined,
    ) =>
      platform === 'win32'
        ? `Emptied the Recycle Bin (${binAmount(items, bytes)}).`
        : `Emptied the Trash (${binAmount(items, bytes)}).`,
    binEmptiedPartial: (
      platform: string | undefined,
      remainingItems: number,
      remainingBytes: number | undefined,
      reason?: Sentence,
    ) =>
      reason === undefined
        ? platform === 'win32'
          ? `Emptied the Recycle Bin, leaving ${binAmountParens(remainingItems, remainingBytes)} that could not be deleted.`
          : `Emptied the Trash, leaving ${binAmountParens(remainingItems, remainingBytes)} that could not be deleted.`
        : platform === 'win32'
          ? sentence`Emptied the Recycle Bin, leaving ${binAmountParens(remainingItems, remainingBytes)} that could not be deleted: ${reason}`
          : sentence`Emptied the Trash, leaving ${binAmountParens(remainingItems, remainingBytes)} that could not be deleted: ${reason}`,
    binReadFailed: (platform: string | undefined, reason: Sentence) =>
      platform === 'win32'
        ? sentence`Could not read the Recycle Bin: ${reason}`
        : sentence`Could not read the Trash: ${reason}`,
    binEmptyFailed: (platform: string | undefined, reason?: Sentence) =>
      reason === undefined
        ? platform === 'win32'
          ? 'Could not empty the Recycle Bin.'
          : 'Could not empty the Trash.'
        : platform === 'win32'
          ? sentence`Could not empty the Recycle Bin: ${reason}`
          : sentence`Could not empty the Trash: ${reason}`,
    menuTrims: (item: string) =>
      sentence`The menu of Windows can't be opened for ${namedItem(item)}, as a name in its path ends in a dot or a space, which Windows trims, taking another item.`,
    binTrims: (item: string) =>
      sentence`${namedItem(item)} can't be moved to the Recycle Bin, as a name in its path ends in a dot or a space, which the Recycle Bin trims, taking another item. Shift+Delete deletes it permanently.`,
    itemLines: (item: string): Line[] => [namedItem(item)],
    oneItem: (item: string) => namedItem(item),
    items: (count: number) => `${count} items`,
    copyTitle: 'Copy',
    moveTitle: 'Move',
    transferLines: (what: Value, target: string) => [
      labeled('', what),
      labeled('To', namedFolder(target)),
    ],
    copying: (what: Value, target: string) => [
      labeled('', what),
      labeled('To', namedFolder(target)),
    ],
    moving: (what: Value, target: string) => [
      labeled('', what),
      labeled('To', namedFolder(target)),
    ],
    counting: 'Counting the files…',
    transferredFiles: (files: number, total: number) =>
      `${files.toLocaleString()} of ${total.toLocaleString()} files`,
    filesRead: (files: number, total: number) =>
      `${files.toLocaleString()} of ${total.toLocaleString()} files read`,
    packingRest: 'Packing the rest of the files…',
    testingArchive: 'Testing the archive…',
    testOncePacked:
      'Test the archive once packed, before it takes the place of one there',
    filesTested: (files: number, total: number) =>
      `${files.toLocaleString()} of ${total.toLocaleString()} files tested`,
    transferredBytes: (done: number, total: number) =>
      `${fileSize(done)} of ${fileSize(total)}`,
    stopTransfer: 'Stop',
    stoppingTransfer: 'Stopping…',
    clashThereAlready: 'It is there already.',
    clashCopying: 'Copying',
    clashMoving: 'Moving',
    clashThere: 'There now',
    clashItself: 'The item itself',
    keepBothAs: 'Keep Both as',
    clashReadOnly: 'The file there is read-only; Overwrite replaces it anyway.',
    clashDetails: (bytes: number, date: string) =>
      `${fileSize(bytes)}, modified ${date}`,
    overwrite: 'Overwrite',
    skip: 'Skip',
    keepBoth: 'Keep Both',
    forTheRest: 'Do the same for the rest',
    copied: (what: Value | string, target: string) =>
      sentence`Copied ${what} to ${namedFolder(target)}`,
    moved: (what: Value | string, target: string) =>
      sentence`Moved ${what} to ${namedFolder(target)}`,
    copyFailed: (item: string, reason: Sentence) =>
      sentence`${namedItem(item)} could not be copied: ${reason}`,
    moveFailed: (item: string, reason: Sentence) =>
      sentence`${namedItem(item)} could not be moved: ${reason}`,
    copyFailedMany: (count: number, item: string, reason: Sentence) =>
      sentence`${String(count)} items could not be copied, among them ${namedItem(item)}: ${reason}`,
    moveFailedMany: (count: number, item: string, reason: Sentence) =>
      sentence`${String(count)} items could not be moved, among them ${namedItem(item)}: ${reason}`,
    alreadyIn: (target: string) =>
      sentence`The items are in ${namedFolder(target)} already.`,
    nothingToPaste: 'The clipboard holds no files to paste.',
    dropCopy: 'Copy Here',
    dropMove: 'Move Here',
    dropCopyTitle: (what: Value, target: string) =>
      sentence`Copy ${what} to ${namedFolder(target)}`,
    dropMoveTitle: (what: Value, target: string) =>
      sentence`Move ${what} to ${namedFolder(target)}`,
    newFolderTitle: 'New Folder',
    newFileTitle: 'New File',
    editNewFile: 'Edit',
    newFolderLines: (folder: string): Line[] => [namedFolder(folder)],
    newFolderName: 'Name',
    makeFolder: 'Make',
    noName: 'Type a name.',
    dotName: "A name can't be . or ..",
    nameCantHold: (characters: string) =>
      sentence`A name can't hold ${named(characters)}`,
    reservedName: (name: string) =>
      sentence`Windows keeps the name ${namedFile(name)} for itself.`,
    nameEnd: "A name can't end in a dot or a space on Windows.",
    nameTaken: (item: string) => sentence`${namedItem(item)} is there already.`,
    nameThere: 'An item of that name is there already.',
    makeFolderFailed: (item: string, reason: Sentence) =>
      sentence`${namedItem(item, 'folder')} could not be made: ${reason}`,
    makeFolderAsAdministrator:
      "Folders can't be made yet in a folder read as administrator.",
    renameTitle: 'Rename',
    copyAsTitle: 'Copy As',
    copyAsField: 'As',
    copyAsInArchive:
      "Items can't be copied under a new name yet inside an archive.",
    newName: 'New name',
    renameConfirm: 'Rename',
    goToTitle: 'Go To',
    goToField: 'Path',
    goToConfirm: 'Go',
    duplicatesTag: 'duplicates',
    searchTag: 'search',
    searchTitle: 'Search',
    searchIn: 'Search in',
    searchName: 'Name',
    searchNamePlaceholder: 'File or folder name…',
    searchContents: 'Text',
    searchContentsPlaceholder: 'Text in files…',
    searchLookFor: 'Look for',
    searchKinds: {
      all: 'Files and folders',
      files: 'Files',
      folders: 'Folders',
    },
    searchSubfolders: 'Search subfolders',
    searchHidden: 'Include hidden',
    searchOnline: 'Include online-only files',
    searchSkippedOnline: (count: number) =>
      count === 1
        ? '1 online-only file skipped'
        : `${count.toLocaleString()} online-only files skipped`,
    searchConfirm: 'Search',
    searchContentsInArchive:
      'Searching inside file contents is not available in an archive.',
    searchFailed: (reason: string) => `The search stopped: ${reason}.`,
    markTitle: 'Mark',
    unmarkTitle: 'Unmark',
    markConfirm: 'Mark',
    unmarkConfirm: 'Unmark',
    patternMatches: (count: number) =>
      count === 0
        ? 'Matches nothing here'
        : count === 1
          ? 'Matches 1 item'
          : `Matches ${count.toLocaleString()} items`,
    noPath: 'Type the path to go to.',
    copyPath: 'Copy Path',
    copyPaths: 'Copy Paths',
    renameFailed: (item: string, reason: Sentence) =>
      sentence`${namedItem(item)} could not be renamed: ${reason}`,
    renameAsAdministrator:
      "Items can't be renamed yet in a folder read as administrator.",
    packAsAdministrator:
      "Items can't be packed yet in a folder read as administrator.",
    intoItself: (item: string) =>
      sentence`${namedItem(item, 'folder')} can't go into itself or a folder in it.`,
    transferAsAdministrator:
      "Items can't be copied or moved yet in a folder read as administrator.",
    packTitle: 'Pack',
    packArchive: 'Archive',
    packFormat: 'Format',
    packFormats: {
      zip: 'zip',
      '7z': '7z',
      tar: 'tar',
      'tar.gz': 'tar.gz',
      'tar.xz': 'tar.xz',
    },
    packLevel: 'Compression',
    packLevels: {
      store: 'Store',
      fastest: 'Fastest',
      normal: 'Normal',
      maximum: 'Maximum',
      ultra: 'Ultra',
    },
    packPassword: 'Password',
    showPassword: 'Show',
    encryptNames: 'Encrypt the names too',
    zipCipher: 'Encryption',
    zipCiphers: { aes256: 'AES-256', zipCrypto: 'ZipCrypto' },
    zipCipherNote:
      'AES-256 is strong, but the zip support of older Windows cannot open it; ZipCrypto opens everywhere, but is weak.',
    splitVolumes: 'Split into volumes',
    volumeSize: 'Size of a volume',
    volumeUnread: 'Type the size of a volume, as 100 MB.',
    volumeSmall: 'A volume holds at least 64 KB.',
    noArchive: 'Type the path of the archive.',
    archiveNotWhole:
      'Type the whole path of the archive, from the root of its drive.',
    archiveThereKept: (archive: string) =>
      sentence`${namedFile(archive)} is there already, so nothing was packed over it.`,
    archiveThere:
      'An archive of that name is there already; packing replaces it.',
    packConfirm: 'Pack',
    archiveName: 'archive',
    volumeCd: '700 MB, a CD',
    volumeFat32: '4092 MB, the largest file FAT32 holds',
    volumeDvd: '4480 MB, a DVD',
    packingInto: (what: Value, archive: string) => [
      labeled('', what),
      labeled('Into', namedFile(archive)),
    ],
    packed: (what: Value | string, archive: string) =>
      sentence`Packed ${what} into ${namedFile(archive)}`,
    packFailed: (item: string, reason: Sentence) =>
      sentence`${namedItem(item)} could not be packed: ${reason}`,
    warnedMore: (count: number) => `And ${count.toLocaleString()} more.`,
    packedWithout: (item: string, reason: Sentence) =>
      sentence`${namedItem(item)} was packed without some of the files: ${reason}`,
    deletingFrom: (what: Value, archive: string) => [
      labeled('', what),
      labeled('From', namedFile(archive)),
    ],
    deletedFrom: (what: Value | string, archive: string) =>
      sentence`Deleted ${what} from ${namedFile(archive)}`,
    deleteFromFailed: (item: string, reason: Sentence) =>
      sentence`Nothing could be deleted from ${namedItem(item)}: ${reason}`,
    deletingStopped: (archive: string) =>
      sentence`Deleting from ${namedFile(archive)} stopped unexpectedly.`,
    renamingIn: (what: Value, archive: string) => [
      labeled('', what),
      labeled('In', namedFile(archive)),
    ],
    renamedIn: (what: Value | string, archive: string) =>
      sentence`Renamed ${what} in ${namedFile(archive)}`,
    renameInFailed: (item: string, reason: Sentence) =>
      sentence`Nothing could be renamed in ${namedItem(item)}: ${reason}`,
    renamingStopped: (archive: string) =>
      sentence`Renaming in ${namedFile(archive)} stopped unexpectedly.`,
    makingFolderIn: (what: Value, archive: string) => [
      labeled('', what),
      labeled('In', namedFile(archive)),
    ],
    madeFolderIn: (what: Value | string, archive: string) =>
      sentence`Made the folder ${what} in ${namedFile(archive)}`,
    folderInFailed: (item: string, reason: Sentence) =>
      sentence`No folder could be made in ${namedItem(item)}: ${reason}`,
    makingFolderStopped: (archive: string) =>
      sentence`Making a folder in ${namedFile(archive)} stopped unexpectedly.`,
    copyInFailed: (item: string, reason: Sentence) =>
      sentence`Nothing could be copied into ${namedItem(item)}: ${reason}`,
    moveInFailed: (item: string, reason: Sentence) =>
      sentence`Nothing could be moved into ${namedItem(item)}: ${reason}`,
    movedWithout: (item: string, reason: Sentence) =>
      sentence`Not every file could be moved into ${namedItem(item)}: ${reason}`,
    originalsKept: 'Every file moved is kept where it was.',
    skippedInArchive: (count: number) =>
      count === 1
        ? 'A link or special file was skipped and not added to the archive.'
        : `${count.toLocaleString()} links or special files were skipped and not added to the archive.`,
    takenMeanwhile: (names: readonly string[]) =>
      sentence`Nothing was changed, as ${namesBetween(names, ', ')} came into the archive while the change waited for another to end.`,
    changedWhilePacked: (names: readonly string[]) =>
      sentence`What changed in ${namesBetween(names, ', ')} while it was packed is kept where it was.`,
    keptUnmatched: (item: string, count: number) =>
      count === 1
        ? sentence`A file is kept in ${namedItem(item)}, as 7-Zip took it out under another name, or not at all.`
        : sentence`${count.toLocaleString()} files are kept in ${namedItem(item)}, as 7-Zip took them out under other names, or not at all.`,
    movedOutKept: (item: string, reason: Sentence) =>
      sentence`What was moved out of ${namedItem(item)} is kept in it too, as it could not be deleted from it: ${reason}`,
    movedOutWarned: (item: string, warning: Sentence) =>
      sentence`7-Zip warned while deleting from ${namedItem(item)} what was moved out of it: ${warning}`,
    archiveGone: (item: string) =>
      sentence`${namedItem(item)} is no longer there, so it was not changed.`,
    updateTitle: 'Update the Archive',
    updateLines: (name: string, archive: string) => [
      labeled('', namedFile(name)),
      labeled('Archive', namedFile(archive)),
    ],
    updateConfirm: 'Update',
    updateLater: 'Not Now',
    puttingBack: (what: Value): Line[] => [what],
    putBack: (what: Value | string, archive: string) =>
      sentence`Put ${what} back into ${namedFile(archive)}`,
    putBackFailed: (item: string, reason: Sentence) =>
      sentence`Nothing could be put back into ${namedItem(item)}: ${reason}`,
    puttingBackStopped: (archive: string) =>
      sentence`Putting back into ${namedFile(archive)} stopped unexpectedly.`,
    putBackWithout: (item: string, reason: Sentence) =>
      sentence`Not everything could be put back into ${namedItem(item)}: ${reason}`,
    deletingMovedOut: 'Deleting from the archive what was moved out of it…',
    thereAlready: (count: number, total: number) =>
      count < total
        ? `${count.toLocaleString()} of them are there already.`
        : total === 1
          ? 'It is there already.'
          : 'They are there already.',
    replace: 'Replace',
    skipThem: 'Skip Them',
    testTitle: 'Test',
    testingArchives: (what: Value): Line[] => [what],
    testPassed: (what: Value | string) => sentence`${what} passed the test.`,
    testFailed: (item: string, reason: Sentence) =>
      sentence`${namedItem(item)} failed the test: ${reason}`,
    testFailedMany: (count: number, item: string, reason: Sentence) =>
      sentence`${count.toLocaleString()} archives failed the test, among them ${namedItem(item)}: ${reason}`,
    testingStopped: () => 'Testing stopped unexpectedly.',
    noPasswordGiven: 'No password was given.',
    testAsAdministrator:
      "Archives can't be tested yet in a folder read as administrator.",
    packWarnedKept: (archive: string, warning: Sentence) =>
      sentence`7-Zip packed without some items, so ${namedFile(archive)} was kept as it was: ${warning}`,
    archiveTestFailed: (reason: Sentence) =>
      sentence`The archive packed failed its test, so nothing was put in place: ${reason}`,
    archiveInVolumes: (item: string) =>
      sentence`${namedItem(item)} is cut into volumes, which 7-Zip cannot change.`,
    archiveUnchangeable: (item: string) =>
      sentence`${namedItem(item)} cannot be changed yet, as it is inside another archive or a compressed file.`,
    packingStopped: (archive: string) =>
      sentence`Packing into ${namedFile(archive)} stopped unexpectedly.`,
    copyingStopped: (target: string) =>
      sentence`Copying to ${namedFolder(target)} stopped unexpectedly.`,
    movingStopped: (target: string) =>
      sentence`Moving to ${namedFolder(target)} stopped unexpectedly.`,
    name: 'Name',
    extension: 'Ext',
    size: 'Size',
    date: 'Date',
    chooseDrive: 'Choose a drive',
    drivesFace: 'Drives',
    goToBookmark: 'Go to a bookmark',
    addBookmark: 'Add Bookmark',
    removeBookmark: 'Remove Bookmark',
    removeBookmarkOf: (folder: string) => `Remove ${folder} from the bookmarks`,
    sides: {
      left: 'Left side',
      right: 'Right side',
    },
    couldNotOpen: (folder: string, reason: Sentence) =>
      sentence`Couldn't open ${namedFolder(folder)}. ${reason}`,
    noAccessTitle: 'No Access',
    folderLines: (folder: string): Line[] => [namedFolder(folder)],
    asAdministrator: 'As Administrator',
    readAsAdministrator: 'Read as administrator',
    openRepository: 'Open the repository in a git tab',
    openWithSystem: 'Open with OS',
    openWithTerminal: 'Open with Terminal',
    openWithCommander: 'Open with Commander',
    openWithGit: 'Open with Git',
    cloneWithGit: "Open with Git's Clone...",
    initWithGit: "Open with Git's Init",
    openWithViewer: 'Open with Viewer',
    openWithDiff: 'Open with Diff',
    openWithEditor: 'Open with Editor',
    openWithCanvas: 'Open with Canvas',
    openWithHttp: 'Open with HTTP',
    openWithPaint: 'Open with Paint',
    showMoreOptions: '...',
    helperFailed:
      "Couldn't start the helper that reads folders as administrator.",
    helperStopped:
      'The helper that read folders as administrator stopped, so they are no longer shown.',
    helperGone: 'The helper that reads folders as administrator stopped.',
    helperNotConnected:
      "The helper that reads folders as administrator didn't connect.",
    gone: "It doesn't exist anymore.",
    otherKindInArchive: (item: string, folderThere: boolean) =>
      folderThere
        ? sentence`The archive has a folder named ${namedItem(item, 'folder')} there, so a file can't take its place.`
        : sentence`The archive has a file named ${namedItem(item)} there, so a folder can't take its place.`,
    folderThere: 'A folder of that name is there.',
    fileThere: 'A file of that name is there.',
    itselfThere: 'The item there is this one, reached by another path.',
    madeByThisCopy:
      'This folder was made by this copy and reached again by another path, so it was not copied into itself.',
    copyKept: (copy: string, archive: string) =>
      sentence`${namedFile(copy)} changed after it was taken out of ${namedFile(archive)} and was never put back into it, so the copy is kept.`,
    overItsArchive: (archive: string) =>
      sentence`An item of ${namedFile(archive)} would take the place of the archive itself, so nothing is taken out.`,
    changedWhileMoved:
      'It changed while it was copied, so it is kept where it was, beside its copy.',
    notCopied:
      'It is a pipe, a socket or a device rather than a file, which has no content to copy.',
    mountedFolder:
      'A volume is mounted in this folder, so it is left as it is rather than copied with every file of that volume.',
    filterPlaceholder: 'Filter…',
    unreadUnder: (count: number) =>
      count === 1
        ? "1 folder in it couldn't be read, so it may be larger"
        : `${count.toLocaleString()} folders in it couldn't be read, so it may be larger`,
    nothingToCompare:
      'Select a file to compare its versions, or mark two files on a side, or select a file and mark one on the other side, to compare them.',
    changeFiles: 'Change Files',
    changeFilesInArchive:
      'Change Files works on files on disk rather than inside an archive.',
    changeFilesAsAdministrator:
      'Change Files is not available yet in a folder read as administrator.',
    changeTabs: {
      rename: 'Names',
      dates: 'Dates',
      attributes: 'Attributes',
      images: 'Images',
    },
    changeNewName: 'New name',
    changeFindPlaceholder: 'Find text or regex…',
    changeReplace: 'Replace',
    changeReplacePlaceholder: 'Replace with…',
    changeFirstOnly: '1x',
    changeFirstOnlyTip: 'Replace only the first match in each name',
    changeTokenButton: '+ Token',
    changePresetsButton: 'Presets',
    changeTokenGroupFile: 'File',
    changeTokenGroupMedia: 'Media (Photo & Video)',
    changeTokenModifiers: 'Modifiers: :lower  :upper  :title  :first',
    changeTokenDescriptions: {
      name: 'Name',
      dotExt: 'Extension',
      full: 'Full name',
      nameSlice: 'Name slice',
      parent: 'Parent folder',
      counter: 'Counter',
      modifiedDate: 'File modified date',
      modifiedTime: 'File modified time',
      createdDate: 'File created date',
      createdTime: 'File created time',
      mediaDate: 'Date taken / recorded',
      mediaTime: 'Time taken / recorded',
      mediaYear: 'Year (.yy for 2-digit)',
      mediaMonth: 'Month',
      mediaDay: 'Day',
      mediaHour: 'Hour (24h)',
      mediaMinute: 'Minute',
      mediaSecond: 'Second',
      mediaCamera: 'Camera / device',
      mediaWidth: 'Width',
      mediaHeight: 'Height',
    },
    changeRecentDigits: (digits: number) => `digits: ${digits}`,
    changeSavePreset: 'Save as preset…',
    changeResetForm: 'Reset form',
    changeSavedPresets: 'Saved',
    changeRecentPresets: 'Recent',
    changePresetPromptTitle: 'Save Preset',
    changePresetPromptLabel: 'Preset name',
    changePresetNameTooLong: (max: number) =>
      `Preset name can't be longer than ${max} characters.`,
    changePresetSave: 'Save',
    changeRemovePresetOf: (name: string) => `Remove preset ${name}`,
    changeCounter: 'Counter',
    changeCounterStart: 'Start',
    changeCounterStep: 'Step',
    changeCounterDigits: 'Digits',
    changePerFolder: 'Per folder',
    changeAutoNumber: 'Auto-number duplicates',
    changeCase: 'Case',
    changeCases: {
      unchanged: 'Unchanged',
      lower: 'lowercase',
      upper: 'UPPERCASE',
      first: 'First letter',
      title: 'Title Case',
    },
    changeName: 'Name',
    changeCurrentName: 'Current name',
    changeTargetName: 'New name',
    changeCurrentDate: 'Current date',
    changeNewDate: 'New date',
    changeCurrentFlags: 'Current flags',
    changeNewFlags: 'New flags',
    changeLoadingMedia: 'Reading media metadata…',
    changeMissingMedia: 'No media date (skipped)',
    changeMissingDate: 'No file date (skipped)',
    changeDuplicateName: 'Duplicate target name',
    changeBadPattern: 'Invalid regular expression',
    changeUndo: 'Undo',
    changeApply: (count: number) =>
      count === 1
        ? 'Apply to 1 item'
        : `Apply to ${count.toLocaleString()} items`,
    changeRenameSummary: (
      total: number,
      renamed: number,
      warnings: number,
      errors: number,
    ) => {
      const parts = [
        total === 1 ? '1 item' : `${total.toLocaleString()} items`,
        `${renamed.toLocaleString()} to process`,
      ];
      if (warnings > 0) {
        parts.push(
          warnings === 1
            ? '1 warning'
            : `${warnings.toLocaleString()} warnings`,
        );
      }
      if (errors > 0) {
        parts.push(
          errors === 1 ? '1 error' : `${errors.toLocaleString()} errors`,
        );
      }
      return parts.join(' · ');
    },
    changeWriteTo: 'Write to',
    changeTargetMedia: 'Media date (EXIF / Video)',
    changeTargetModified: 'File modified',
    changeTargetCreated: 'File created',
    changeAction: 'Action',
    changeDateActions: {
      set: 'Set to',
      shift: 'Shift by',
      fromFilename: 'From filename',
      sync: 'Sync from',
    },
    changeDateLabel: 'Date',
    changeTimeLabel: 'Time',
    changeStepSeconds: 'Add sec each',
    changeTimezone: 'Zone',
    changeShiftDays: 'Days',
    changeShiftHours: 'Hours',
    changeShiftMinutes: 'Min',
    changeShiftSeconds: 'Sec',
    changeFromFilenameHint:
      'Extracts YYYY-MM-DD or YYYYMMDD_HHmmss from each filename.',
    changeSyncSource: 'Copy from',
    changeDateSources: {
      media: 'Media date',
      modified: 'File modified',
      created: 'File created',
    },
    changeNoDate: '(none)',
    changeReadOnlyMedia: 'Read-only media format (file date only)',
    changeReadOnlyMediaSkipped: 'Read-only media format (skipped)',
    changeNoMediaSupport: 'Not a writable media file',
    changeMissingSourceDate: 'No source date (skipped)',
    changeInvalidDate: 'Invalid date or time',
    changeDatesSummary: (total: number, apply: number, skipped: number) => {
      const parts = [
        total === 1 ? '1 item' : `${total.toLocaleString()} items`,
        `${apply.toLocaleString()} to process`,
      ];
      if (skipped > 0) {
        parts.push(`${skipped.toLocaleString()} skipped`);
      }
      return parts.join(' · ');
    },
    changeFlagsLabel: 'Flags',
    changeFlagNames: {
      readOnly: 'Read-only',
      hidden: 'Hidden',
      system: 'System',
      archive: 'Archive',
      executable: 'Executable',
    },
    changeFlagLegend: 'Click to cycle: untouched · set · clear',
    changeAttributesSummary: (total: number, changed: number) =>
      `${total === 1 ? '1 item' : `${total.toLocaleString()} items`} · ${changed.toLocaleString()} to process`,
    changeFlagSummaryUnchanged: (summary: string) => `${summary} (unchanged)`,
    changeStop: 'Stop',
    changeProgressText: (done: number, total: number, current: string) =>
      `Updating ${Math.min(done + 1, Math.max(1, total)).toLocaleString()} of ${total.toLocaleString()}: ${current}`,
    changeRenamedCount: (count: number) =>
      count === 1
        ? 'Renamed 1 item.'
        : `Renamed ${count.toLocaleString()} items.`,
    changeRenamePartial: (done: number, failed: number) =>
      `Renamed ${done.toLocaleString()} items; ${failed.toLocaleString()} failed.`,
    changeRenameStranded: (
      done: number,
      failed: number,
      kept: readonly string[],
    ) =>
      kept.length === 1
        ? sentence`Renamed ${done.toLocaleString()} items; ${failed.toLocaleString()} failed. Kept as ${namedItem(kept[0])}.`
        : sentence`Renamed ${done.toLocaleString()} items; ${failed.toLocaleString()} failed. Kept ${kept.length.toLocaleString()} items, including ${namedItem(kept[0])}.`,
    changeUndoneCount: (count: number) =>
      count === 1
        ? 'Undid rename of 1 item.'
        : `Undid rename of ${count.toLocaleString()} items.`,
    changeUndoPartial: (done: number, failed: number) =>
      `Undid ${done.toLocaleString()} renames; ${failed.toLocaleString()} failed.`,
    changeUndoStranded: (
      done: number,
      failed: number,
      kept: readonly string[],
    ) =>
      kept.length === 1
        ? sentence`Undid ${done.toLocaleString()} renames; ${failed.toLocaleString()} failed. Kept as ${namedItem(kept[0])}.`
        : sentence`Undid ${done.toLocaleString()} renames; ${failed.toLocaleString()} failed. Kept ${kept.length.toLocaleString()} items, including ${namedItem(kept[0])}.`,
    changeDatesCount: (count: number) =>
      count === 1
        ? 'Updated dates on 1 item.'
        : `Updated dates on ${count.toLocaleString()} items.`,
    changeDatesPartial: (done: number, failed: number) =>
      `Updated dates on ${done.toLocaleString()} items; ${failed.toLocaleString()} failed.`,
    changeDatesStopped: (done: number) =>
      `Stopped after updating dates on ${done.toLocaleString()} items.`,
    changeAttributesCount: (count: number) =>
      count === 1
        ? 'Updated attributes on 1 item.'
        : `Updated attributes on ${count.toLocaleString()} items.`,
    changeAttributesPartial: (done: number, failed: number) =>
      `Updated attributes on ${done.toLocaleString()} items; ${failed.toLocaleString()} failed.`,
    changeImageSize: 'Size',
    changeImageModes: {
      fit: 'Fit',
      percent: 'Percent',
      keepSize: 'Keep size',
    },
    changeImageWidthLabel: 'Maximum width in pixels',
    changeImageHeightLabel: 'Maximum height in pixels',
    changeImagePercentLabel: 'Scale percentage',
    changeImagePixelsUnit: 'px',
    changeImagePercentUnit: '%',
    changeImageFormat: 'Format',
    changeImageFormats: {
      keep: 'Keep',
      jpeg: 'JPEG',
      webp: 'WebP',
      png: 'PNG',
    },
    changeImageQuality: 'Quality',
    changeImageOutput: 'Output',
    changeImageOutputs: {
      overwrite: 'Overwrite',
      copy: 'Save copy',
    },
    changeImageSuffix: 'Suffix',
    changeImageOptions: 'Options',
    changeImageDontEnlarge: "Don't enlarge",
    changeImageDontEnlargeTip:
      'Keep original dimensions when an image already fits inside the target size',
    changeImageIgnoreOrientation: 'Ignore orientation',
    changeImageIgnoreOrientationTip:
      'Swap target width and height to match portrait or landscape photos',
    changeImageKeepMetadata: 'Keep metadata',
    changeImageKeepMetadataTip:
      'Preserve EXIF, XMP, and IPTC metadata such as date taken, camera, and GPS',
    changeImageKeepDates: 'Keep dates',
    changeImageKeepDatesTip:
      'Preserve the original file modified date and Windows created date',
    changeCurrentImage: 'Size',
    changeCurrentDimensions: 'Dimensions',
    changeImageResult: 'Result',
    changeImageBytes: (bytes: number | undefined) =>
      bytes === undefined ? '' : fileSize(bytes),
    changeImageDimensions: (
      width: number | undefined,
      height: number | undefined,
    ) =>
      width !== undefined && height !== undefined ? `${width} × ${height}` : '',
    changeImageMimeNames: {
      'image/jpeg': 'JPEG',
      'image/webp': 'WebP',
      'image/png': 'PNG',
      'image/bmp': 'BMP',
    },
    changeImageTargetDetail: (
      width: number,
      height: number,
      formatLabel: string,
      quality: number | undefined,
    ) => {
      const format =
        quality === undefined ? formatLabel : `${formatLabel} ${quality}%`;
      return `${width} × ${height} · ${format}`;
    },
    changeImageUnchanged: (width: number, height: number) =>
      `${width} × ${height} (unchanged)`,
    changeImageFolder: 'Folder (skipped)',
    changeImageSymlink: 'Symbolic link (skipped)',
    changeImageUnsupported: 'Not a supported image (skipped)',
    changeImageAnimated: 'Animated image (skipped)',
    changeImageTooLarge: (megabytes: number) =>
      `Over ${megabytes} MB (skipped)`,
    changeImageInvalidSize: 'Invalid target size',
    changeImageInvalidSuffix: 'Invalid copy suffix',
    changeImageExists: 'Target file already exists',
    changeImageDuplicate: 'Duplicate target name',
    changeImageAutoPlaceholder: 'auto',
    changeImageInvalidQuality: 'Invalid quality (1–100)',
    changeImageSummary: (
      total: number,
      processCount: number,
      skippedCount: number,
      errorCount: number,
      loadingCount = 0,
    ) => {
      const parts = [
        total === 1 ? '1 item' : `${total.toLocaleString()} items`,
      ];
      if (loadingCount > 0) {
        parts.push('reading metadata…');
      } else {
        parts.push(`${processCount.toLocaleString()} to process`);
      }
      if (skippedCount > 0) {
        parts.push(`${skippedCount.toLocaleString()} skipped`);
      }
      if (errorCount > 0) {
        parts.push(
          errorCount === 1
            ? '1 error'
            : `${errorCount.toLocaleString()} errors`,
        );
      }
      return parts.join(' · ');
    },
    changeImagesCount: (
      count: number,
      beforeBytes: number,
      afterBytes: number,
      copy = false,
    ) => {
      if (copy) {
        return count === 1
          ? `Saved 1 copy (${fileSize(afterBytes)}).`
          : `Saved ${count.toLocaleString()} copies (${fileSize(afterBytes)}).`;
      }
      const head =
        count === 1
          ? 'Resized 1 image'
          : `Resized ${count.toLocaleString()} images`;
      const saved = beforeBytes - afterBytes;
      if (saved > 0) {
        return `${head} (${fileSize(beforeBytes)} → ${fileSize(afterBytes)}, saved ${fileSize(saved)}).`;
      }
      return `${head} (${fileSize(beforeBytes)} → ${fileSize(afterBytes)}).`;
    },
    changeImagesDateWarning: (
      count: number,
      dateFailures: number,
      copy = false,
    ) => {
      const head = copy
        ? count === 1
          ? 'Saved 1 copy'
          : `Saved ${count.toLocaleString()} copies`
        : count === 1
          ? 'Resized 1 image'
          : `Resized ${count.toLocaleString()} images`;
      return `${head}; could not restore dates on ${dateFailures.toLocaleString()}.`;
    },
    changeImagesPartial: (done: number, failed: number, copy = false) =>
      copy
        ? `Saved ${done.toLocaleString()} ${done === 1 ? 'copy' : 'copies'}; ${failed.toLocaleString()} failed.`
        : `Resized ${done.toLocaleString()} ${done === 1 ? 'image' : 'images'}; ${failed.toLocaleString()} failed.`,
    changeImagesStranded: (
      done: number,
      failed: number,
      kept: readonly string[],
    ) =>
      kept.length === 1
        ? sentence`Resized ${done.toLocaleString()} ${done === 1 ? 'image' : 'images'}; ${failed.toLocaleString()} failed. Kept as ${namedItem(kept[0])}.`
        : sentence`Resized ${done.toLocaleString()} ${done === 1 ? 'image' : 'images'}; ${failed.toLocaleString()} failed. Kept ${kept.length.toLocaleString()} files, including ${namedItem(kept[0])}.`,
    changeImagesStopped: (done: number, failed = 0, copy = false) => {
      const action = copy
        ? done === 1
          ? 'saving 1 copy'
          : `saving ${done.toLocaleString()} copies`
        : done === 1
          ? 'resizing 1 image'
          : `resizing ${done.toLocaleString()} images`;
      return failed > 0
        ? `Stopped after ${action}; ${failed.toLocaleString()} failed.`
        : `Stopped after ${action}.`;
    },
    changeImagePresetDetail: (
      mode: 'fit' | 'percent' | 'keepSize',
      width: number | undefined,
      height: number | undefined,
      percent: number,
      format: 'keep' | 'jpeg' | 'webp' | 'png',
      quality: number,
      outputMode: 'overwrite' | 'copy' = 'overwrite',
    ) => {
      const size =
        mode === 'fit'
          ? `${width ?? 'auto'}×${height ?? 'auto'}`
          : mode === 'percent'
            ? `${percent}%`
            : 'Keep size';
      const fmtLabel =
        format === 'keep'
          ? 'Keep'
          : format === 'jpeg'
            ? 'JPEG'
            : format === 'webp'
              ? 'WebP'
              : 'PNG';
      const fmt = format === 'png' ? fmtLabel : `${fmtLabel} ${quality}%`;
      const out = outputMode === 'copy' ? ', Save copy' : ', Overwrite';
      return `${size}, ${fmt}${out}`;
    },
    changeMoveUp: 'Move up',
    changeMoveDown: 'Move down',
  },
  versions: {
    version: 'Version',
    staged: 'Staged',
    find: 'Filter by words, hash or date',
    deletedHere: 'The file was deleted in this commit',
  },
  viewer: {
    linkLeadsNowhere: (path: string) =>
      sentence`${namedItem(path)} isn't there, so the link leads nowhere.`,
    viewAs: 'View as',
    viewText: 'Text',
    viewHex: 'Hex',
    viewPreview: 'Preview',
    markdownFiles: 'Markdown',
    pdfFiles: 'PDF',
    imageFiles: 'Images',
    videoFiles: 'Videos',
    videoFailed: "Couldn't show this video",
    realSize: 'Real Size',
    realSizeFace: '1:1',
    previewTooLarge: (megabytes: number) =>
      `Documents over ${megabytes} MB are not previewed.`,
    versionNotEdited: (file: string) =>
      sentence`${namedFile(file)} is shown as git keeps a version of it, not as it is on disk, so it can't be edited.`,
    tooLargeToCopy: (megabytes: string, most: number, as: 'text' | 'bytes') =>
      `The file is too large to copy whole, ${megabytes} MB, past the ${most} MB it copies at most as ${as}.`,
  },
  encodings: {
    encoding: 'Encoding',
    names: {
      auto: 'Auto',
      'utf-8': 'UTF-8',
      'utf-16le': 'UTF-16 LE',
      'utf-16be': 'UTF-16 BE',
      'windows-1252': 'Windows-1252 Western',
      'windows-1250': 'Windows-1250 Central European',
      'windows-1251': 'Windows-1251 Cyrillic',
      'windows-1253': 'Windows-1253 Greek',
      'windows-1254': 'Windows-1254 Turkish',
      'windows-1255': 'Windows-1255 Hebrew',
      'windows-1256': 'Windows-1256 Arabic',
      'windows-1257': 'Windows-1257 Baltic',
      'windows-1258': 'Windows-1258 Vietnamese',
      'windows-874': 'Windows-874 Thai',
      'iso-8859-2': 'ISO-8859-2 Central European',
      'iso-8859-3': 'ISO-8859-3 South European',
      'iso-8859-4': 'ISO-8859-4 North European',
      'iso-8859-5': 'ISO-8859-5 Cyrillic',
      'iso-8859-6': 'ISO-8859-6 Arabic',
      'iso-8859-7': 'ISO-8859-7 Greek',
      'iso-8859-8': 'ISO-8859-8 Hebrew, visual',
      'iso-8859-8-i': 'ISO-8859-8-I Hebrew',
      'iso-8859-10': 'ISO-8859-10 Nordic',
      'iso-8859-13': 'ISO-8859-13 Baltic',
      'iso-8859-14': 'ISO-8859-14 Celtic',
      'iso-8859-15': 'ISO-8859-15 Western',
      'iso-8859-16': 'ISO-8859-16 South-Eastern European',
      'koi8-r': 'KOI8-R Russian',
      'koi8-u': 'KOI8-U Ukrainian',
      ibm866: 'DOS-866 Cyrillic',
      macintosh: 'Mac Roman Western',
      'x-mac-cyrillic': 'Mac Cyrillic',
      bytes: 'Bytes',
    },
    short: {
      'utf-8': 'UTF-8',
      'utf-16le': 'UTF-16 LE',
      'utf-16be': 'UTF-16 BE',
      'windows-1252': '1252',
      'windows-1250': '1250',
      'windows-1251': '1251',
      'windows-1253': '1253',
      'windows-1254': '1254',
      'windows-1255': '1255',
      'windows-1256': '1256',
      'windows-1257': '1257',
      'windows-1258': '1258',
      'windows-874': '874',
      'iso-8859-2': '8859-2',
      'iso-8859-3': '8859-3',
      'iso-8859-4': '8859-4',
      'iso-8859-5': '8859-5',
      'iso-8859-6': '8859-6',
      'iso-8859-7': '8859-7',
      'iso-8859-8': '8859-8',
      'iso-8859-8-i': '8859-8-I',
      'iso-8859-10': '8859-10',
      'iso-8859-13': '8859-13',
      'iso-8859-14': '8859-14',
      'iso-8859-15': '8859-15',
      'iso-8859-16': '8859-16',
      'koi8-r': 'KOI8-R',
      'koi8-u': 'KOI8-U',
      ibm866: '866',
      macintosh: 'Mac Roman',
      'x-mac-cyrillic': 'Mac Cyr',
      bytes: 'Bytes',
    },
  },
  textFile: {
    couldNotRead: (file: string, reason: Sentence) =>
      sentence`Couldn't read ${namedFile(file)}. ${reason}`,
  },
  editor: {
    recovered: (file: string) =>
      sentence`The changes to ${namedFile(file)} that were not saved when the app last ended were brought back.`,
    tooLarge: (file: string) =>
      sentence`${namedFile(file)} is over 50 MB, too large to edit.`,
    binary: (file: string) =>
      sentence`${namedFile(file)} holds binary data, so it can't be edited as text.`,
    folder: (item: string) =>
      sentence`${namedItem(item, 'folder')} is a folder.`,
    asAdministrator: (item: string) =>
      sentence`${namedItem(item)} is in a folder read as administrator, where files can't be edited yet.`,
    notSavedToView: (file: string) =>
      sentence`${namedFile(file)} isn't saved yet, so there is nothing of it on disk to view.`,
    viewedCopy: (item: string) =>
      sentence`${namedItem(item)} is a copy taken out of an archive or a commit to view it, so it can't be edited.`,
    couldNotSave: (file: string, reason: Sentence) =>
      sentence`Couldn't save ${namedFile(file)}. ${reason}`,
    noRoom: (file: string) =>
      sentence`Couldn't save ${namedFile(file)}, as its drive hasn't room for it.`,
    keptBeside: (file: string, beside: string) =>
      sentence`Couldn't save ${namedFile(file)} in its place, so what was saved is kept beside it in ${namedFile(beside)}.`,
    unencodable: (
      file: string,
      encoding: string,
      characters: readonly string[],
    ) =>
      sentence`Couldn't save ${namedFile(file)}, as ${encoding} has no ${namesBetween(characters, ', ')}.`,
    keptUnsaved: (file: string, encoding: string, keptIn: string) =>
      sentence`Couldn't save ${namedFile(file)} in ${encoding}, as it holds bytes ${keptIn} couldn't read, which are kept as they were only in ${keptIn}.`,
    readOnly: (file: string) =>
      sentence`${namedFile(file)} is open read-only, so it isn't saved.`,
    changedOutside: (file: string) =>
      sentence`${namedFile(file)} changed on disk while edited here. Saving it writes over those changes.`,
    goneOutside: (file: string) =>
      sentence`${namedFile(file)} isn't on disk anymore. Its text is kept here until it is saved, its tab is closed or another file takes its place.`,
    changedTitle: 'Changed on Disk',
    saveOver: 'Save Over It',
    readAgain: 'Read Again',
    askedInTab: (file: string) =>
      sentence`${namedFile(file)} isn't saved: its tab asks what to do.`,
    column: (column: number) => `Col ${column}`,
    cursors: (cursors: number) => `${cursors} cursors`,
    selected: (characters: number) =>
      characters === 1
        ? '1 character selected'
        : `${characters.toLocaleString()} characters selected`,
    goToLineTitle: 'Go To Line',
    lineNumber: (lines: number) => `Line, 1 to ${lines}`,
    goToLine: 'Go',
    noSuchLine: (lines: number) => `Type a line from 1 to ${lines}.`,
    replacePlaceholder: 'Replace with…',
    replaceOne: 'Replace',
    replaceAll: 'Replace All',
    readEncodingTitle: 'Encoding to read in',
    writeEncodingTitle: 'Encoding to write in',
    readLabel: (encoding: string) => `${encoding} (read)`,
    writeLabel: (encoding: string) => `${encoding} (write)`,
    withBom: (encoding: string) => `${encoding} with BOM`,
    shortWithBom: (encoding: string) => `${encoding} BOM`,
    newLinesEndIn: 'Line ending rules (first one applies):',
    withoutLineBreak:
      'Line ending rules with no line break yet (first one applies):',
    readIn: 'Encoding rules to read in (first one applies):',
    writtenIn: 'Encoding rules to write in (first one applies):',
    endingOfLines: (ending: string) =>
      `${ending}, as most lines of the file end`,
    noLineBreak: 'The file has no line break yet',
    endingFromEditorConfig: (ending: string, file: string) =>
      sentence`${ending}, from ${named('end_of_line')} in ${namedFile(file)}`,
    endingNotInEditorConfig: sentence`No .editorconfig sets ${named('end_of_line')}`,
    endingFromGitAttribute: (ending: string) =>
      sentence`${ending}, from the ${named('eol')} attribute of git`,
    endingFromGitConfig: (ending: string, key: string) =>
      sentence`${ending}, from ${named(key)} of git`,
    endingNotInGit: sentence`Git sets no ${named('eol')} attribute, ${named('core.autocrlf')} or ${named('core.eol')}`,
    endingFromExtension: (ending: string, extension: string) =>
      sentence`${ending}, from ${named('tools.editor.files')} for ${named(`.${extension}`)} in the settings`,
    endingNotForExtension: (extension: string) =>
      extension === ''
        ? sentence`${named('tools.editor.files')} in the settings sets nothing for files without an extension`
        : sentence`${named('tools.editor.files')} in the settings sets nothing for ${named(`.${extension}`)}`,
    endingFromSettings: (ending: string) =>
      sentence`${ending}, from ${named('tools.editor.endOfLine')} in the settings`,
    chosenEncoding: (encoding: string) => `${encoding}, chosen for this file`,
    notChosen: 'No encoding chosen for this file',
    fromByteOrderMark: (encoding: string) =>
      `${encoding}, from its byte order mark`,
    noByteOrderMark: 'No byte order mark',
    looksUtf16: (encoding: string) =>
      `${encoding}, as its bytes look like UTF-16`,
    notUtf16: "Its bytes don't look like UTF-16",
    isUtf8: 'UTF-8, as its bytes are UTF-8',
    notUtf8: "Its bytes aren't UTF-8",
    systemCodePage: (encoding: string) =>
      `${encoding}, the code page of the system`,
    charsetFromEditorConfig: (encoding: string, file: string) =>
      sentence`${encoding}, from ${named('charset')} in ${namedFile(file)}`,
    charsetNotInEditorConfig: sentence`No .editorconfig sets ${named('charset')}`,
    charsetFromSettings: (encoding: string) =>
      sentence`${encoding}, from ${named('tools.editor.charset')} in the settings`,
    reopenTitle: 'Reopen',
    reopenAsked:
      'Reopening the file in another encoding drops the changes made here.',
    reopen: 'Reopen',
    endingNames: { lf: 'LF', crlf: 'CRLF', cr: 'CR' },
    mixed: 'Mixed',
    convertTo: (ending: string) => `Convert all line endings to ${ending}`,
    endingCounts: (counts: readonly string[], newLines: string) =>
      `${counts.join(', ')}; new lines end in ${newLines}`,
    linesEndingIn: (lines: number, ending: string) =>
      `${lines} ${lines === 1 ? 'line ends' : 'lines end'} in ${ending}`,
    overwriteTitle: 'Read-Only File',
    overwriteLines: (file: string): Line[] => [namedFile(file)],
    overwrite: 'Save Anyway',
    unsaved: 'Unsaved changes',
    readOnlyMark: 'Read-only',
  },
  canvas: {
    gridFace: 'Grid',
    showGrid: 'Show Grid',
    nodesCounted: (count: number) =>
      count === 1 ? '1 node' : `${count.toLocaleString('en-US')} nodes`,
    edgesCounted: (count: number) =>
      count === 1 ? '1 edge' : `${count.toLocaleString('en-US')} edges`,
    fileMenu: 'File',
    linkMenu: 'Link',
    copyUrl: 'Copy URL',
    nodeKinds: { file: 'File node', link: 'Link node' },
    color: 'Color',
    noColor: 'None',
    colors: ['Red', 'Orange', 'Yellow', 'Green', 'Cyan', 'Purple'],
    toFront: 'Bring to Front',
    toBack: 'Send to Back',
    customColor: 'Custom…',
    customColorTitle: 'Color',
    customColorLabel: 'Color, as # and three or six hex digits',
    customColorConfirm: 'Color',
    notAColor: sentence`A color is # and three or six hex digits, as #36F or #3366FF.`,
    couldNotSave: (file: string, reason: Sentence) =>
      sentence`Couldn't save ${namedFile(file)}. ${reason}`,
    readOnly: (file: string) =>
      sentence`${namedFile(file)} is read-only, so it isn't saved.`,
    tooLarge: (file: string) =>
      sentence`${namedFile(file)} is over 50 MB, too large to draw.`,
    notJson: (file: string) =>
      sentence`${namedFile(file)} isn't JSON, so it can't be drawn as a canvas.`,
    goneOutside: (file: string) =>
      sentence`${namedFile(file)} isn't on disk anymore. Its canvas is kept here until it is saved, its tab is closed or another file takes its place.`,
    notUtf8: (file: string) =>
      sentence`${namedFile(file)} isn't in UTF-8, as a canvas is, so saving it would lose some of its characters. Save it in UTF-8 in the editor first.`,
    notBoard: (file: string) =>
      sentence`${namedFile(file)} isn't JSON Canvas, as it holds no object with lists of nodes and edges.`,
    outsideVault: (files: readonly string[], folder: string) =>
      files.length === 1
        ? sentence`${namedFile(files[0] ?? '')} isn't in ${namedFolder(folder)}, the folder the files of the canvas are read from, so it isn't placed.`
        : sentence`${files.length.toLocaleString()} files aren't in ${namedFolder(folder)}, the folder the files of the canvas are read from, so they aren't placed.`,
    skipped: (file: string, count: number) =>
      count === 1
        ? sentence`One node or edge of ${namedFile(file)} isn't drawn, as it isn't JSON Canvas.`
        : sentence`${count.toLocaleString()} nodes and edges of ${namedFile(file)} aren't drawn, as they aren't JSON Canvas.`,
  },
  indentation: {
    title: 'Indentation and tab width',
    spaces: (count: number) => `Spaces: ${count}`,
    tabSize: (columns: number) => `Tab Size: ${columns}`,
    indentHeading: 'Indentation rules for typing (first one applies):',
    tabUnit: 'A tab',
    spacesUnit: (count: number) =>
      count === 1 ? '1 space' : `${count} spaces`,
    fromEditorConfig: (unit: string, key: string, file: string) =>
      sentence`${unit}, from ${named(key)} in ${namedFile(file)}`,
    notInEditorConfig: sentence`No .editorconfig sets ${named('indent_style')} or ${named('indent_size')}`,
    fromTabbedLines: 'A tab, as most indented lines of the file start with one',
    fromSpacedLines: (unit: string) =>
      `${unit}, as the lines of the file are most often indented by`,
    noIndentedLines: 'The file has no indented lines to go by',
    fromIndentSettings: (unit: string, key: string) =>
      sentence`${unit}, from ${named(key)} in the settings`,
    drawnHeading: 'Tab width rules for drawing (first one applies):',
    columns: (count: number) => (count === 1 ? '1 column' : `${count} columns`),
    widthFromEditorConfig: (columns: string, key: string, file: string) =>
      sentence`${columns}, from ${named(key)} in ${namedFile(file)}`,
    widthNotInEditorConfig: sentence`No .editorconfig sets ${named('tab_width')} or ${named('indent_size')}`,
    widthFromSettings: (columns: string) =>
      sentence`${columns}, from ${named('text.tabSize')} in the settings`,
  },
  pdf: {
    page: (page: number) => `Page ${page}`,
    couldNotOpen: (reason: string) => `Couldn't show the PDF. ${reason}`,
    needsPassword:
      "This PDF is locked with a password, which the app doesn't ask for yet.",
    invalid: 'The file is not a PDF, or it is damaged.',
    partUnread:
      "Part of the file couldn't be read. It may have changed or been removed.",
  },
  find: {
    placeholder: 'Search…',
    unsearched: (count: number) =>
      `Large files not shown yet are not searched: ${count}`,
    previous: 'Previous Match',
    next: 'Next Match',
    noResults: 'No matches',
    matchCase: 'Match Case',
    wholeWord: 'Whole Word',
    regexTitle: 'Use Regular Expression',
    caseGlyph: 'Aa',
    wordGlyph: 'W',
    regexGlyph: '.*',
    badPattern: 'Not a valid pattern',
    tooSlow:
      'The regular expression took too long on a line, so the search stopped there.',
    noRegexInPdf: "A PDF can't be searched by a regular expression.",
    searching: 'Searching…',
    count: (current: number, matches: number, capped: boolean) =>
      `${current} of ${matches}${capped ? '+' : ''}`,
  },
  messages: {
    dismiss: 'Dismiss',
    quitEndsRecording:
      'The screen is being recorded, and quitting ends the recording and saves it.',
    quitWaitsForGit:
      'Git is still switching to a branch or moving one, and quitting waits for it to finish.',
    inTab: (tab: string, message: Sentence) => sentence`${tab}: ${message}`,
    settingsProblem: (problem: Sentence) => sentence`Settings: ${problem}`,
    couldNotOpen: (folder: string, reason: Sentence) =>
      sentence`Couldn't open ${namedFolder(folder)}. ${reason}`,
    notInRepository: (folder: string) =>
      sentence`${namedFolder(folder)} is not in a git repository`,
    unreachable: "The folder isn't there, or can't be reached.",
    alreadyRepository: (folder: string) =>
      sentence`${namedFolder(folder)} is a git repository already, so it was opened`,
    couldNotInit: (folder: string, reason: Sentence) =>
      sentence`Couldn't init a repository in ${namedFolder(folder)}. ${reason}`,
    cloned: (url: string, target: string) =>
      sentence`Cloned ${named(url)} into ${namedFolder(target)}`,
    couldNotClone: (url: string, reason: Sentence) =>
      sentence`Couldn't clone ${named(url)}. ${reason}`,
    noToolOpens: (folder: string) =>
      sentence`${namedFolder(folder)} can't be opened`,
    noFolder: (tool: string) => `${tool} doesn't know which folder it's in`,
    notRepository: (root: string) =>
      sentence`${namedFolder(root)} is not a git repository`,
    compareTab: (old: string, changed: string) => `${old} → ${changed}`,
    compareTooLarge: (megabytes: number) =>
      `Files over ${megabytes} MB together are not compared.`,
    couldNotCompare: (old: string, changed: string, reason: Sentence) =>
      sentence`Couldn't compare ${namedFile(old)} with ${namedFile(changed)}. ${reason}`,
    couldNotWatch: (root: string) =>
      sentence`Couldn't watch ${namedFolder(root)}, so changes made outside ${brand.name} won't show until it is opened again`,
    couldNotCheckOut: (name: string, reason: Sentence, isCommit = false) =>
      sentence`Couldn't check out ${isCommit ? hashed(name) : named(name)}. ${reason}`,
    branchTracksAnother: (
      local: string,
      remote: string,
      upstream: string | undefined,
    ) =>
      upstream === undefined
        ? sentence`Didn't check out ${named(remote)}, as the branch ${named(local)} of its name tracks no remote branch`
        : sentence`Didn't check out ${named(remote)}, as the branch ${named(local)} of its name tracks ${named(upstream)}`,
    branchAlikeButCase: (local: string, remote: string, alike: string) =>
      sentence`Made no branch ${named(local)} of ${named(remote)}, as the branch ${named(alike)} differs from it only by case, which this repository can't tell apart`,
    noRefToCheckOut: (name: string) =>
      sentence`${named(name)} doesn't exist, so it wasn't checked out`,
    leftBehind: (count: number, hashes: readonly string[], more: number) =>
      sentence`Left ${count === 1 ? '1 commit' : `${count} commits`} behind on no branch or tag: ${hashesBetween(hashes, ' ')}${more > 0 ? ` and ${more} more` : ''}`,
    diverged: (local: string, remote: string) =>
      sentence`Switched to ${named(local)}, which has diverged from ${named(remote)}, so it couldn't be fast-forwarded`,
    couldNotFastForward: (local: string, remote: string, reason: Sentence) =>
      sentence`Switched to ${named(local)}, but couldn't fast-forward it to ${named(remote)}. ${reason}`,
    couldNotFetch: (reason: Sentence) => sentence`Couldn't fetch. ${reason}`,
    upToDateWith: (local: string, upstream: string) =>
      sentence`${named(local)} is up to date with ${named(upstream)}`,
    aheadOf: (local: string, upstream: string) =>
      sentence`${named(local)} is ahead of ${named(upstream)}, with nothing to pull`,
    cannotFastForward: (local: string, upstream: string) =>
      sentence`${named(local)} has diverged from ${named(upstream)}, so it can't be fast-forwarded`,
    pullConflicts: (local: string, upstream: string) =>
      sentence`Merging ${named(upstream)} into ${named(local)} stopped with conflicts. Resolve them and commit, or abort the merge.`,
    pullRebaseConflicts: (local: string, upstream: string) =>
      sentence`Rebasing ${named(local)} onto ${named(upstream)} stopped with conflicts. Resolve them and continue, or abort the rebase.`,
    pullAutostashConflicts: (local: string, upstream: string) =>
      sentence`Rebased ${named(local)} onto ${named(upstream)}, but reapplying your stashed changes hit conflicts`,
    rebaseAutostashConflicts:
      'Rebase finished, but reapplying your stashed changes hit conflicts',
    operationNextConflicts: (kind: StepOperationName) =>
      byStepOperation(kind, {
        rebase:
          'Rebase stopped with conflicts on the next commit. Resolve them and continue, or abort the rebase.',
        'cherry-pick':
          'Cherry-pick stopped with conflicts on the next commit. Resolve them and continue, or abort.',
        revert:
          'Revert stopped with conflicts on the next commit. Resolve them and continue, or abort.',
      }),
    operationInProgress: (kind: OperationName) =>
      byOperation(kind, {
        merge: 'Finish or abort the merge in progress first',
        rebase: 'Finish or abort the rebase in progress first',
        'cherry-pick': 'Finish or abort the cherry-pick in progress first',
        revert: 'Finish or abort the revert in progress first',
      }),
    resolveConflictsBeforePull:
      'Resolve conflicts in the working tree before pulling',
    pullNeedsCheckout: (branch: string) =>
      sentence`Check out ${named(branch)} to merge or rebase it`,
    cannotContinueWithConflicts: (kind: StepOperationName) =>
      byStepOperation(kind, {
        rebase: 'Resolve all conflicts before continuing the rebase',
        'cherry-pick':
          'Resolve all conflicts before continuing the cherry-pick',
        revert: 'Resolve all conflicts before continuing the revert',
      }),
    couldNotFinishOperation: (
      kind: OperationName,
      step: 'continue' | 'skip' | 'abort',
      reason: Sentence,
    ) =>
      byOperation(kind, {
        merge: {
          continue: sentence`Couldn't continue the merge. ${reason}`,
          skip: sentence`Couldn't skip the merge commit. ${reason}`,
          abort: sentence`Couldn't abort the merge. ${reason}`,
        },
        rebase: {
          continue: sentence`Couldn't continue the rebase. ${reason}`,
          skip: sentence`Couldn't skip the rebase commit. ${reason}`,
          abort: sentence`Couldn't abort the rebase. ${reason}`,
        },
        'cherry-pick': {
          continue: sentence`Couldn't continue the cherry-pick. ${reason}`,
          skip: sentence`Couldn't skip the cherry-pick commit. ${reason}`,
          abort: sentence`Couldn't abort the cherry-pick. ${reason}`,
        },
        revert: {
          continue: sentence`Couldn't continue the revert. ${reason}`,
          skip: sentence`Couldn't skip the revert commit. ${reason}`,
          abort: sentence`Couldn't abort the revert. ${reason}`,
        },
      })[step],
    couldNotPull: (reason: Sentence) => sentence`Couldn't pull. ${reason}`,
    checkedOutElsewhere: (branch: string) =>
      sentence`${named(branch)} is checked out in another worktree, so pull it there`,
    branchInUse: (branch: string) =>
      sentence`${named(branch)} is checked out, or being rebased or bisected, in a worktree, so it wasn't pulled`,
    pushed: (local: string, upstream: string) =>
      sentence`Pushed ${named(local)} to ${named(upstream)}`,
    forcePushed: (local: string, upstream: string) =>
      sentence`Force-pushed ${named(local)} to ${named(upstream)}`,
    published: (local: string, upstream: string) =>
      sentence`Published ${named(local)} as ${named(upstream)}`,
    noMatchingRemote: (remote: string) =>
      sentence`There is no remote named ${named(remote)}`,
    noExpectedCommit: (local: string, upstream: string) =>
      sentence`Fetch ${named(upstream)} first before force-pushing ${named(local)} with lease`,
    behind: (local: string, upstream: string) =>
      sentence`${named(local)} is behind ${named(upstream)}, with nothing to push`,
    cannotPushDiverged: (local: string, upstream: string) =>
      sentence`${named(local)} has diverged from ${named(upstream)}, so pushing it would drop commits there`,
    remoteMovedOn: (local: string, upstream: string) =>
      sentence`${named(upstream)} has new commits on the remote that ${named(local)} lacks, so it wasn't pushed`,
    noRemote: (local: string) =>
      sentence`${named(local)} has no upstream, and there's no remote to push it to`,
    severalRemotes: (local: string) =>
      sentence`${named(local)} has no upstream, and with several remotes, it's unclear which to push it to`,
    localUpstream: (local: string, upstream: string) =>
      sentence`${named(local)} tracks the local branch ${named(upstream)}, so it has no remote to push to`,
    upstreamOtherName: (local: string, upstream: string) =>
      sentence`${named(local)} tracks ${named(upstream)}, which has another name, so it wasn't pushed, as ${named('git push')} wouldn't push it either`,
    pushesNothing: (local: string) =>
      sentence`With your push settings, ${named('git push')} wouldn't push ${named(local)}, so it wasn't pushed either`,
    couldNotPush: (reason: Sentence) => sentence`Couldn't push. ${reason}`,
    couldNotStage: (reason: Sentence) => sentence`Couldn't stage. ${reason}`,
    couldNotUnstage: (reason: Sentence) =>
      sentence`Couldn't unstage. ${reason}`,
    couldNotDiscard: (reason: Sentence) =>
      sentence`Couldn't discard. ${reason}`,
    couldNotCommit: (reason: Sentence) => sentence`Couldn't commit. ${reason}`,
    fileChangedBeforeStaging: (path: string) =>
      sentence`${namedFile(path)} changed before those lines were staged`,
    fileChangedBeforeUnstaging: (path: string) =>
      sentence`${namedFile(path)} changed before those lines were unstaged`,
    fileChangedBeforeDiscarding: (path: string) =>
      sentence`${namedFile(path)} changed before those lines were discarded`,
    linesChangedWithWhitespace: (path: string) =>
      sentence`Show whitespace changes to match those lines in ${namedFile(path)}`,
    tagAlreadyOnRemote: (tag: string, remote: string) =>
      sentence`${named(tag)} is already on ${named(remote)}`,
    pushedTag: (tag: string, remote: string) =>
      sentence`Pushed tag ${named(tag)} to ${named(remote)}`,
    tagElsewhere: (tag: string, remote: string) =>
      sentence`${named(remote)} already has a tag ${named(tag)} on another commit, so it wasn't pushed`,
    noTagRemote: (tag: string, branch: string | undefined) =>
      branch === undefined
        ? sentence`With several remotes, and no branch checked out, it's unclear where to push ${named(tag)}`
        : sentence`With several remotes, and ${named(branch)} tracking none of them, it's unclear where to push ${named(tag)}`,
    couldNotCreateBranch: (name: string, reason: Sentence) =>
      sentence`Couldn't create branch ${named(name)}. ${reason}`,
    couldNotRenameBranch: (name: string, reason: Sentence) =>
      sentence`Couldn't rename branch ${named(name)}. ${reason}`,
    couldNotDeleteBranch: (name: string, reason: Sentence) =>
      sentence`Couldn't delete branch ${named(name)}. ${reason}`,
    couldNotDeleteRemoteBranch: (
      name: string,
      remote: string,
      reason: Sentence,
    ) =>
      sentence`Couldn't delete ${named(name)} on ${named(remote)}. ${reason}`,
    couldNotCreateTag: (name: string, reason: Sentence) =>
      sentence`Couldn't create tag ${named(name)}. ${reason}`,
    couldNotDeleteTag: (name: string, reason: Sentence) =>
      sentence`Couldn't delete tag ${named(name)}. ${reason}`,
    couldNotDeleteRemoteTag: (name: string, remote: string, reason: Sentence) =>
      sentence`Couldn't delete tag ${named(name)} on ${named(remote)}. ${reason}`,
    branchMissing: (name: string) =>
      sentence`Branch ${named(name)} doesn't exist anymore`,
    cannotDeleteCheckedOut: (name: string) =>
      sentence`${named(name)} is checked out, so it can't be deleted`,
    cannotDeleteInWorktree: (name: string) =>
      sentence`${named(name)} is checked out in another worktree, so it can't be deleted`,
    branchNotMerged: (name: string) =>
      sentence`${named(name)} has unmerged commits, so it wasn't deleted`,
    deletedRemoteBranch: (name: string, remote: string) =>
      sentence`Deleted branch ${named(name)} from ${named(remote)}`,
    deletedRemoteTag: (name: string, remote: string) =>
      sentence`Deleted tag ${named(name)} from ${named(remote)}`,
    couldNotStash: (reason: Sentence) =>
      sentence`Couldn't stash changes. ${reason}`,
    couldNotApplyStash: (name: string, reason: Sentence) =>
      sentence`Couldn't apply ${named(name)}. ${reason}`,
    couldNotPopStash: (name: string, reason: Sentence) =>
      sentence`Couldn't pop ${named(name)}. ${reason}`,
    couldNotDropStash: (name: string, reason: Sentence) =>
      sentence`Couldn't drop ${named(name)}. ${reason}`,
    couldNotBranchFromStash: (name: string, reason: Sentence) =>
      sentence`Couldn't create branch ${named(name)} from stash. ${reason}`,
    stashMissing: (name: string) =>
      sentence`${named(name)} doesn't exist anymore`,
    resolveConflictsBeforeStash:
      'Resolve conflicts in the working tree before applying a stash',
    stashApplyConflicts: (name: string) =>
      sentence`Applying ${named(name)} stopped with conflicts.`,
    stashPopConflicts: (name: string) =>
      sentence`Applying ${named(name)} stopped with conflicts. The stash was kept.`,
    stashedAndSwitched: (ref: Value, stash: string) =>
      sentence`Stashed changes in ${named(stash)} and switched to ${ref}`,
    stashCarryConflicts: (ref: Value, stash: string) =>
      sentence`Switched to ${ref}, but reapplying ${named(stash)} hit conflicts. The stash was kept.`,
    stashCarryKept: (ref: Value, stash: string, reason: Sentence) =>
      sentence`Switched to ${ref}, but couldn't reapply ${named(stash)}, so it was kept. ${reason}`,
    stashRollbackKept: (stash: string) =>
      sentence`Your stashed changes were kept in ${named(stash)}`,
    noHeadCommit: 'Make an initial commit first',
    resolveConflictsFirst: 'Resolve conflicts in the working tree first',
    noRefForOperation: (name: string) =>
      sentence`${named(name)} doesn't exist anymore`,
    alreadyUpToDate: (ref: Value) => sentence`Already up to date with ${ref}`,
    squashedChanges: (ref: Value) =>
      sentence`Squashed ${ref} into staged changes. Commit when ready.`,
    mergeConflicts: (ref: Value) =>
      sentence`Merging ${ref} stopped with conflicts. Resolve them and commit, or abort the merge.`,
    squashConflicts: (ref: Value) =>
      sentence`Squashing ${ref} stopped with conflicts. Resolve them and commit.`,
    couldNotMerge: (ref: Value, reason: Sentence) =>
      sentence`Couldn't merge ${ref}. ${reason}`,
    rebaseConflicts: (ref: Value) =>
      sentence`Rebasing onto ${ref} stopped with conflicts. Resolve them and continue, or abort the rebase.`,
    rebaseOntoAutostashConflicts: (ref: Value) =>
      sentence`Rebased onto ${ref}, but reapplying your stashed changes hit conflicts`,
    couldNotRebase: (ref: Value, reason: Sentence) =>
      sentence`Couldn't rebase onto ${ref}. ${reason}`,
    cherryPickConflicts: (ref: Value) =>
      sentence`Cherry-picking ${ref} stopped with conflicts. Resolve them and continue, or abort.`,
    couldNotCherryPick: (ref: Value, reason: Sentence) =>
      sentence`Couldn't cherry-pick ${ref}. ${reason}`,
    revertConflicts: (ref: Value) =>
      sentence`Reverting ${ref} stopped with conflicts. Resolve them and continue, or abort.`,
    couldNotRevert: (ref: Value, reason: Sentence) =>
      sentence`Couldn't revert ${ref}. ${reason}`,
    couldNotReset: (ref: Value, reason: Sentence) =>
      sentence`Couldn't reset to ${ref}. ${reason}`,
    couldNotResolveConflict: (file: string, reason: Sentence) =>
      sentence`Couldn't resolve conflict in ${namedFile(file)}. ${reason}`,
    cannotResolveSubmodule: (file: string) =>
      sentence`${namedFile(file)} is a submodule, so ours and theirs can't be applied automatically`,
    worktreeMissing: 'This worktree no longer exists',
    cannotRemoveMainWorktree: "The main worktree can't be removed",
    cannotRemoveLastWorktree:
      "The last worktree of a bare repository can't be removed",
    worktreeDirtyNotRemoved: (name: string) =>
      sentence`${named(name)} has modified or untracked files, so it wasn't removed`,
    worktreeBranchInUse: (name: string) =>
      sentence`${named(name)} is already checked out in another worktree`,
    worktreeLocked: (name: string, reason?: string) =>
      reason !== undefined && reason !== ''
        ? sentence`${named(name)} is locked: ${reason}`
        : sentence`${named(name)} is locked, so it wasn't removed`,
    couldNotAddWorktree: (folder: string, reason: Sentence) =>
      sentence`Couldn't add worktree in ${namedFolder(folder)}. ${reason}`,
    couldNotRemoveWorktree: (name: string, reason: Sentence) =>
      sentence`Couldn't remove worktree ${named(name)}. ${reason}`,
    upToDate: (version: string) => `${brand.name} ${version} is up to date`,
    downloadingUpdate: (version: string) =>
      `Downloading ${brand.name} ${version}`,
    updateReady: (version: string) =>
      `${brand.name} ${version} is downloaded. Restart from the ${brand.name} icon at the top left to update now, or it updates when you quit.`,
    updateAvailable: (version: string) =>
      `${brand.name} ${version} is out. Download it from the ${brand.name} icon at the top left.`,
    couldNotCheckForUpdates: (reason: string) =>
      `Couldn't check for updates. ${reason}`,
    couldNotDownloadUpdate: (version: string, reason: string) =>
      `Couldn't download ${brand.name} ${version}. ${reason}`,
    couldNotInstallUpdate: (version: string, reason: string) =>
      `Couldn't install ${brand.name} ${version}. ${reason}`,
    offerCommand: sentence`Type ${named(brand.command)} in a terminal to open the repository of the folder you are in. Install it from the ${brand.name} icon at the top left.`,
    commandInstalled: (file: string) =>
      sentence`Installed ${named(brand.command)} as ${namedFile(file)}. Type ${named(brand.command)} in a terminal to open the repository of the folder you are in.`,
    commandOffPath: (file: string, folder: string) =>
      sentence`Installed ${named(brand.command)} as ${namedFile(file)}, but ${namedFolder(folder)} is not on your PATH, so add it there to type ${named(brand.command)} in a terminal`,
    commandAlreadyInstalled: (file: string) =>
      sentence`${named(brand.command)} is already installed as ${namedFile(file)}`,
    commandTaken: (file: string) =>
      sentence`${namedFile(file)} is not from ${brand.name}, so ${named(brand.command)} was not installed there`,
    commandNotMoved: sentence`Move ${brand.name} into the Applications folder and start it from there to install ${named(brand.command)}, as macOS runs it from a temporary copy now`,
    couldNotInstallCommand: (reason: Sentence) =>
      sentence`Couldn't install ${named(brand.command)}. ${reason}`,
    cannotUpdate: `Only a copy of ${brand.name} set up by its installer can update itself`,
    detachedUpstream:
      'The checked-out commit is on no branch, so it has no upstream',
    noUpstream: (branch: string) => sentence`${named(branch)} has no upstream`,
    upstreamGone: (upstream: string, branch: string) =>
      sentence`${named(upstream)}, the upstream of ${named(branch)}, doesn't exist anymore`,
    upstreamHidden: (upstream: string) =>
      sentence`${named(upstream)} is not in the history while Solo shows only that of the checked-out commit`,
  },
  state: {
    unreadable: (reason: string) =>
      `The saved state could not be read, so changes to it are kept until it can be: ${reason}`,
    putAside: (copy: string) =>
      sentence`The saved state was broken, so it was put aside as ${namedFile(copy)} and starts afresh`,
    notPutAside: (reason: string) =>
      `The saved state was broken and could not be put aside, so it starts afresh: ${reason}`,
  },
  settings: {
    notObject: 'The user settings are not a JSON object',
    unreadable: (reason: string) =>
      `The user settings could not be read: ${reason}`,
    invalid: (reason: string) =>
      `The user settings are not valid JSON: ${reason}`,
    unknown: (name: string) => sentence`Unknown setting ${named(name)}`,
    missing: (name: string) => sentence`Missing setting ${named(name)}`,
    wrongListKept: (name: string) =>
      sentence`${named(name)} in the settings file has an item that is wrong, so a change here would drop the whole list. Correct the item in the file, or remove the list.`,
    shouldBe: {
      boolean: (name: string) => sentence`${named(name)} should be a boolean`,
      number: (name: string) => sentence`${named(name)} should be a number`,
      string: (name: string) => sentence`${named(name)} should be a string`,
      object: (name: string) => sentence`${named(name)} should be an object`,
      list: (name: string) => sentence`${named(name)} should be a list`,
    },
    shouldBeListOf: {
      boolean: (name: string) =>
        sentence`${named(name)} should be a list of booleans`,
      number: (name: string) =>
        sentence`${named(name)} should be a list of numbers`,
      string: (name: string) =>
        sentence`${named(name)} should be a list of strings`,
      object: (name: string) =>
        sentence`${named(name)} should be a list of objects`,
    },
    notCssValue: (name: string) =>
      sentence`${named(name)} should be a value CSS takes, its brackets and quotes closed, with no ${namesBetween([';', '{', '}', '\\', '/*'], ' ')} or control character`,
    shouldBeOneOf: (name: string, choices: readonly string[]) =>
      sentence`${named(name)} should be ${namesBetween(choices, ' or ')}`,
    shouldBeBetween: (name: string, min: number, max: number) =>
      sentence`${named(name)} should be between ${String(min)} and ${String(max)}`,
    shouldBeAtLeast: (name: string, min: number) =>
      sentence`${named(name)} should be at least ${String(min)}`,
    shouldBeWholeNumber: (name: string) =>
      sentence`${named(name)} should be a whole number`,
    shouldBeFullFolder: (name: string) =>
      sentence`${named(name)} should be the whole path of a folder, or one starting with ~`,
    notValid: (name: string) => sentence`${named(name)} is not valid`,
    shouldBeSize: (name: string) =>
      sentence`${named(name)} should be a size with its unit, as ${named('12px')}`,
    shouldBePercentage: (name: string) =>
      sentence`${named(name)} should be a percentage, as ${named('20%')}`,
    shouldBeColor: (name: string) =>
      sentence`${named(name)} should be a color, as ${named('#3b82f6')} or ${named('rgb(59 130 246)')}`,
    shouldBeShortcut: (name: string) =>
      sentence`${named(name)} should be a shortcut, as ${named('Ctrl+Shift+S')}`,
    shouldBeWindowSize: (name: string, min: number, max: number) =>
      sentence`${named(name)} should be width×height between ${String(min)} and ${String(max)}, as ${named('1280x720')}`,
    fileColorTwice: (extension: string, first: number, again: number) =>
      sentence`${named(`tools.commander.fileColors[${again}]`)} lists ${named(extension)}, which ${named(`tools.commander.fileColors[${first}]`)} lists already, so the earlier one colors it`,
    fileColorLanguagesTwice: (first: number, again: number) =>
      sentence`${named(`tools.commander.fileColors[${again}]`)} colors the languages, which ${named(`tools.commander.fileColors[${first}]`)} colors already, so the earlier one colors them`,
    fileColorExecutablesTwice: (first: number, again: number) =>
      sentence`${named(`tools.commander.fileColors[${again}]`)} colors the executables, which ${named(`tools.commander.fileColors[${first}]`)} colors already, so the earlier one colors them`,
    shouldBeListOrOneOf: (name: string, choices: readonly string[]) =>
      sentence`${named(name)} should be a list of strings or ${namesBetween(choices, ' or ')}`,
    fileColorEmpty: (group: number) =>
      sentence`${named(`tools.commander.fileColors[${group}].extensions`)} lists an empty extension, which colors nothing`,
  },
  errors: {
    storeOutsideProvider: (store: string) =>
      `The ${store} store was read outside the component that hands it out`,
    gitFailed: (command: string, said: string) =>
      `git ${command} failed: ${said}`,
    gitExited: (command: string, code: number | null) =>
      `git ${command} failed: it exited with code ${code}`,
    gitStoppedBy: (command: string, signal: string) =>
      `git ${command} failed: it was stopped by ${signal}`,
    gitOutputTooLarge: (command: string, megabytes: number) =>
      `git ${command} failed: it printed over ${megabytes} MB`,
    runningGitEnded: 'The git kept running stopped',
    runningGitTimedOut: 'The git kept running did not answer in time',
    runningGitOutOfStep: 'The git kept running answered for another request',
    gitStarterStopped: 'the thread that starts git stopped',
    commitReaderStopped: 'the thread that reads the history stopped',
    sizeWorkerStopped: 'the thread that counts the sizes of folders stopped',
    sizeWorkersClosed: 'the threads that count the sizes of folders are closed',
    searchWorkerStopped: 'the thread that searches folders stopped',
    searchWorkersClosed: 'the threads that search folders are closed',
    pushStalled: (seconds: number) =>
      `git push printed nothing for ${seconds} seconds, so it was stopped`,
    fetchStalled: (seconds: number) =>
      `git fetch printed nothing for ${seconds} seconds, so it was stopped`,
    cloneStalled: (seconds: number) =>
      `git clone printed nothing for ${seconds} seconds, so it was stopped`,
    outsideRepository: (path: string) => `${path} is outside the repository`,
    notInCommit: (path: string, hash: string) => `${path} is not in ${hash}`,
    notObject: (file: string) => `${file} is not a JSON object`,
    invalidSettings: (file: string) => `${file} has invalid default settings`,
    commandScriptMissing: (file: string) =>
      `The ${brand.command} of ${brand.name} is missing from ${file}`,
    notFound: 'Not found',
  },
  log: {
    started: (
      version: string,
      platform: string,
      arch: string,
      electron: string,
    ) =>
      `${brand.name} ${version} on ${platform} ${arch}, Electron ${electron}`,
    usingGit: (version: string, path: string) =>
      `Using git ${version} at ${path}`,
    settingsChanged: 'Settings changed, reloading',
    watchingSettingsFailed: 'Watching the settings failed',
    watchingBuildFailed: 'Watching the build failed',
    writingShellIntegrationFailed:
      'Writing the .zshenv that has zsh tell its folder failed, so zsh starts without it',
    rebuiltDefaultsFailed: 'Reading the rebuilt default settings failed',
    updater: (message: string) => `Updater: ${message}`,
    updateFailed: 'Updating failed',
    pageNotLoaded: 'The page did not finish loading',
    childGone: (kind: string, reason: string, exitCode: number) =>
      `The ${kind} process is gone (${reason}, exit code ${exitCode})`,
    windowClosed: (id: string) => `Window ${id} closed`,
    quitting: 'Quitting',
    threadsRaised: (raised: number, all: number, unthreaded: number) =>
      `Raised ${raised} of ${all} threads to quit, ${unthreaded} of them having no pthread to raise`,
    raisingThreadsFailed: (error: string) =>
      `Raising the threads to quit failed: ${error}`,
    networkServiceEndsAfterApp: (seconds: number) =>
      `The network service is ended ${seconds} s after the app, if it has not ended by then`,
    endingNetworkServiceFailed: (error: string) =>
      `Ending the network service after the app failed: ${error}`,
    stillQuitting: (
      seconds: number,
      windows: number,
      pages: string,
      resources: string,
    ) =>
      `Still quitting after ${seconds} s, with ${windows} windows and the pages ${pages || 'none'} open, and the event loop kept alive by ${resources || 'nothing'}`,
    quitUnreadable: (seconds: number, error: string) =>
      `Still quitting after ${seconds} s, but what is open could not be read: ${error}`,
    quitWithoutState: (code: number, error: string) =>
      `Quit with exit code ${code}, but what is open could not be read: ${error}`,
    quit: (code: number, windows: number, resources: string) =>
      `Quit with exit code ${code}, with ${windows} windows open, and the event loop kept alive by ${resources || 'nothing'}`,
    slowQuitFlush: (
      milliseconds: number,
      steps: readonly {
        readonly name: string;
        readonly milliseconds: number;
      }[],
    ) =>
      `Saving and stopping before quitting took ${milliseconds} ms: ${steps.map((step) => `${step.name} ${step.milliseconds} ms`).join(', ')}`,
    slowGitConfig: (folder: string, milliseconds: number, ended: boolean) =>
      ended
        ? `Reading whether git's own file system monitor is on in ${folder} took ${milliseconds} ms, every git of the folder waiting on it`
        : `Reading whether git's own file system monitor is on in ${folder} has taken ${milliseconds} ms so far, every git of the folder waiting on it`,
    slowGitStart: (
      command: string,
      folder: string,
      thread: number,
      milliseconds: number,
      ended: boolean,
    ) =>
      ended
        ? `Starting git ${command} in ${folder} on thread ${thread} took ${milliseconds} ms`
        : `Starting git ${command} in ${folder} on thread ${thread} has taken ${milliseconds} ms so far`,
    slowKeptGitTurn: (
      command: string,
      folder: string,
      milliseconds: number,
      ended: boolean,
    ) =>
      ended
        ? `A request to the git ${command} kept running in ${folder} waited ${milliseconds} ms for the requests before it`
        : `A request to the git ${command} kept running in ${folder} has waited ${milliseconds} ms so far for the requests before it`,
    slowKeptGitAnswer: (
      command: string,
      folder: string,
      milliseconds: number,
      ended: boolean,
    ) =>
      ended
        ? `The git ${command} kept running in ${folder} took ${milliseconds} ms to answer a request`
        : `The git ${command} kept running in ${folder} has taken ${milliseconds} ms so far to answer a request`,
    pageGone: (reason: string, exitCode: number) =>
      `The page's process is gone (${reason}, exit code ${exitCode}), loading the page again`,
    pageGoneAgain: (reason: string, exitCode: number) =>
      `The page's process is gone again (${reason}, exit code ${exitCode}) within a minute of loading the page again, so it is left blank`,
    webview: (message: string) => `Webview: ${message}`,
    layout: (
      width: number,
      height: number,
      ratio: number,
      body: number,
      bar: number,
      list: number,
    ) =>
      `layout: window ${width}x${height}, dpr ${ratio}, body ${body}, tab bar ${bar}, tab list ${list}`,
    handlingFailed: (type: string) => `Handling ${type} from the page failed`,
    refreshingFailed: 'Refreshing the tab failed',
    readingImageFailed: (path: string) => `Reading the image ${path} failed`,
    openingFailed: (folder: string) => `Opening ${folder} failed`,
    initialized: (folder: string) => `Initialized a repository in ${folder}`,
    initFailed: (folder: string) => `Initing a repository in ${folder} failed`,
    cloning: (url: string, target: string) => `Cloning ${url} into ${target}`,
    cloned: (url: string, target: string) => `Cloned ${url} into ${target}`,
    cloneFailed: (url: string) => `Cloning ${url} failed`,
    cloneStopped: (url: string) => `Stopped cloning ${url}`,
    removingCloneFailed: (target: string) =>
      `Removing what was cloned into ${target} failed`,
    openingAsked: (folders: string) =>
      `Asked from the command line to open ${folders}`,
    checkingCommandFailed: `Checking the ${brand.command} command failed`,
    installingCommandFailed: `Installing the ${brand.command} command failed`,
    pointedCommand: (file: string) => `Pointed ${file} at this AppImage`,
    pointingCommandFailed: `Pointing the ${brand.command} command at this AppImage failed`,
    pointedCommandAtUpdate: (file: string) =>
      `Pointed ${file} at the updated AppImage`,
    pointingCommandAtUpdateFailed: `Pointing the ${brand.command} command at the updated AppImage failed`,
    addingExplorerMenuFailed: `Adding Open in ${brand.name} to the Explorer menu failed`,
    openingAskedFailed:
      'Opening the folders asked for from the command line failed',
    tabOpen: (root: string) => `Tab ${root} is open`,
    showingTabFailed: (root: string) => `Showing tab ${root} failed`,
    tabShownAsLeft: (root: string) => `Tab ${root} is shown as it was left`,
    listingWorktreesFailed: (repository: string) =>
      `Listing the worktrees of ${repository} failed`,
    worktreesChanging: (repository: string) =>
      `Another git added or removed a worktree of ${repository} while the app listed them, so they are listed again`,
    savingFailed: 'Saving the state failed',
    preloading: (root: string) => `Preloading tab ${root}`,
    preloadingFailed: (root: string) => `Preloading tab ${root} failed`,
    watchingFailed: (root: string) => `Watching ${root} failed`,
    navigationFailed: 'Loading the navigation failed',
    recentHistoryFailed: 'Listing the newest commits first failed',
    refsKept: 'Refs changed, keeping the history',
    refsReloaded: 'Refs changed, reloading the history',
    refsExtended: (count: number) =>
      count === 1
        ? 'Refs changed, adding 1 new commit to the history'
        : `Refs changed, adding ${count} new commits to the history`,
    laidOut: (shown: number, total: number, milliseconds: number) =>
      `Graph of ${shown} of ${total} commits laid out in ${milliseconds} ms`,
    checkedOut: {
      branch: (name: string) => `Checked out branch ${name}`,
      tag: (name: string) => `Checked out tag ${name}`,
      commit: (hash: string) => `Checked out commit ${hash}`,
    },
    checkedOutNewBranch: (name: string, remote: string) =>
      `Checked out new branch ${name} tracking ${remote}`,
    checkoutFailed: {
      branch: (name: string) => `Checking out branch ${name} failed`,
      remote: (name: string) => `Checking out remote branch ${name} failed`,
      tag: (name: string) => `Checking out tag ${name} failed`,
      commit: (hash: string) => `Checking out commit ${hash} failed`,
    },
    listingLeftBehindFailed:
      'Listing the commits a checkout left behind failed',
    diverged: (local: string, remote: string) =>
      `${local} and ${remote} have diverged, not fast-forwarding`,
    notCheckedOut: (local: string) =>
      `${local} is no longer checked out, not fast-forwarding`,
    fastForwarded: (local: string, remote: string) =>
      `Fast-forwarded ${local} to ${remote}`,
    mergedUpstream: (local: string, remote: string) =>
      `Merged ${remote} into ${local}`,
    rebasedUpstream: (local: string, remote: string) =>
      `Rebased ${local} onto ${remote}`,
    operationFailed: (
      kind: OperationName,
      step: 'continue' | 'skip' | 'abort',
    ) => `Running git ${kind} --${step} failed`,
    fastForwardFailed: (local: string, remote: string) =>
      `Fast-forwarding ${local} to ${remote} failed`,
    fetched: 'Fetched every remote',
    fetchFailed: 'Fetching every remote failed',
    pullFailed: 'Pulling failed',
    pushFailed: 'Pushing failed',
    stageFailed: 'Staging failed',
    unstageFailed: 'Unstaging failed',
    discardFailed: 'Discarding failed',
    stageLinesFailed: (path: string) => `Staging lines of ${path} failed`,
    unstageLinesFailed: (path: string) => `Unstaging lines of ${path} failed`,
    discardLinesFailed: (path: string) => `Discarding lines of ${path} failed`,
    commitFailed: 'Committing failed',
    commitInfoFailed: 'Reading commit details failed',
    createdBranch: (name: string, commit: string) =>
      `Created branch ${name} at ${commit}`,
    createdAndCheckedOutBranch: (name: string, commit: string) =>
      `Created and checked out branch ${name} at ${commit}`,
    createBranchFailed: (name: string) => `Creating branch ${name} failed`,
    renamedBranch: (name: string, to: string) =>
      `Renamed branch ${name} to ${to}`,
    renameBranchFailed: (name: string) => `Renaming branch ${name} failed`,
    deletedBranch: (name: string) => `Deleted branch ${name}`,
    deleteBranchFailed: (name: string) => `Deleting branch ${name} failed`,
    deleteRemoteBranchFailed: (name: string, remote: string) =>
      `Deleting branch ${name} on ${remote} failed`,
    createdTag: (name: string, commit: string) =>
      `Created tag ${name} at ${commit}`,
    createTagFailed: (name: string) => `Creating tag ${name} failed`,
    deletedTag: (name: string) => `Deleted tag ${name}`,
    deleteTagFailed: (name: string) => `Deleting tag ${name} failed`,
    deleteRemoteTagFailed: (name: string, remote: string) =>
      `Deleting tag ${name} on ${remote} failed`,
    createdStash: 'Stashed working tree changes',
    createStashFailed: 'Stashing working tree changes failed',
    appliedStash: (name: string) => `Applied ${name}`,
    poppedStash: (name: string) => `Popped ${name}`,
    applyStashFailed: (name: string) => `Applying ${name} failed`,
    popStashFailed: (name: string) => `Popping ${name} failed`,
    droppedStash: (name: string) => `Dropped ${name}`,
    dropStashFailed: (name: string) => `Dropping ${name} failed`,
    createdBranchFromStash: (branch: string, stash: string) =>
      `Created branch ${branch} from ${stash}`,
    stashBranchFailed: (branch: string, stash: string) =>
      `Creating branch ${branch} from ${stash} failed`,
    rollbackStashFailed: (stash: string) =>
      `Restoring ${stash} after checkout failed`,
    mergedTarget: (ref: string) => `Merged ${ref}`,
    squashedTarget: (ref: string) => `Squashed ${ref}`,
    mergeFailed: (ref: string) => `Merging ${ref} failed`,
    rebasedOnto: (ref: string) => `Rebased onto ${ref}`,
    rebaseFailed: (ref: string) => `Rebasing onto ${ref} failed`,
    cherryPicked: (commit: string) => `Cherry-picked ${commit}`,
    cherryPickFailed: (commit: string) => `Cherry-picking ${commit} failed`,
    revertedCommit: (commit: string) => `Reverted ${commit}`,
    revertFailed: (commit: string) => `Reverting ${commit} failed`,
    resetToCommit: (mode: 'soft' | 'mixed' | 'hard', commit: string) =>
      `Reset (${mode}) to ${commit}`,
    resetFailed: (commit: string) => `Resetting to ${commit} failed`,
    resolveConflictFailed: (path: string) =>
      `Resolving conflict in ${path} failed`,
    addedWorktree: (folder: string) => `Added worktree at ${folder}`,
    addWorktreeFailed: (folder: string) =>
      `Adding worktree at ${folder} failed`,
    removedWorktree: (folder: string) => `Removed worktree at ${folder}`,
    removeWorktreeFailed: (folder: string) =>
      `Removing worktree at ${folder} failed`,
    terminalHostStopped: (code: number) =>
      `The terminal process stopped with exit code ${code}`,
    terminalHost: (line: string) => `Terminal process: ${line}`,
    transferHost: (line: string) => `Copying process: ${line}`,
    listingRemoteTagsFailed: (reason: string) =>
      `Listing the remotes to read their tags failed: ${reason}`,
    listingTagsOfRemoteFailed: (remote: string, reason: string) =>
      `Listing the tags of ${remote} failed: ${reason}`,
    awakeNudgeFailed: 'Keeping the computer awake failed to post mouse input',
    captureShortcutFailed: (shortcut: string) =>
      `Registering the capture shortcut ${shortcut} failed`,
    sizerShortcutFailed: (shortcut: string) =>
      `Registering the sizer shortcut ${shortcut} failed`,
    sizerFailed: (reason: string) => `Resizing the window failed: ${reason}`,
    captureFailed: (reason: string) => `Capturing the screen failed: ${reason}`,
    recordingNotSaved: (
      file: string,
      kept: string | undefined,
      reason: string,
    ) =>
      kept === undefined
        ? `Saving the recording ${file} failed and it is lost: ${reason}`
        : `Saving the recording ${file} failed, so it is kept as ${kept}: ${reason}`,
    capturedImage: (
      width: number,
      height: number,
      method: string,
      captureMs: number,
      totalMs: number,
    ) =>
      `Captured ${String(width)}×${String(height)} via ${method} in ${String(captureMs)} ms (${String(totalMs)} ms total)`,
  },
  paint: {
    savedTo: (file: string) => sentence`Saved ${namedFile(file)}`,
    couldNotRead: (file: string, reason: Sentence) =>
      sentence`Couldn't read ${namedFile(file)}. ${reason}`,
    couldNotSave: (file: string, reason: Sentence) =>
      sentence`Couldn't save ${namedFile(file)}. ${reason}`,
    couldNotCopy: (file: string, reason: Sentence) =>
      sentence`Couldn't copy ${namedFile(file)}. ${reason}`,
    tooLarge: (file: string, megabytes: number) =>
      sentence`${namedFile(file)} is over ${String(megabytes)} MB, too large to open in Paint.`,
    unsupportedFormat: (file: string) =>
      sentence`${namedFile(file)} is not in a format Paint opens.`,
    clipboardDecodeFailed: 'Could not decode image for the clipboard.',
    clipboardEncodeFailed: 'Could not encode PNG image for the clipboard.',
    renderFailed: 'Could not render the edited image.',
    tooManyAssets: 'Too many pasted images in this tab.',
    limitReached:
      "This image has as many objects as Paint can keep, so the last change wasn't made. Save it, then close and open it again to go on.",
    metadataLost: (file: string, reason: Sentence) =>
      sentence`Couldn't keep the date, place and camera noted in ${namedFile(file)}. ${reason}`,
    metadataChangedOnDisk: sentence`The file on disk changed before it was saved.`,
    readOnly: sentence`It is read-only.`,
    noRoom: sentence`Its drive hasn't room for it.`,
    keptBeside: (beside: string) =>
      sentence`What was saved is kept beside it in ${namedFile(beside)}.`,
    tools: {
      select: 'Select',
      text: 'Text',
      pencil: 'Pencil',
      rectangle: 'Rectangle',
      fill: 'Fill',
    },
    toolTips: {
      select: 'Select, move, or resize objects',
      text: 'Add a text box',
      pencil: 'Draw freehand strokes',
      rectangle: 'Draw a rectangle',
      fill: 'Fill an area of one color',
    },
    fonts: {
      sans: 'Sans',
      mono: 'Mono',
    },
    fontTips: {
      sans: 'Use the app font',
      mono: 'Use the monospace font',
    },
    strokeWidthFace: (px: number) => `${px}px`,
    strokeWidthTip: (px: number) => `Stroke width ${px} px`,
    fontSizeFace: (em: number) => `${em}em`,
    fontSizeTip: (em: number) => `Font size ${em}em`,
    colorTips: {
      white: 'Color: White',
      silver: 'Color: Silver',
      gray: 'Color: Gray',
      black: 'Color: Black',
      red: 'Color: Red',
      maroon: 'Color: Maroon',
      yellow: 'Color: Yellow',
      olive: 'Color: Olive',
      lime: 'Color: Lime',
      green: 'Color: Green',
      aqua: 'Color: Aqua',
      teal: 'Color: Teal',
      blue: 'Color: Blue',
      navy: 'Color: Navy',
      fuchsia: 'Color: Fuchsia',
      purple: 'Color: Purple',
    },
    layerNames: {
      base: 'Image',
      text: 'Text',
      pencil: 'Pencil stroke',
      rectangle: 'Rectangle',
      fill: 'Fill',
      image: 'Pasted image',
    },
    deleteLayer: 'Delete the layer',
    layersLabel: 'Layers',
    textInputLabel: 'Edit text',
    toolsLabel: 'Paint tools',
    colorsLabel: 'Colors',
    strokeWidthsLabel: 'Stroke width',
    fontsLabel: 'Font',
    fontSizesLabel: 'Font size',
  },
  capture: {
    captureToClipboard: 'Capture Image into Clipboard',
    captureToPaint: 'Capture Image into Paint',
    captureVideo: 'Capture Video',
    couldNotCapture: (reason: string) =>
      `Couldn't capture the screen. ${reason}`,
    couldNotSaveVideo: (file: string, reason: Sentence) =>
      sentence`Couldn't save ${namedFile(file)}. ${reason}`,
    noVideoFrames: 'No video frames were recorded.',
    noVideoEncoder: 'No supported video encoder is available.',
    noVideoCanvas: 'Could not initialize video frame canvas.',
    videoEncodingFailed: 'Video encoding failed.',
    videoStopTimedOut: 'Stopping the video recording timed out.',
    videoTooLarge: 'The recording exceeded the maximum size limit.',
    videoLimitReached: (bytes: number) =>
      `A recording holds up to ${Math.round(bytes / (1024 * 1024))} MB.`,
    videoEndedEarly: (reason: string) =>
      `The recording ended early and is saved up to there. ${reason}`,
    videoSavedElsewhere: (file: string, reason: Sentence, kept: string) =>
      sentence`Couldn't save ${namedFile(file)}. ${reason} The recording is in ${namedFile(kept)} instead.`,
    overlayLost: 'The window recording the screen closed.',
    shortcutFailed: (shortcut: string) =>
      sentence`The capture shortcut ${named(shortcut)} can't be used, as another app has it or this keyboard can't type it.`,
    overlayClosed: 'Capture overlay closed before opening.',
    noScreenSource: 'No screen source is available.',
  },
  awake: {
    needsAccessibility: `${brand.name} needs Accessibility permission in System Settings to keep the computer awake. After an update, remove and add it again if it is already checked.`,
  },
  sizer: {
    title: 'Sizer',
    emptyPresets: 'No sizes configured in settings.',
    dimensionsUnscaled: (width: number, height: number) =>
      `${width} × ${height} px`,
    dimensionsDual: (
      physicalWidth: number,
      physicalHeight: number,
      logicalWidth: number,
      logicalHeight: number,
      scalePercent: number,
    ) =>
      `${physicalWidth} × ${physicalHeight} px · ${logicalWidth} × ${logicalHeight} (${scalePercent}%)`,
    presetWithLogical: (
      width: number,
      height: number,
      logicalWidth: number,
      logicalHeight: number,
      scalePercent: number,
    ) =>
      `${width} × ${height} · ${logicalWidth} × ${logicalHeight} (${scalePercent}%)`,
    presetWithPhysical: (
      width: number,
      height: number,
      physicalWidth: number,
      physicalHeight: number,
    ) => `${width} × ${height} · ${physicalWidth} × ${physicalHeight} px`,
    presetExceedsScreen: 'Larger than display',
    unitPhysical: 'Physical',
    unitLogical: 'Logical',
    shortcutFailed: (shortcut: string) =>
      sentence`The sizer shortcut ${named(shortcut)} can't be used, as another app has it or this keyboard can't type it.`,
    needsAccessibility: `${brand.name} needs Accessibility permission in System Settings to inspect and resize windows. After an update, remove and add it again if it is already checked.`,
    elevatedWindow:
      'Administrator windows cannot be resized while running without administrator privileges.',
    fullScreenWindow: 'Exit full screen before resizing this window.',
    resizeRefused: 'The window refused the new size.',
    couldNotResize: (reason: string) => `Couldn't resize the window. ${reason}`,
  },
  http: {
    newRequest: 'New Request',
    urlPlaceholder: 'https://example.com/api',
    urlLabel: 'Request URL',
    methodLabel: 'HTTP Method',
    send: 'Send',
    cancel: 'Cancel',
    sending: 'Sending…',
    tabs: {
      request: 'Request',
      params: 'Params',
      paramsCount: (count: number) => `Params (${count})`,
      body: 'Body',
      headers: 'Headers',
      headersCount: (count: number) => `Headers (${count})`,
      auth: 'Auth',
      vars: 'Vars',
      varsCount: (count: number) => `Vars (${count})`,
      response: 'Response',
    },
    table: {
      enabled: 'Include row',
      name: 'Name',
      value: 'Value',
      kind: 'Kind',
      contentType: 'Content-Type',
      remove: 'Remove row',
      chooseFile: 'File…',
      filePlaceholder: 'Choose a file…',
      fileRenamed: (localName: string, uploadName: string) =>
        `${localName} (${uploadName})`,
      noHeaders: 'No response headers.',
      partKinds: {
        text: 'Text',
        file: 'File',
      },
    },
    bodyKinds: {
      none: 'None',
      raw: 'Raw',
      urlencoded: 'URL-Encoded',
      multipart: 'Multipart',
    },
    rawFormats: {
      json: 'JSON',
      xml: 'XML',
      graphql: 'GraphQL',
      html: 'HTML',
      text: 'Text',
    },
    formatJson: 'Format',
    formatJsonTip: 'Format JSON body',
    invalidJson: 'The body is not valid JSON.',
    noBody: 'This request sends no body.',
    externalFile: (file: string, variables: boolean) =>
      variables
        ? sentence`Sends ${namedFile(file)} with variables expanded unless you type a body below.`
        : sentence`Sends ${namedFile(file)} unless you type a body below.`,
    externalFileOverridden: (file: string) =>
      sentence`Text below overrides ${namedFile(file)} until cleared.`,
    clearExternalFile: 'Detach File',
    authKinds: {
      none: 'None',
      bearer: 'Bearer Token',
      basic: 'Basic Auth',
      apiKey: 'API Key',
    },
    auth: {
      noAuth: 'This request adds no authentication header or parameter.',
      token: 'Token',
      tokenPlaceholder: 'Bearer token or {{variable}}',
      username: 'Username',
      password: 'Password',
      showPassword: 'Show',
      showPasswordTip: 'Show password',
      apiKeyIn: 'Add to',
      apiKeyLocations: {
        header: 'Header',
        query: 'Params',
      },
      apiKeyName: 'Key',
      apiKeyValue: 'Value',
    },
    options: {
      redirectsFace: 'Redirects',
      followRedirects: 'Follow HTTP redirects automatically',
      tlsFace: 'Verify TLS',
      verifyTls: 'Verify HTTPS server certificates',
      timeoutLabel: 'Request timeout',
      timeouts: {
        s10: '10 s',
        s30: '30 s',
        s60: '60 s',
        none: 'No timeout',
        custom: (ms: number) =>
          ms % 1000 === 0 ? `${ms / 1000} s` : `${ms} ms`,
      },
    },
    response: {
      empty: 'Send a request to inspect its response.',
      emptyBody: 'Empty response body.',
      prettyFace: 'Pretty',
      prettyTip: 'Format response body',
      modes: {
        text: 'Text',
        hex: 'Hex',
        preview: 'Preview',
      },
      statusChip: (code: number, text: string) =>
        text === '' ? String(code) : `${code} ${text}`,
      statusTip: 'HTTP response status',
      durationChip: (ms: number) =>
        ms < 1000 ? `${ms} ms` : `${(ms / 1000).toFixed(2)} s`,
      durationTip: 'Total request time',
      redirectBadge: (count: number) =>
        count === 1 ? '1 redirect' : `${count} redirects`,
      redirectBadgeTip: 'Show redirect chain in Headers',
      truncated: 'Response stopped at the 32 MB limit.',
      redirectsHeading: 'Redirects followed',
      redirectStep: (
        index: number,
        method: string,
        status: number,
        url: string,
      ) => `${index}. ${method} ${status} → ${url}`,
    },
    errors: {
      noRequestAtCursor:
        'Place the cursor inside an HTTP request block to open it.',
      draftTooLarge: 'The request is too large to keep.',
      emptyUrl: 'Type a request URL before sending.',
      invalidUrl: (url: string) => `Not a valid HTTP or HTTPS URL: ${url}`,
      noFileSelected: 'Request failed: Choose a file to upload.',
      fileNotAllowed:
        'Request failed: A file is sent only from the folder of the .http file or the folders in it, or once chosen here.',
      notRegularFile: 'Request failed: Upload path is not a regular file.',
      fileTooLarge: 'Request failed: File exceeds the 64 MB upload limit.',
      payloadTooLarge:
        'Request failed: Request payload exceeds the 64 MB upload limit.',
      connectionClosedEarly: 'Request failed: Connection closed early.',
      tooManyRedirects: 'Request failed: Too many redirects.',
      cancelled: 'Request cancelled.',
      timedOut: (ms: number) =>
        `Request timed out after ${ms % 1000 === 0 ? `${ms / 1000} s` : `${ms} ms`}.`,
      failed: (reason: string) => `Request failed: ${reason}`,
    },
  },
  settingsTool: {
    search: 'Search…',
    changedOnly: 'Changed Only',
    changedOnlyTip: 'List only the settings that differ from their default',
    openJson: 'Open JSON',
    openJsonTip: 'Edit the user settings file as text',
    setting: 'Setting',
    value: 'Value',
    usual: 'Default',
    reset: 'Reset',
    resetTip: (name: string) =>
      sentence`Set ${named(name)} back to its default`,
    remove: 'Remove',
    removeTip: (name: string) =>
      sentence`Remove the value of ${named(name)} the settings file has wrong`,
    changed: 'Differs from the default',
    sections: 'Sections',
    changedCount: (changed: number, all: number) =>
      `${changed} of ${all} settings changed`,
    noMatches: 'No setting matches the search.',
    noneChanged: 'Every setting is at its default.',
    notSaved: 'Not saved.',
    pending: 'Not saved yet.',
    range: (min: number, max: number) => `${min} to ${max}`,
    defaultUsed: 'The default is used instead.',
    broken: 'Nothing can be changed here until the settings file is fixed.',
    on: 'On',
    off: 'Off',
    empty: 'Empty',
    unset: 'Not set',
    items: (count: number) => (count === 1 ? '1 item' : `${count} items`),
    addItem: 'Add',
    removeItem: 'Remove this item',
    own: 'List',
  },
};
