import type { BuildOptions } from 'esbuild';

function sharedOptions(production: boolean): BuildOptions {
  return {
    bundle: true,
    sourcemap: !production,
    sourcesContent: false,
  };
}

export function mainOptions(production: boolean): BuildOptions {
  return {
    ...sharedOptions(production),
    entryPoints: {
      main: 'src/boot/main.ts',
      preload: 'src/boot/preload.ts',
      capturePreload: 'src/boot/capturePreload.ts',
      sizerPreload: 'src/boot/sizerPreload.ts',
      ptyHost: 'src/tools/terminal/main/ptyHost.ts',
      transferHost: 'src/tools/commander/main/transferHost.ts',
      gitSpawner: 'src/tools/git/main/gitSpawnerWorker.ts',
      commitReader: 'src/tools/git/main/commitReaderWorker.ts',
      sizeWorker: 'src/tools/commander/main/sizeWorker.ts',
      searchWorker: 'src/tools/commander/main/searchWorker.ts',
      hashWorker: 'src/tools/commander/main/hashWorker.ts',
      shellMenuWorker: 'src/tools/commander/main/shellMenuWorker.ts',
      windowsComWorker: 'src/tools/commander/main/windowsComWorker.ts',
      hotkeyWorker: 'src/boot/hotkeyWorker.ts',
      resizeWatchWorker: 'src/tools/sizer/main/windowsWorker.ts',
      patternWorker: 'src/lib/main/patternWorker.ts',
    },
    format: 'cjs',
    platform: 'node',
    outdir: 'dist',
    external: ['electron', 'electron-updater', 'node-pty', 'koffi'],
  };
}

export function webviewOptions(production: boolean): BuildOptions {
  return {
    ...sharedOptions(production),
    entryPoints: {
      webview: 'src/shell/page/main.tsx',
      captureOverlay: 'src/tools/capture/page/entry.tsx',
      sizerOverlay: 'src/tools/sizer/page/entry.tsx',
      opening: 'src/shell/page/opening.ts',
      openingWorker: 'src/shell/page/openingWorker.ts',
      syntaxWorker: 'src/components/syntax/page/worker.ts',
      thumbnailWorker: 'src/tools/commander/page/thumbnailWorker.ts',
      imageResizeWorker: 'src/tools/commander/page/imageResizeWorker.ts',
      flatWorker: 'src/tools/commander/page/flatWorker.ts',
      pdfWorker: 'node_modules/pdfjs-dist/build/pdf.worker.mjs',
      pdfViewer: 'node_modules/pdfjs-dist/web/pdf_viewer.css',
    },
    format: 'esm',
    splitting: true,
    platform: 'browser',
    outdir: 'dist',
    chunkNames: 'chunks/[name]-[hash]',
    assetNames: 'assets/[name]-[hash]',
    loader: { '.svg': 'file', '.gif': 'file' },
    jsx: 'automatic',
    define: {
      'process.env.NODE_ENV': production ? '"production"' : '"development"',
    },
  };
}
