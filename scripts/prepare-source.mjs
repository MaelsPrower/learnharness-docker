import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const root = path.resolve(import.meta.dirname, '..');
export function git(args, cwd) {
  const result = spawnSync('git', ['-c', 'core.autocrlf=false', ...args], { cwd, encoding: 'utf8' });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`git ${args[0]} failed: ${result.stderr.trim()}`);
  return result.stdout.trim();
}

export function readManifest(base = root) {
  const manifest = JSON.parse(readFileSync(path.join(base, 'config/upstream.json'), 'utf8'));
  const version = readFileSync(path.join(base, 'UPSTREAM_VERSION'), 'utf8').trim();
  if (manifest.repository !== 'https://github.com/amosblomqvist/learnharness.git' ||
      !/^v\d+\.\d+\.\d+$/.test(manifest.tag) || manifest.tag !== version ||
      !/^[a-f0-9]{40}$/.test(manifest.commit)) throw new Error('Invalid pinned upstream manifest');
  return manifest;
}

export function patchSeries(base = root) {
  const directory = path.join(base, 'patches');
  const names = readFileSync(path.join(directory, 'series'), 'utf8').split(/\r?\n/)
    .map(line => line.trim()).filter(line => line && !line.startsWith('#'));
  if (new Set(names).size !== names.length || names.some(name => !/^\d{4}-[a-z0-9-]+\.patch$/.test(name))) {
    throw new Error('Invalid or duplicate patch in series');
  }
  const files = readdirSync(directory).filter(name => name.endsWith('.patch'));
  if (files.length !== names.length || files.some(name => !names.includes(name))) throw new Error('Unlisted or missing patch');
  return names.map(name => path.join(directory, name));
}

export function applyPatches(destination, patches) {
  for (const patch of patches) {
    // git apply has no fuzzy hunk matching. Fail immediately on any mismatch.
    git(['apply', '--check', '--whitespace=error-all', patch], destination);
    git(['apply', '--index', '--whitespace=error-all', patch], destination);
  }
}

export function prepareSource(destination, base = root) {
  const target = path.resolve(destination);
  // Never reuse, reset, clean or delete an existing checkout/profile.
  if (existsSync(target)) throw new Error(`Destination already exists: ${target}`);
  const manifest = readManifest(base);
  const patches = patchSeries(base);
  git(['clone', '--no-checkout', '--depth=1', '--branch', manifest.tag, manifest.repository, target]);
  if (git(['rev-parse', `${manifest.tag}^{commit}`], target) !== manifest.commit) throw new Error('Upstream tag moved: commit mismatch');
  git(['-c', 'core.autocrlf=false', 'checkout', '--detach', manifest.commit], target);
  applyPatches(target, patches);
  console.log(`Prepared ${manifest.tag}@${manifest.commit} with ${patches.length} patches`);
  return target;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    if (process.argv.length !== 3) throw new Error('Usage: node scripts/prepare-source.mjs NEW_DESTINATION');
    prepareSource(process.argv[2]);
  } catch (error) { console.error(error.message); process.exitCode = 1; }
}
