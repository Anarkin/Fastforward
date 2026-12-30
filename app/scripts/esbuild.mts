import { brand } from '../src/lib/shared/brand.ts';
import { type ChildProcess, spawn } from 'node:child_process';
import * as fs from 'node:fs';
import { createRequire } from 'node:module';
import * as esbuild from 'esbuild';
import { quitApp } from './devApp.mts';
import { ensureExifTool } from './exifTool.mts';
import { ensureSevenZip } from './sevenZip.mts';
import { ensureWindowsLauncher } from './windowsLauncher.mts';
import { mainOptions, webviewOptions } from '../esbuild.config.mts';

const production = process.argv.includes('--production');
const dev = process.argv.includes('--dev');
const outdir =
  process.argv
    .find((arg) => arg.startsWith('--outdir='))
    ?.slice('--outdir='.length) ?? 'dist';

let webviewBuild = Promise.withResolvers<void>();
const trackWebview: esbuild.Plugin = {
  name: 'track-webview',
  setup(build) {
    let built = false;
    build.onStart(() => {
      if (built) {
        webviewBuild = Promise.withResolvers<void>();
      }
    });
    build.onEnd(() => {
      built = true;
      webviewBuild.resolve();
    });
  },
};

let app: ChildProcess | undefined;
const restartApp: esbuild.Plugin = {
  name: 'restart-app',
  setup(build) {
    build.onEnd(async (result) => {
      if (!dev || result.errors.length > 0) {
        return;
      }
      if (app) {
        app.removeAllListeners('exit');
        await quitApp(app);
      }
      await webviewBuild.promise;
      const requireModule: (name: string) => unknown = createRequire(
        import.meta.url,
      );
      const electron = requireModule('electron');
      if (typeof electron !== 'string') {
        throw new Error('Could not resolve electron executable');
      }
      app = spawn(electron, ['.'], {
        stdio: ['inherit', 'inherit', 'inherit', 'ipc'],
        env: { ...process.env, [`${brand.envPrefix}DEV`]: '1' },
      });
      app.on('exit', (code) => process.exit(code ?? 0));
    });
  },
};

const target = `${process.platform}-${process.arch}`;
const sevenZipArchives = 'build/7zip/archives';
const sevenZip = await ensureSevenZip({
  folder: `build/7zip/${target}`,
  archives: sevenZipArchives,
  target,
});
if (sevenZip === 'fetched') {
  console.log(`Fetched 7-Zip for ${target}.`);
} else if (sevenZip === 'unpacked') {
  console.log(
    `Unpacked 7-Zip for ${target} from the package kept in ${sevenZipArchives}.`,
  );
} else if (sevenZip === 'unsupported') {
  console.log(
    `No 7-Zip is pinned for ${target}, so the commander opens no archives.`,
  );
}

const exifToolArchives = 'build/exiftool/archives';
const exifTool = await ensureExifTool({
  folder: `build/exiftool/${target}`,
  archives: exifToolArchives,
  target,
});
if (exifTool === 'fetched') {
  console.log(`Fetched ExifTool for ${target}.`);
} else if (exifTool === 'unpacked') {
  console.log(
    `Unpacked ExifTool for ${target} from the package kept in ${exifToolArchives}.`,
  );
} else if (exifTool === 'unsupported') {
  console.log(
    `No ExifTool is pinned for ${target}, so media metadata is unavailable.`,
  );
}

const launcher = ensureWindowsLauncher(`build/launcher/${brand.command}.exe`);
if (launcher === 'built') {
  console.log(`Built Windows launcher build/launcher/${brand.command}.exe.`);
}

fs.mkdirSync(outdir, { recursive: true });
for (const entry of fs.readdirSync(outdir)) {
  fs.rmSync(`${outdir}/${entry}`, { recursive: true, force: true });
}
fs.writeFileSync(`${outdir}/package.json`, '{"type":"commonjs"}\n');
fs.copyFileSync('src/shell/page/index.html', `${outdir}/index.html`);
fs.copyFileSync(
  'src/tools/capture/page/overlay.html',
  `${outdir}/captureOverlay.html`,
);
fs.copyFileSync(
  'src/tools/sizer/page/overlay.html',
  `${outdir}/sizerOverlay.html`,
);
fs.copyFileSync('build/icon.ico', `${outdir}/icon.ico`);
fs.copyFileSync('build/icons/256x256.png', `${outdir}/icon.png`);
fs.copyFileSync('src/shell/main/settings.json', `${outdir}/settings.json`);
fs.copyFileSync('node_modules/shiki/dist/onig.wasm', `${outdir}/onig.wasm`);
for (const folder of ['cmaps', 'standard_fonts', 'iccs', 'wasm']) {
  fs.cpSync(`node_modules/pdfjs-dist/${folder}`, `${outdir}/pdfjs/${folder}`, {
    recursive: true,
    filter: (source) => !source.includes('quickjs'),
  });
}

const contexts = await Promise.all([
  esbuild.context({
    ...mainOptions(production),
    outdir,
    logLevel: 'info',
    plugins: [restartApp],
  }),
  esbuild.context({
    ...webviewOptions(production),
    outdir,
    logLevel: 'info',
    plugins: [trackWebview],
  }),
]);

if (dev) {
  await Promise.all(contexts.map((ctx) => ctx.watch()));
  const copied = new Map<string, NodeJS.Timeout>();
  const copyOnChange = (folder: string, name: string, outName = name) =>
    fs.watch(folder, (_event, file) => {
      if (file === name) {
        clearTimeout(copied.get(outName));
        copied.set(
          outName,
          setTimeout(
            () => fs.copyFileSync(`${folder}/${name}`, `${outdir}/${outName}`),
            100,
          ),
        );
      }
    });
  copyOnChange('src/shell/main', 'settings.json');
  copyOnChange('src/shell/page', 'index.html');
  copyOnChange('src/tools/capture/page', 'overlay.html', 'captureOverlay.html');
  copyOnChange('src/tools/sizer/page', 'overlay.html', 'sizerOverlay.html');
} else {
  await Promise.all(contexts.map((ctx) => ctx.rebuild()));
  await Promise.all(contexts.map((ctx) => ctx.dispose()));
}
