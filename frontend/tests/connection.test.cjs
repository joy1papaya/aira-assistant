/**
 * Connection tests for the Electron main-process WebSocket client.
 * Run with: npm run build:electron && npm run test:connection
 * They start the real Python backend as a child process.
 */
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const crypto = require('node:crypto');
const fs = require('node:fs');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');

const { BackendConnection } = require('../dist-electron/backend-connection.js');

const FRONTEND_DIR = path.resolve(__dirname, '..');
const REPO_DIR = path.resolve(FRONTEND_DIR, '..');
const BACKEND_DIR = path.join(REPO_DIR, 'backend');
const PYTHON =
  process.env.AIRA_PYTHON ||
  (process.platform === 'win32'
    ? path.join(BACKEND_DIR, '.venv', 'Scripts', 'python.exe')
    : path.join(BACKEND_DIR, '.venv', 'bin', 'python'));

function findFreePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.unref();
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });
}

function startBackend(port, token, dataDir) {
  const child = spawn(
    PYTHON,
    ['-m', 'app', '--host', '127.0.0.1', '--port', String(port), '--data-dir', dataDir],
    {
      cwd: BACKEND_DIR,
      env: { ...process.env, AIRA_AUTH_TOKEN: token, PYTHONUNBUFFERED: '1' },
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    },
  );
  let output = '';
  child.stdout.on('data', (chunk) => (output += chunk.toString()));
  child.stderr.on('data', (chunk) => (output += chunk.toString()));
  return { child, getOutput: () => output };
}

async function waitForHealth(port, token, timeoutMs = 15000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(`http://127.0.0.1:${port}/health`, {
        headers: { 'X-Aira-Token': token },
      });
      if (response.ok) return;
    } catch {
      // Not ready yet.
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error('Backend did not become ready in time');
}

function killBackend(child) {
  return new Promise((resolve) => {
    if (child.exitCode !== null) return resolve();
    child.once('exit', () => resolve());
    child.kill();
  });
}

async function removeDir(dir) {
  // Windows can hold files for a moment after the process exits.
  for (let attempt = 0; attempt < 15; attempt += 1) {
    try {
      fs.rmSync(dir, { recursive: true, force: true });
      return;
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
  }
}

function waitForStatus(connection, predicate, timeoutMs = 12000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      connection.off('status', onStatus);
      reject(new Error(`Timed out waiting for status. Last status: ${JSON.stringify(connection.getStatus())}`));
    }, timeoutMs);
    function onStatus(status) {
      if (!predicate(status)) return;
      clearTimeout(timer);
      connection.off('status', onStatus);
      resolve(status);
    }
    connection.on('status', onStatus);
    if (predicate(connection.getStatus())) {
      clearTimeout(timer);
      connection.off('status', onStatus);
      resolve(connection.getStatus());
    }
  });
}

test('WebSocket client: rejects a wrong token, then connects with the right token', async () => {
  const port = await findFreePort();
  const token = crypto.randomBytes(24).toString('hex');
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'aira-conn-'));
  const backend = startBackend(port, token, dataDir);
  const connection = new BackendConnection();
  try {
    await waitForHealth(port, token);
    connection.connect(port, 'wrong-token');
    const rejected = await waitForStatus(connection, (s) => s.state === 'disconnected');
    assert.match(rejected.reason ?? '', /auth failed|rejected/i);

    connection.connect(port, token);
    const connected = await waitForStatus(connection, (s) => s.state === 'connected');
    assert.equal(connected.state, 'connected');

    const id = crypto.randomUUID();
    const outcome = await connection.request('chat.send', { message: 'after auth' }, id);
    assert.equal(outcome.ok, true);
    assert.equal(outcome.id, id);
    assert.equal(outcome.result.reply, 'Aira backend received: after auth');
  } finally {
    connection.disconnect();
    await killBackend(backend.child);
    await removeDir(dataDir);
  }
});

test('WebSocket client: reconnects with backoff after backend restart and messages work again', async () => {
  const port = await findFreePort();
  const token = crypto.randomBytes(24).toString('hex');
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'aira-conn-'));
  let backend = startBackend(port, token, dataDir);
  const connection = new BackendConnection();
  const statuses = [];
  connection.on('status', (status) => statuses.push(status));
  try {
    await waitForHealth(port, token);
    connection.connect(port, token);
    await waitForStatus(connection, (s) => s.state === 'connected');

    // Three quick messages before the restart.
    for (let index = 0; index < 3; index += 1) {
      const id = crypto.randomUUID();
      const outcome = await connection.request('chat.send', { message: `before ${index}` }, id);
      assert.equal(outcome.ok, true);
      assert.equal(outcome.id, id);
      assert.equal(outcome.result.reply, `Aira backend received: before ${index}`);
    }

    // Kill Python. The client must notice, report reconnecting and retry with backoff.
    await killBackend(backend.child);
    const reconnecting = await waitForStatus(connection, (s) => s.state === 'reconnecting');
    assert.equal(reconnecting.state, 'reconnecting');
    const reconnectingCountBefore = statuses.filter((s) => s.state === 'reconnecting').length;
    await new Promise((resolve) => setTimeout(resolve, 700));
    const reconnectingCountAfter = statuses.filter((s) => s.state === 'reconnecting').length;
    assert.ok(
      reconnectingCountAfter - reconnectingCountBefore <= 3,
      `Reconnect loop is too tight: ${reconnectingCountAfter - reconnectingCountBefore} status changes in 700 ms`,
    );

    // Start the backend again on the same port and token.
    backend = startBackend(port, token, dataDir);
    await waitForHealth(port, token);
    await waitForStatus(connection, (s) => s.state === 'connected');

    // Messages work again after the reconnect, still matched by id.
    for (let index = 0; index < 3; index += 1) {
      const id = crypto.randomUUID();
      const outcome = await connection.request('chat.send', { message: `after ${index}` }, id);
      assert.equal(outcome.ok, true);
      assert.equal(outcome.id, id);
      assert.equal(outcome.result.reply, `Aira backend received: after ${index}`);
    }
  } finally {
    connection.disconnect();
    await killBackend(backend.child);
    await removeDir(dataDir);
  }
});

test('WebSocket client: chat.clear empties the backend session list', async () => {
  const port = await findFreePort();
  const token = crypto.randomBytes(24).toString('hex');
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'aira-conn-'));
  const backend = startBackend(port, token, dataDir);
  const connection = new BackendConnection();
  try {
    await waitForHealth(port, token);
    connection.connect(port, token);
    await waitForStatus(connection, (s) => s.state === 'connected');

    for (const text of ['keep one', 'keep two']) {
      const id = crypto.randomUUID();
      const outcome = await connection.request('chat.send', { message: text }, id);
      assert.equal(outcome.ok, true);
      assert.equal(outcome.id, id);
    }

    const clearId = crypto.randomUUID();
    const cleared = await connection.request('chat.clear', {}, clearId);
    assert.equal(cleared.ok, true);
    assert.equal(cleared.id, clearId);
    assert.equal(cleared.result.cleared, 4);

    const secondClearId = crypto.randomUUID();
    const clearedAgain = await connection.request('chat.clear', {}, secondClearId);
    assert.equal(clearedAgain.ok, true);
    assert.equal(clearedAgain.result.cleared, 0);

    // Chat still works after a clear.
    const id = crypto.randomUUID();
    const outcome = await connection.request('chat.send', { message: 'after clear' }, id);
    assert.equal(outcome.ok, true);
    assert.equal(outcome.result.reply, 'Aira backend received: after clear');
  } finally {
    connection.disconnect();
    await killBackend(backend.child);
    await removeDir(dataDir);
  }
});
