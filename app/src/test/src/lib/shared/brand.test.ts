import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import { brand } from '../../../../lib/shared/brand';
import { read } from '../../../helpers/sourceGraph';

suite('Brand', () => {
  test('spells the slug in lowercase letters and digits, its words joined by single hyphens, as it names folders, files, packages and a URL scheme', () => {
    assert.match(brand.slug, /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/);
  });

  test('spells the identifier as the slug with underscores for its hyphens, as a shell variable takes no hyphen', () => {
    assert.strictEqual(brand.identifier, brand.slug.replaceAll('-', '_'));
    assert.match(brand.identifier, /^[a-z][a-z0-9_]*$/);
  });

  test('starts every environment variable of the app with the identifier in capitals and an underscore, so one prefix keeps them all out of the shells', () => {
    assert.strictEqual(brand.envPrefix, `${brand.identifier.toUpperCase()}_`);
  });

  test('names the command, the owner and the repository without spaces or slashes, as a terminal, a path and a URL take them as they are', () => {
    for (const part of [brand.command, brand.owner, brand.repo]) {
      assert.match(part, /^[A-Za-z0-9][A-Za-z0-9._-]*$/);
    }
  });

  test('names the app without a character a file name refuses, as its program, its log and its folders are named after it', () => {
    assert.match(brand.name, /^[A-Za-z0-9][A-Za-z0-9 ._-]*[A-Za-z0-9]$/);
  });

  test('builds the id of the app from the owner and the slug, and the addresses from the owner and the repository', () => {
    assert.strictEqual(
      brand.id,
      `io.github.${brand.owner.toLowerCase()}.${brand.slug}`,
    );
    assert.strictEqual(
      brand.repository,
      `https://github.com/${brand.owner}/${brand.repo}`,
    );
    assert.strictEqual(brand.releases, `${brand.repository}/releases`);
  });

  test('imports nothing, so the scripts of the build load it as it is', () => {
    assert.doesNotMatch(read('lib/shared/brand.ts'), /\b(?:import|require)\b/);
  });
});
