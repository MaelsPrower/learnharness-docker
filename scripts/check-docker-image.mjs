import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

const memory = 4 * 1024 ** 3;
const cpus = 3 * 1e9;
const probe = `
const paths = ['/', '/api/settings', '/api/models', '/api/graph', '/api/plugins'];
Promise.all(paths.map(async path => {
  const response = await fetch('http://127.0.0.1:3000' + path, { signal: AbortSignal.timeout(2000) });
  if (response.status !== 200) throw new Error(path + ': HTTP ' + response.status);
  if (path === '/') await response.text(); else await response.json();
  return { path, status: response.status };
})).then(result => console.log(JSON.stringify(result))).catch(error => {
  console.error(error.message); process.exitCode = 1;
});`;
const runtimeProbe = `
const fs = require('node:fs');
fs.mkdirSync('/data/learning', { recursive: true });
for (const file of ['/data/learning/.docker-check', '/data/.docker-check', '/tmp/.docker-check']) {
  fs.writeFileSync(file, 'synthetic container smoke'); fs.unlinkSync(file);
}
console.log(JSON.stringify({ uid: process.getuid(), node: process.version, arch: process.arch }));`;

function runDocker(args, { allowFailure = false } = {}) {
  const result = spawnSync('docker', args, { encoding: 'utf8', timeout: 30_000, maxBuffer: 8 * 1024 ** 2 });
  if (result.error) throw result.error;
  if (!allowFailure && result.status !== 0) throw new Error(`docker ${args[0]} failed: ${result.stderr.trim()}`);
  return result;
}

export function assertImage(image, revision) {
  assert.equal(image.Os, 'linux');
  assert.equal(image.Architecture, 'amd64');
  assert.match(image.Id, /^sha256:[a-f0-9]{64}$/);
  assert.ok(['node', '1000'].includes(image.Config.User.split(':')[0]), 'Image must default to the non-root node user');
  assert.equal(image.Config.Labels['org.opencontainers.image.revision'], revision, 'Image revision must match the tested checkout');
}

export function assertStopped(state) {
  assert.equal(state.Running, false, 'Container must stop on SIGTERM');
  assert.equal(state.OOMKilled, false, 'An OOM kill is not graceful shutdown');
  // Node may use the normal POSIX 128 + SIGTERM status when init forwards TERM.
  assert.ok([0, 143].includes(state.ExitCode), 'Shutdown must acknowledge SIGTERM; forced SIGKILL and unrelated exits are failures');
  assert.equal(state.Error, '');
}

export async function checkDockerImage({ image, revision, evidenceDirectory, docker = runDocker, wait = delay, attempts = 30 }) {
  assert.ok(image && !image.startsWith('-'), 'Supply a local image reference');
  assert.match(revision, /^[a-f0-9]{40}$/);
  const directory = path.resolve(evidenceDirectory);
  mkdirSync(directory, { recursive: true });
  const save = (name, value) => writeFileSync(path.join(directory, name), JSON.stringify(value, null, 2) + '\n');
  const inspect = args => JSON.parse(docker(args).stdout)[0];
  const name = `lh-docker-check-${randomUUID()}`;
  const report = { image, revision, passed: false, network: 'none', memory, cpus, cleanupErrors: [] };
  let created = false;
  let failure;
  try {
    const metadata = inspect(['image', 'inspect', image]);
    save('image-inspect.json', metadata);
    assertImage(metadata, revision);
    report.imageId = metadata.Id;
    // Run the inspected immutable image, never resolve the tag a second time.
    docker(['create', '--name', name, '--init', '--network', 'none', '--memory', '4g', '--cpus', '3', metadata.Id]);
    created = true;
    docker(['start', name]);
    const container = inspect(['container', 'inspect', name]);
    assert.equal(container.HostConfig.NetworkMode, 'none');
    assert.equal(container.HostConfig.Init, true);
    assert.equal(container.HostConfig.Memory, memory);
    assert.equal(container.HostConfig.NanoCpus, cpus);
    assert.deepEqual(container.HostConfig.PortBindings ?? {}, {}, 'Smoke must not publish host ports');
    report.runtime = JSON.parse(docker(['exec', name, 'node', '-e', runtimeProbe]).stdout);
    assert.equal(report.runtime.uid, 1000, 'Runtime must actually execute as UID 1000');
    let ready = false;
    for (let attempt = 1; attempt <= attempts; attempt++) {
      const current = inspect(['container', 'inspect', name]);
      assert.equal(current.State.Running, true, 'Server exited before becoming ready');
      assert.equal(current.State.OOMKilled, false);
      const result = docker(['exec', name, 'node', '-e', probe], { allowFailure: true });
      report.attempts = attempt;
      if (result.status === 0) {
        report.routes = JSON.parse(result.stdout);
        assert.deepEqual(report.routes, ['/', '/api/settings', '/api/models', '/api/graph', '/api/plugins'].map(path => ({ path, status: 200 })));
        ready = true;
        break;
      }
      report.lastProbeError = result.stderr.trim();
      if (attempt < attempts) await wait(2000);
    }
    assert.equal(ready, true, 'Container did not serve all required routes within the startup budget');
    const started = Date.now();
    docker(['stop', '--signal', 'SIGTERM', '--timeout', '10', name]);
    report.stopMs = Date.now() - started;
    report.stoppedState = inspect(['container', 'inspect', name]).State;
    assertStopped(report.stoppedState);
    report.passed = true;
  } catch (error) {
    failure = error;
    report.error = error.message;
  } finally {
    if (created) {
      for (const [label, collect] of [
        ['inspect', () => save('container-inspect.json', inspect(['container', 'inspect', name]))],
        ['logs', () => {
          const result = docker(['logs', '--timestamps', name]);
          writeFileSync(path.join(directory, 'container.log'), result.stdout + result.stderr);
        }],
        // The anonymous /data volume belongs only to this synthetic container.
        ['remove', () => docker(['rm', '--force', '--volumes', name])],
      ]) {
        try { collect(); }
        catch (error) { report.cleanupErrors.push({ action: label, error: error.message }); failure ??= error; }
      }
    }
    if (failure) report.passed = false;
    save('container-check.json', report);
  }
  if (failure) throw failure;
  return report;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    if (process.argv.length !== 5) throw new Error('Usage: node scripts/check-docker-image.mjs IMAGE EVIDENCE_DIR REVISION');
    const report = await checkDockerImage({ image: process.argv[2], evidenceDirectory: process.argv[3], revision: process.argv[4] });
    console.log(`[docker-check] PASS ${report.imageId}: non-root, offline API, writable data/temp, clean SIGTERM`);
  } catch (error) { console.error(`[docker-check] FAIL: ${error.message}`); process.exitCode = 1; }
}
