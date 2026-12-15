import {spawn} from 'node:child_process';
import {randomBytes} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import {createInterface} from 'node:readline';
import {fileURLToPath} from 'node:url';
import {categorize} from './codex.mjs';

const port = Number(process.env.PORT || 4317);
const container = process.env.BACKPORT_CONTAINER || '1-formatif-dev-container';
const inside = fileURLToPath(import.meta.url).startsWith('/workspace/');
const token = randomBytes(24).toString('hex');
const assets = new Map([
  ['/', 'index.html'],
  ['/app.mjs', 'app.mjs'],
  ['/style.css', 'style.css'],
  ['/commands.mjs', 'commands.mjs'],
  ['/related.mjs', 'related.mjs'],
  ['/icons.mjs', 'icons.mjs'],
]);
const mime = {html: 'text/html', css: 'text/css', mjs: 'text/javascript'};

let worker;
function startWorker() {
  const workerPath = '/workspace/backport/worker.mjs';
  const child = inside
    ? spawn(process.execPath, [workerPath])
    : spawn('docker', ['exec', '-i', container, 'node', workerPath]);
  const pending = [];
  let stderr = '';
  child.stderr.on('data', (chunk) => {
    stderr = (stderr + chunk).slice(-2000);
  });
  const lines = createInterface({input: child.stdout});
  lines.on('line', (line) => {
    const next = pending.shift();
    if (!next) return;
    try {
      const message = JSON.parse(line);
      if (message.error) next.reject(new Error(message.error));
      else next.resolve(message.value);
    } catch (error) {
      next.reject(error);
    }
  });
  function disconnect(error) {
    if (worker?.child === child) worker = null;
    const reason = new Error(
      stderr || error?.message || 'Devcontainer disconnected. Refresh to reconnect.',
    );
    for (const request of pending.splice(0)) request.reject(reason);
  }
  child.stdin.on('error', disconnect);
  child.on('error', disconnect);
  child.on('close', () => disconnect());
  return {
    child,
    send(data) {
      return new Promise((resolve, reject) => {
        pending.push({resolve, reject});
        child.stdin.write(JSON.stringify(data) + '\n');
      });
    },
  };
}

let writing = false;
let reviewing = false;
async function dispatch(request) {
  worker ??= startWorker();
  if (request.method === 'ask') {
    if (reviewing) throw new Error('A Codex review is already in progress.');
    reviewing = true;
    try {
      const context = await worker.send({...request, method: 'context'});
      return await categorize(context);
    } finally {
      reviewing = false;
    }
  }
  if (request.method === 'run') {
    if (writing) throw new Error('Another Git command is running.');
    writing = true;
    try {
      return await worker.send(request);
    } finally {
      writing = false;
    }
  }
  if (['diff', 'scan', 'companion'].includes(request.method)) return worker.send(request);
  throw new Error('Unknown request.');
}

const server = createServer(async (req, res) => {
  const host = req.headers.host;
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'",
  );
  if (!['127.0.0.1:' + port, 'localhost:' + port].includes(host)) return res.writeHead(403).end();
  try {
    if (req.method === 'GET' && assets.has(req.url)) {
      const name = assets.get(req.url);
      const data = await readFile(new URL('./public/' + name, import.meta.url), 'utf8');
      res.setHeader('Content-Type', mime[name.split('.').at(-1)] + '; charset=utf-8');
      return res.end(name === 'index.html' ? data.replace('SESSION_TOKEN', token) : data);
    }
    if (req.method !== 'POST' || req.url !== '/api') return res.writeHead(404).end();
    if (
      req.headers.origin !== 'http://' + host ||
      req.headers['x-backport-token'] !== token ||
      req.headers['content-type'] !== 'application/json'
    )
      return res.writeHead(403).end();
    let body = '';
    for await (const chunk of req) {
      body += chunk;
      if (body.length > 8192) return res.writeHead(413).end();
    }
    const value = await dispatch(JSON.parse(body));
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({value}));
  } catch (error) {
    res.writeHead(400, {'Content-Type': 'application/json'}).end(JSON.stringify({error: error.message}));
  }
});
server.listen(port, '127.0.0.1', () => {
  console.log(
    'Backport running at http://127.0.0.1:' + port + ' · Git in ' + (inside ? '/workspace' : container),
  );
});
