import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { assertImage, assertStopped, checkDockerImage } from '../scripts/check-docker-image.mjs';

const revision = 'a'.repeat(40);
const imageId = 'sha256:' + 'b'.repeat(64);
const image = () => ({ Id: imageId, Os: 'linux', Architecture: 'amd64', Config: { User: 'node', Labels: { 'org.opencontainers.image.revision': revision } } });
const stoppedState = () => ({ Running: false, OOMKilled: false, ExitCode: 0, Error: '' });

function fixture(t, options = {}) {
  const directory = mkdtempSync(path.join(os.tmpdir(), 'lh-docker-check-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const calls = [];
  let stopped = false;
  const ok = value => ({ status: 0, stdout: typeof value === 'string' ? value : JSON.stringify(value), stderr: '' });
  const docker = args => {
    calls.push(args);
    switch (args[0]) {
      case 'image': return ok([image()]);
      case 'create': return ok('c'.repeat(64));
      case 'start': return ok('started');
      case 'container': return ok([{
        HostConfig: { NetworkMode: 'none', Init: true, Memory: 4 * 1024 ** 3, NanoCpus: 3e9, PortBindings: {} },
        State: stopped ? { ...stoppedState(), ...options.stopped } : { Running: true, OOMKilled: false },
      }]);
      case 'exec':
        if (args.at(-1).includes('process.getuid()')) return ok({ uid: 1000, node: 'v26.14.0', arch: 'x64' });
        if (options.unready) return { status: 1, stdout: '', stderr: 'connection refused' };
        return ok(['/', '/api/settings', '/api/models', '/api/graph', '/api/plugins'].map(path => ({ path, status: 200 })));
      case 'stop': stopped = true; return ok('stopped');
      case 'logs': return { status: 0, stdout: 'server stdout\n', stderr: 'server stderr\n' };
      case 'rm':
        if (options.cleanupFailure) throw new Error('removal failed');
        return ok('removed');
      default: throw new Error('Unexpected Docker operation: ' + args[0]);
    }
  };
  return { calls, directory, run: () => checkDockerImage({ image: 'learnharness:test', revision, evidenceDirectory: directory, docker, attempts: 2, wait: async () => {} }), report: () => JSON.parse(readFileSync(path.join(directory, 'container-check.json'), 'utf8')) };
}

test('container check pins the inspected image, probes routes, records SIGTERM and removes only its owned profile', async t => {
  const f = fixture(t);
  const result = await f.run();
  assert.equal(result.passed, true);
  const created = f.calls.find(args => args[0] === 'create');
  assert.equal(created.at(-1), imageId);
  assert.equal(created[created.indexOf('--network') + 1], 'none');
  const name = created[created.indexOf('--name') + 1];
  assert.deepEqual(f.calls.find(args => args[0] === 'stop'), ['stop', '--signal', 'SIGTERM', '--timeout', '10', name]);
  assert.deepEqual(f.calls.at(-1), ['rm', '--force', '--volumes', name]);
  assert.equal(readFileSync(path.join(f.directory, 'container.log'), 'utf8'), 'server stdout\nserver stderr\n');
});

test('startup failure stays red, preserves diagnostics and still removes its container', async t => {
  const f = fixture(t, { unready: true });
  await assert.rejects(f.run(), /startup budget/);
  assert.equal(f.report().passed, false);
  assert.equal(f.report().lastProbeError, 'connection refused');
  assert.equal(f.calls.at(-1)[0], 'rm');
});

test('SIGKILL and OOM cannot masquerade as graceful shutdown', async t => {
  assert.doesNotThrow(() => assertStopped({ ...stoppedState(), ExitCode: 143 }));
  assert.throws(() => assertStopped({ ...stoppedState(), ExitCode: 1 }), /unrelated exits/);
  assert.throws(() => assertStopped({ ...stoppedState(), OOMKilled: true }), /OOM/);
  const f = fixture(t, { stopped: { ExitCode: 137 } });
  await assert.rejects(f.run(), /forced SIGKILL/);
  assert.equal(f.report().passed, false);
  assert.equal(f.report().stoppedState.ExitCode, 137);
  assert.equal(f.calls.at(-1)[0], 'rm');
});

test('POSIX SIGTERM exit succeeds and preserves the actual signal status in evidence', async t => {
  const f = fixture(t, { stopped: { ExitCode: 143 } });
  const result = await f.run();
  assert.equal(result.passed, true);
  assert.equal(f.report().stoppedState.ExitCode, 143);
});

test('cleanup failure fails the check even after successful API and shutdown', async t => {
  const f = fixture(t, { cleanupFailure: true });
  await assert.rejects(f.run(), /removal failed/);
  assert.equal(f.report().passed, false);
  assert.equal(f.report().cleanupErrors[0].action, 'remove');
});

test('image gate rejects root, wrong architecture and mismatched source revision', () => {
  assert.throws(() => assertImage({ ...image(), Architecture: 'arm64' }, revision));
  const root = image(); root.Config.User = 'root';
  assert.throws(() => assertImage(root, revision), /non-root/);
  assert.throws(() => assertImage(image(), 'c'.repeat(40)), /revision/);
});
