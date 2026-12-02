import { brand } from '../../../lib/shared/brand';
import * as assert from 'node:assert';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { suite, test } from 'vitest';
import {
  commandFiles,
  commandPlaceOf,
  commandState,
  installCommand,
  linkAsAdmin,
  pointCommandAt,
  refreshCommand,
  scriptForAppImage,
  syncCommandFiles,
  type CommandFile,
  type CommandFiles,
  type CommandPlace,
  type SyncCommandFiles,
} from '../../../boot/terminalCommand';
import { strings } from '../../../lib/shared/strings';
import { removeFolder, tempFolder } from '../../helpers/tempFolders';

const command = brand.command;
const appImageName = `${brand.identifier}_appimage`;

const script = [
  '#!/bin/sh',
  `${appImageName}=`,
  `nohup "\${${appImageName}:-/opt/${brand.name}/${brand.slug}}"`,
  '',
].join('\n');

class MemoryFiles implements CommandFiles {
  readonly files = new Map<string, CommandFile>();
  readonly written: string[] = [];
  denied = false;

  read(file: string): Promise<CommandFile> {
    return Promise.resolve(this.files.get(file) ?? { kind: 'missing' });
  }

  write(file: string, text: string): Promise<void> {
    this.files.set(file, { kind: 'file', text });
    this.written.push(file);
    return Promise.resolve();
  }

  link(file: string, target: string): Promise<void> {
    if (this.denied) {
      return Promise.reject(
        Object.assign(new Error('permission denied'), { code: 'EACCES' }),
      );
    }
    this.files.set(file, { kind: 'link', target });
    this.written.push(file);
    return Promise.resolve();
  }
}

const bundle = '/Applications/Sample.app';
const linked: CommandPlace = {
  kind: 'link',
  path: `/usr/local/bin/${command}`,
  script: `${bundle}/Contents/Resources/bin/${command}`,
};
const appImage = "/home/me/Apps/it's sample-18.0.0-linux-x64.AppImage";
const copied: CommandPlace = {
  kind: 'copy',
  path: `/home/me/.local/bin/${command}`,
  script: `/tmp/.mount_sample/resources/bin/${command}`,
  appImage,
};

const searched = ['/usr/local/bin', '/home/me/.local/bin', '/usr/bin'];

function otherLines(text: string): string[] {
  return text.split('\n').filter((_, index) => index !== 1);
}

function withScript(): MemoryFiles {
  const files = new MemoryFiles();
  files.files.set(copied.script, { kind: 'file', text: script });
  return files;
}

suite('Terminal command', () => {
  test('links the command into /usr/local/bin on macOS, and copies it into ~/.local/bin from an AppImage, naming the AppImage, as its own folder is gone once it quits', () => {
    const options = {
      packaged: true,
      resourcesPath: `${bundle}/Contents/Resources`,
      home: '/Users/me',
      appImage: undefined,
    };
    assert.deepStrictEqual(
      commandPlaceOf({ ...options, platform: 'darwin' }),
      linked,
    );
    assert.deepStrictEqual(
      commandPlaceOf({
        ...options,
        platform: 'linux',
        resourcesPath: '/tmp/.mount_sample/resources',
        home: '/home/me',
        appImage,
      }),
      copied,
    );
  });

  test('leaves the command to the installer on Windows and to the package on Linux, as updates then bring it to existing installations and uninstalling takes it away, and to none when run from the source', () => {
    const options = {
      packaged: true,
      resourcesPath: '/opt/Sample/resources',
      home: '/home/me',
      appImage: undefined,
    };
    assert.strictEqual(
      commandPlaceOf({ ...options, platform: 'win32' }),
      undefined,
    );
    assert.strictEqual(
      commandPlaceOf({ ...options, platform: 'linux' }),
      undefined,
    );
    assert.strictEqual(
      commandPlaceOf({ ...options, platform: 'darwin', packaged: false }),
      undefined,
    );
  });

  test('names the AppImage in the copy of the command, quoted for the shell, whatever its name holds', () => {
    const named = scriptForAppImage(script, "/a/it's $HOME `x`.AppImage");
    assert.strictEqual(
      named.split('\n')[1],
      `${appImageName}='/a/it'\\''s $HOME \`x\`.AppImage'`,
    );
    assert.deepStrictEqual(otherLines(named), otherLines(script));
  });

  test('installs the command where there is none, saying where', async () => {
    const files = withScript();
    assert.deepStrictEqual(
      await installCommand(linked, files, () => true, searched),
      {
        kind: 'installed',
        path: linked.path,
        onPath: true,
      },
    );
    assert.deepStrictEqual(files.files.get(linked.path), {
      kind: 'link',
      target: linked.script,
    });
    assert.deepStrictEqual(
      await installCommand(copied, files, () => true, searched),
      {
        kind: 'installed',
        path: copied.path,
        onPath: true,
      },
    );
    assert.deepStrictEqual(files.files.get(copied.path), {
      kind: 'file',
      text: scriptForAppImage(script, appImage),
    });
  });

  test('says when the folder the command went into is not on the PATH, as ~/.local/bin is on it only once it exists on some systems', async () => {
    const files = withScript();
    assert.deepStrictEqual(
      await installCommand(copied, files, () => true, ['/usr/bin']),
      { kind: 'installed', path: copied.path, onPath: false },
    );
  });

  test('says the command is installed already, writing nothing', async () => {
    const files = withScript();
    files.files.set(linked.path, { kind: 'link', target: linked.script });
    files.files.set(copied.path, {
      kind: 'file',
      text: scriptForAppImage(script, appImage),
    });
    assert.strictEqual(await commandState(linked, files), 'installed');
    assert.strictEqual(await commandState(copied, files), 'installed');
    assert.deepStrictEqual(
      await installCommand(linked, files, () => true, searched),
      {
        kind: 'alreadyInstalled',
        path: linked.path,
      },
    );
    assert.deepStrictEqual(
      await installCommand(copied, files, () => true, searched),
      {
        kind: 'alreadyInstalled',
        path: copied.path,
      },
    );
    assert.deepStrictEqual(files.written, []);
  });

  test('replaces a command of its own that starts another copy of the app, such as an AppImage since updated or a moved app', async () => {
    const files = withScript();
    files.files.set(linked.path, {
      kind: 'link',
      target: `/Users/me/Downloads/Sample.app/Contents/Resources/bin/${command}`,
    });
    files.files.set(copied.path, {
      kind: 'file',
      text: scriptForAppImage(
        `#!/bin/sh\n${appImageName}=\nolder\n`,
        '/home/me/Apps/sample-17.0.0-linux-x64.AppImage',
      ),
    });
    assert.strictEqual(await commandState(linked, files), 'outdated');
    assert.strictEqual(await commandState(copied, files), 'outdated');
    assert.strictEqual(
      (await installCommand(linked, files, () => true, searched)).kind,
      'installed',
    );
    assert.strictEqual(
      (await installCommand(copied, files, () => true, searched)).kind,
      'installed',
    );
    assert.strictEqual(await commandState(linked, files), 'installed');
    assert.strictEqual(await commandState(copied, files), 'installed');
  });

  test('leaves a command that is not its own as it is, saying so', async () => {
    const files = withScript();
    files.files.set(linked.path, { kind: 'file', text: '#!/bin/sh\n' });
    files.files.set(copied.path, {
      kind: 'link',
      target: '/usr/local/bin/something',
    });
    for (const place of [linked, copied]) {
      assert.strictEqual(await commandState(place, files), 'taken');
      assert.deepStrictEqual(
        await installCommand(place, files, () => true, searched),
        {
          kind: 'taken',
          path: place.path,
        },
      );
    }
    files.files.set(linked.path, {
      kind: 'link',
      target: `/opt/homebrew/bin/${command}`,
    });
    files.files.set(copied.path, { kind: 'file', text: '#!/bin/sh\nother\n' });
    assert.strictEqual(await commandState(linked, files), 'taken');
    assert.strictEqual(await commandState(copied, files), 'taken');
    assert.deepStrictEqual(files.written, []);
  });

  test('asks for an administrator to link the command on macOS when /usr/local/bin is not writable, saying nothing once that is cancelled', async () => {
    const files = withScript();
    files.denied = true;
    const asked: string[][] = [];
    assert.deepStrictEqual(
      await installCommand(
        linked,
        files,
        (link, target) => {
          asked.push([link, target]);
          return true;
        },
        searched,
      ),
      { kind: 'installed', path: linked.path, onPath: true },
    );
    assert.deepStrictEqual(asked, [[linked.path, linked.script]]);
    assert.deepStrictEqual(
      await installCommand(linked, files, () => false, searched),
      { kind: 'cancelled' },
    );
  });

  test('fails on any other error linking the command', async () => {
    const files = withScript();
    files.link = () => Promise.reject(new Error('disk full'));
    await assert.rejects(
      installCommand(linked, files, () => true, searched),
      /disk full/,
    );
  });

  test('says the command the AppImage comes with is missing when it is, rather than naming only where it should be', async () => {
    await assert.rejects(
      installCommand(copied, new MemoryFiles(), () => true, searched),
      { message: strings.errors.commandScriptMissing(copied.script) },
    );
  });

  test('asks to move the app first when macOS runs it from the disk image or a temporary copy, as the command would lead nowhere once it is gone', async () => {
    for (const from of [
      '/Volumes/Sample 18.0.0/Sample.app',
      '/private/var/folders/x/T/AppTranslocation/1234/d/Sample.app',
    ]) {
      const files = withScript();
      assert.deepStrictEqual(
        await installCommand(
          { ...linked, script: `${from}/Contents/Resources/bin/${command}` },
          files,
          () => true,
          searched,
        ),
        { kind: 'notMoved' },
      );
      assert.deepStrictEqual(files.written, []);
    }
  });

  test('points the copy of the command at the AppImage running as it starts, once an update has renamed it, leaving any other command alone', async () => {
    const files = withScript();
    assert.strictEqual(await refreshCommand(copied, files), false);
    assert.deepStrictEqual(files.written, []);
    files.files.set(copied.path, {
      kind: 'file',
      text: scriptForAppImage(script, '/home/me/Apps/old.AppImage'),
    });
    assert.strictEqual(await refreshCommand(copied, files), true);
    assert.strictEqual(await commandState(copied, files), 'installed');
    assert.strictEqual(await refreshCommand(copied, files), false);
    files.files.set(linked.path, {
      kind: 'link',
      target: `/Users/me/Downloads/Sample.app/Contents/Resources/bin/${command}`,
    });
    assert.strictEqual(await refreshCommand(linked, files), false);
    assert.strictEqual(await commandState(linked, files), 'outdated');
  });

  test('points the copy of the command at the AppImage an update renamed as the app quit, as nothing starts the app again to point it, leaving any other command alone', () => {
    const updated = '/home/me/Apps/sample-19.0.0-linux-x64.AppImage';
    const files = new Map<string, CommandFile>();
    const now: SyncCommandFiles = {
      read: (file) => files.get(file) ?? { kind: 'missing' },
      write: (file, text) => {
        files.set(file, { kind: 'file', text });
      },
    };
    assert.strictEqual(pointCommandAt(copied, updated, now), false);
    assert.strictEqual(files.size, 0);
    files.set(copied.path, {
      kind: 'file',
      text: scriptForAppImage(script, appImage),
    });
    assert.strictEqual(pointCommandAt(copied, updated, now), true);
    assert.deepStrictEqual(files.get(copied.path), {
      kind: 'file',
      text: scriptForAppImage(script, updated),
    });
    const others: CommandFile[] = [
      { kind: 'file', text: scriptForAppImage(script, '/elsewhere.AppImage') },
      { kind: 'file', text: '#!/bin/sh\n' },
      { kind: 'link', target: `/usr/bin/${command}` },
    ];
    for (const other of others) {
      files.set(copied.path, other);
      assert.strictEqual(pointCommandAt(copied, updated, now), false);
      assert.deepStrictEqual(files.get(copied.path), other);
    }
    assert.strictEqual(pointCommandAt(linked, updated, now), false);
  });

  test('links the command as an administrator through osascript on macOS, passing the paths as arguments rather than in the script, and tells a cancel from a failure', async () => {
    const ran: (readonly string[])[] = [];
    const asAdmin = linkAsAdmin((file, args) => {
      ran.push([file, ...args]);
      return Promise.resolve();
    });
    assert.strictEqual(
      await asAdmin(
        `/usr/local/bin/${command}`,
        `/Applications/it's.app/x/${command}`,
      ),
      true,
    );
    assert.deepStrictEqual(ran, [
      [
        'osascript',
        '-e',
        'on run argv',
        '-e',
        'do shell script "mkdir -p " & quoted form of item 1 of argv & " && ln -sfn " & quoted form of item 2 of argv & " " & quoted form of item 3 of argv with administrator privileges',
        '-e',
        'end run',
        '/usr/local/bin',
        `/Applications/it's.app/x/${command}`,
        `/usr/local/bin/${command}`,
      ],
    ]);
    const cancelled = linkAsAdmin(() =>
      Promise.reject(
        Object.assign(new Error('Command failed: osascript'), {
          stderr: '0:180: execution error: User canceled. (-128)\n',
        }),
      ),
    );
    assert.strictEqual(
      await cancelled(`/usr/local/bin/${command}`, `/x/${command}`),
      false,
    );
    const failed = linkAsAdmin(() =>
      Promise.reject(
        Object.assign(new Error('Command failed: osascript'), {
          stderr: `ln: /usr/local/bin/${command}: Read-only file system\n`,
        }),
      ),
    );
    await assert.rejects(
      async () => failed(`/usr/local/bin/${command}`, `/x/${command}`),
      /osascript/,
    );
  });

  test('reads, writes and links the command on the disk, writing it runnable and replacing what was there', async () => {
    const folder = tempFolder('terminal-command');
    try {
      const file = path.join(folder, 'deep', 'bin', command);
      assert.deepStrictEqual(await commandFiles.read(file), {
        kind: 'missing',
      });
      await commandFiles.write(file, 'one');
      await commandFiles.write(file, 'two');
      assert.deepStrictEqual(await commandFiles.read(file), {
        kind: 'file',
        text: 'two',
      });
      assert.deepStrictEqual(syncCommandFiles.read(`${file}.missing`), {
        kind: 'missing',
      });
      syncCommandFiles.write(file, 'three');
      assert.deepStrictEqual(syncCommandFiles.read(file), {
        kind: 'file',
        text: 'three',
      });
      if (process.platform !== 'win32') {
        assert.strictEqual(fs.statSync(file).mode & 0o777, 0o755);
        const link = path.join(folder, 'other', command);
        await commandFiles.link(link, '/nowhere/one');
        await commandFiles.link(link, file);
        assert.deepStrictEqual(await commandFiles.read(link), {
          kind: 'link',
          target: file,
        });
        assert.deepStrictEqual(syncCommandFiles.read(link), {
          kind: 'link',
          target: file,
        });
      }
    } finally {
      removeFolder(folder);
    }
  });
});
