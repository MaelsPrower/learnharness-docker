// Offline runtime proof: only a caller-provided built payload and synthetic temp profiles.
import assert from 'node:assert/strict';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, existsSync, mkdirSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';

const standalone = path.resolve(process.argv[2] ?? '.build/upstream/.next/standalone');
assert.ok(existsSync(path.join(standalone, 'server.js')), 'Build the standalone payload first');
const home = mkdtempSync(path.join(os.tmpdir(), 'lh-managed-smoke-'));
const evidenceIndex = process.argv.indexOf('--evidence-dir');
const evidence = evidenceIndex >= 0 ? path.resolve(process.argv[evidenceIndex + 1]) : null;
if (evidence) mkdirSync(evidence, { recursive: true });
let child;
let browser;
let failure;
const calls = [];
let modelsCalls = 0;
const fake = http.createServer(async (req, res) => {
  try {
    if (req.url === '/v1/models') {
      assert.equal(req.headers.authorization, 'Bearer synthetic-runtime-key');
      modelsCalls++;
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify({ data: [{ id: 'synthetic-text', input_modalities: ['text'], context_length: 65536 }] }));
      return;
    }
    assert.equal(req.url, '/v1/chat/completions');
    assert.equal(req.headers.authorization, 'Bearer synthetic-runtime-key');
    let text = '';
    for await (const chunk of req) { text += chunk; assert.ok(text.length < 2 * 1024 * 1024); }
    const body = JSON.parse(text);
    const tools = (body.tools ?? []).map(tool => tool.function?.name);
    assert.ok(!tools.includes('visual') && !tools.includes('pdf') && !tools.includes('demo'));
    assert.ok(!JSON.stringify(body.messages).includes('image_url'));
    assert.match(JSON.stringify(body.messages), /Learning language: ru/);
    calls.push({ tools, messages: body.messages });
    const answer = body.messages.some(message => message.role === 'tool');
    const ask = tools.includes('ask_user_question') && !answer;
    const practice = tools.includes('problem') && !answer;
    res.setHeader('content-type', 'text/event-stream');
    const delta = ask || practice ? { role: 'assistant', tool_calls: [{ index: 0, id: 'synthetic-question', type: 'function', function: {
      name: ask ? 'ask_user_question' : 'problem', arguments: JSON.stringify(ask ? { question: 'Какую тему вы хотите изучить?', options: [{ label: 'Сети' }, { label: 'Linux' }] } : {
        statement: 'Назовите команду Linux для вывода текущего каталога.', mode: 'recall', modelSolution: 'Команда pwd выводит текущий каталог.',
      }),
    } }] } : { role: 'assistant', content: 'Продолжим обучение на русском языке.' };
    for (const payload of [
      { id: 'synthetic', choices: [{ index: 0, delta, finish_reason: null }] },
      { id: 'synthetic', choices: [{ index: 0, delta: {}, finish_reason: ask || practice ? 'tool_calls' : 'stop' }], usage: { prompt_tokens: 10, completion_tokens: 10 } },
    ]) res.write(`data: ${JSON.stringify(payload)}\n\n`);
    res.end('data: [DONE]\n\n');
  } catch (error) { failure = error; res.writeHead(500); res.end('Synthetic fixture assertion failed'); }
});

const listen = server => new Promise(resolve => server.listen(0, '127.0.0.1', () => resolve(server.address().port)));
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
async function until(check, label) {
  const end = Date.now() + 45000;
  while (Date.now() < end) { if (failure) throw failure; if (await check()) return; await delay(100); }
  throw new Error(`Timed out: ${label}`);
}
const fakePort = await listen(fake);
const portProbe = http.createServer();
const port = await listen(portProbe);
await new Promise(resolve => portProbe.close(resolve));
const base = `http://127.0.0.1:${port}`;
const env = {
  // Do not inherit provider credentials, subscription profiles or debug captures.
  PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, WINDIR: process.env.WINDIR,
  TEMP: home, TMP: home, HOME: home, USERPROFILE: home,
  NODE_ENV: 'production', NEXT_TELEMETRY_DISABLED: '1', HOSTNAME: '127.0.0.1', PORT: String(port),
  LH_DATA_DIR: path.join(home, 'learning'), LH_AUTH_FILE: path.join(home, 'auth.json'),
  SEARXNG_BASE_URL: `http://127.0.0.1:${fakePort}`,
  LH_DEFAULT_LOCALE: 'ru', LH_MANAGED_CONFIG: 'true', LH_CUSTOM_BASE_URL: `http://127.0.0.1:${fakePort}/v1`, LH_CUSTOM_AUTH_MODE: 'api-key',
  CUSTOM_OPENAI_API_KEY: 'synthetic-runtime-key', LH_MODEL_STRONG: 'synthetic-text', LH_MODEL_CHEAP: 'synthetic-text',
  LH_MODEL_CONTEXT: '65536', LH_MODEL_REASONING: 'off', LH_WORKER_CONCURRENCY: '1', LH_COMPACTION_THRESHOLD: '32768',
};
let log = '';
async function start() {
  child = spawn(process.execPath, [path.join(standalone, 'server.js')], { cwd: standalone, env, stdio: ['ignore', 'pipe', 'pipe'] });
  child.stdout.on('data', data => { log = (log + data).slice(-10000); });
  child.stderr.on('data', data => { log = (log + data).slice(-10000); });
  child.on('error', error => { failure = error; });
  await until(async () => {
    if (child.exitCode !== null) throw new Error(`Server exited: ${log}`);
    try { return (await fetch(`${base}/api/settings`, { signal: AbortSignal.timeout(1000) })).ok; } catch { return false; }
  }, 'managed startup');
}
async function stop() {
  if (!child || child.exitCode !== null) return;
  const processToStop = child;
  await new Promise(resolve => {
    const timeout = setTimeout(() => { processToStop.kill('SIGKILL'); resolve(); }, 5000);
    processToStop.once('exit', () => { clearTimeout(timeout); resolve(); });
    processToStop.kill('SIGTERM');
  });
}
async function json(url, method = 'GET', body) {
  const response = await fetch(base + url, { method, headers: { origin: base, 'content-type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }), signal: AbortSignal.timeout(15000) });
  assert.ok(response.ok, `${method} ${url}: ${response.status} ${await response.clone().text()}`);
  return response.json();
}
try {
  await start();
  const settings = await json('/api/settings');
  assert.equal(settings.serverEdition.status, 'ready');
  assert.equal(settings.settings.models.strong.model.id, 'synthetic-text');
  assert.equal(settings.settings.models.vision, undefined);
  assert.ok(!JSON.stringify(settings).includes('synthetic-runtime-key'));
  assert.ok(!readFileSync(env.LH_AUTH_FILE, 'utf8').includes('synthetic-runtime-key'));
  for (const route of ['/api/custom-provider', '/api/settings/agent']) {
    const refused = await fetch(base + route, { method: 'POST', headers: { origin: base, 'content-type': 'application/json' }, body: '{}' });
    assert.equal(refused.status, 403);
  }
  assert.equal((await fetch(base + '/api/stt/token')).status, 403);
  assert.equal(settings.serverEdition.dictationLanguage, 'ru');
  const dictation = await json('/api/settings/dictation', 'PUT', { language: 'ru' });
  assert.equal(dictation.settings.dictation.language, 'ru');
  const free = await json('/api/settings/managed-preferences', 'PUT', { quiz: 'free' });
  assert.equal(free.settings.agent.tools.explain, true);
  assert.deepEqual(free.settings.agent.fileAccess, settings.settings.agent.fileAccess);
  assert.equal((await json('/api/settings/managed-preferences', 'PUT', { quiz: 'choice' })).settings.agent.tools.explain, false);
  assert.equal((await json('/api/search')).providers.searxng, true);
  assert.equal((await json('/api/settings/managed-preferences', 'PUT', { search: 'searxng' })).settings.agent.search.engine, 'searxng');
  await json('/api/settings/managed-preferences', 'PUT', { search: 'auto' });
  for (const body of [{ quiz: 'free', fileAccess: {} }, { search: 'tavily' }]) {
    const refused = await fetch(base + '/api/settings/managed-preferences', {
      method: 'PUT', headers: { origin: base, 'content-type': 'application/json' }, body: JSON.stringify(body),
    });
    assert.equal(refused.status, 400);
  }
  await json('/api/settings/graph', 'PUT', { enabled: false }); // no extraction calls in this foreground-only proof
  const chat = await json('/api/chats', 'POST', { title: 'Синтетическое обучение' });
  await json('/api/chat', 'POST', { chatId: chat.id, input: { type: 'text', text: 'Хочу изучить Linux.' } });
  let record;
  await until(async () => { record = await json(`/api/chats/${chat.id}`); return JSON.stringify(record).includes('Какую тему вы хотите изучить?'); }, 'persisted tool call');
  assert.ok(calls.length >= 1);
  if (process.argv.includes('--browser')) {
    const require = createRequire(path.join(standalone, 'package.json'));
    const puppeteer = (await import(pathToFileURL(require.resolve('puppeteer-core')).href)).default;
    browser = await puppeteer.launch({ headless: true, ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' }),
      args: ['--disable-background-networking', '--disable-sync', '--no-first-run'] });
    const page = await browser.newPage();
    await page.setRequestInterception(true);
    page.on('request', request => {
      const target = new URL(request.url());
      void (['http:', 'https:'].includes(target.protocol) && target.origin !== base ? request.abort() : request.continue());
    });
    await page.goto(base, { waitUntil: 'domcontentloaded' });
    assert.equal(await page.$eval('html', element => element.lang), 'ru');
    assert.equal(await page.title(), "RCS-Center");
    const teaching = await page.waitForSelector('[data-testid="new-session"]', { visible: true });
    assert.equal(await teaching.evaluate(element => element.getAttribute('title')), 'Обучение');
    const practice = await page.waitForSelector('[data-testid="new-session-practice"]', { visible: true });
    assert.equal(await practice.evaluate(element => element.getAttribute('title')), 'Практика');
    await page.click('[data-testid="settings-entry"]');
    await page.waitForSelector('[data-testid="managed-provider-search"] select option[value="searxng"]:not(:disabled)');
    if (evidence) await page.screenshot({ path: path.join(evidence, 'managed-searxng-select.png'), fullPage: true });
    await page.goto(`${base}/chat/${chat.id}`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => document.body.textContent.includes('Какую тему вы хотите изучить?'));
    assert.equal(await page.$('[data-testid="setup-dialog"]'), null);
    await page.waitForSelector('[data-testid="question-dock"] [role="radio"]');
    await page.waitForFunction(() => document.querySelector('[data-testid="question-dock"] button[type="submit"]')?.textContent?.trim() === 'Отправить ответ');
    if (evidence) await page.screenshot({ path: path.join(evidence, 'managed-text-question.png'), fullPage: true });
    const options = await page.$$('[data-testid="question-dock"] [role="radio"]');
    const option = (await Promise.all(options.map(async handle => ({ handle, text: await handle.evaluate(element => element.textContent) })))).find(item => item.text.includes('Linux'));
    assert.ok(option, 'Synthetic answer option is visible');
    await option.handle.click();
    await page.click('[data-testid="question-dock"] button[type="submit"]');
    await page.waitForFunction(() => document.body.textContent.includes('Продолжим обучение на русском языке.'));
    if (evidence) await page.screenshot({ path: path.join(evidence, 'managed-answer-saved.png'), fullPage: true });
    await page.click('[data-testid="stats-summary"]');
    await page.waitForFunction(() => document.querySelector('[data-testid="stats-detail"]')?.textContent?.includes('Статистика сессии'));
    await browser.close(); browser = undefined;
  }
  await stop();
  const profileBefore = readFileSync(path.join(env.LH_DATA_DIR, 'settings.json'), 'utf8');
  await start();
  assert.equal(readFileSync(path.join(env.LH_DATA_DIR, 'settings.json'), 'utf8'), profileBefore);
  assert.ok(JSON.stringify(await json(`/api/chats/${chat.id}`)).includes('Какую тему вы хотите изучить?'));
  if (process.argv.includes('--browser')) assert.ok(JSON.stringify(await json(`/api/chats/${chat.id}`)).includes('Продолжим обучение на русском языке.'));
  const practice = await json('/api/chats', 'POST', { title: 'Синтетическая практика', kind: 'practice' });
  await json('/api/chat', 'POST', { chatId: practice.id, input: { type: 'text', text: 'Практика Linux.' } });
  await until(async () => JSON.stringify(await json(`/api/chats/${practice.id}`)).includes('Назовите команду Linux'), 'practice problem tool');
  assert.ok(modelsCalls >= 2);
  assert.ok(calls.some(call => call.tools.includes('problem')));
  console.log('[server-edition] PASS: empty profile, env binding, text tool call, language, managed refusal, persisted lesson/restart, practice; synthetic loopback only');
} catch (error) { console.error(log); throw error; }
finally { await browser?.close(); await stop(); fake.closeAllConnections(); await new Promise(resolve => fake.close(resolve)); rmSync(home, { recursive: true, force: true }); }
