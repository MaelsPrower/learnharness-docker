import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, mkdirSync, rmSync, readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { git, applyPatches, patchSeries, readManifest, prepareSource } from '../scripts/prepare-source.mjs';

test('pinned manifest names v0.8.0 and immutable source', () => {
  assert.equal(readManifest().commit, '0aecb368fd47d4ad679949664c581cff74f9cce2');
});

test('series refuses omitted and duplicate patches', t => {
  const temp = mkdtempSync(path.join(os.tmpdir(), 'lh-series-'));
  t.after(() => rmSync(temp, { recursive: true, force: true }));
  mkdirSync(path.join(temp, 'patches'));
  writeFileSync(path.join(temp, 'patches/series'), '');
  writeFileSync(path.join(temp, 'patches/0001-test.patch'), '');
  assert.throws(() => patchSeries(temp), /Unlisted/);
  writeFileSync(path.join(temp, 'patches/series'), '0001-test.patch\n0001-test.patch\n');
  assert.throws(() => patchSeries(temp), /duplicate/);
});

test('conflicting patch fails without changing original file; valid patch applies once', t => {
  const temp = mkdtempSync(path.join(os.tmpdir(), 'lh-apply-'));
  t.after(() => rmSync(temp, { recursive: true, force: true }));
  git(['init'], temp);
  writeFileSync(path.join(temp, 'example.txt'), 'original\n');
  git(['add', 'example.txt'], temp);
  const patch = path.join(temp, 'change.patch');
  const makePatch = old => `diff --git a/example.txt b/example.txt\n--- a/example.txt\n+++ b/example.txt\n@@ -1 +1 @@\n-${old}\n+changed\n`;
  writeFileSync(patch, makePatch('wrong'));
  assert.throws(() => applyPatches(temp, [patch]), /failed/);
  assert.equal(readFileSync(path.join(temp, 'example.txt'), 'utf8'), 'original\n');
  writeFileSync(patch, makePatch('original'));
  applyPatches(temp, [patch]);
  assert.equal(readFileSync(path.join(temp, 'example.txt'), 'utf8'), 'changed\n');
  assert.throws(() => applyPatches(temp, [patch]), /failed/);
  assert.throws(() => prepareSource(temp), /already exists/);
});
