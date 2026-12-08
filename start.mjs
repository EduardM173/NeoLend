import { randomBytes } from 'node:crypto';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import { startDatabase } from './storage/postgres.mjs';

if (existsSync('.env')) process.loadEnvFile();
const port = Number(process.env.PORT || 8080);
const base = Number(process.env.BASE_PORT || 8081);
if (![port, base].every(value => Number.isInteger(value) && value >= 1024 && value <= 65532)
    || port >= base && port <= base + 3) {
  throw new Error('PORT y BASE_PORT deben ser puertos válidos y no coincidir con servicios internos.');
}
const database = await startDatabase();
const internalToken = randomBytes(32).toString('hex');
const workers = new Set();
let finishing;

function shutdown(code) {
  if (finishing) return finishing;
  process.exitCode = code;
  finishing = Promise.resolve().then(async () => {
    await Promise.all([...workers].map(async worker => {
      if (worker.exitCode !== null || worker.signalCode !== null || !worker.pid) return;
      const exited = once(worker, 'exit');
      worker.kill();
      await exited;
    }));
    await database.stop();
  }).catch(error => {
    console.error('Cierre de NeoLend:', error.code || error.name);
    process.exitCode = 1;
  });
  return finishing;
}

function launch(name, listenPort) {
  const entry = name === 'portfolio' || name === 'education' ? 'foundation.mjs' : name + '.mjs';
  const env = { ...process.env, DATABASE_URL: database.urls[name], PORT: String(port),
    BASE_PORT: String(base), DEMO_PROVIDER_PORT: String(base + 3) };
  if (name === 'credit' || name === 'scoring') env.INTERNAL_TOKEN = internalToken;
  else delete env.INTERNAL_TOKEN;
  const worker = spawn(process.execPath, [entry, name, String(listenPort)], { env, stdio: 'inherit', windowsHide: true });
  workers.add(worker);
  worker.on('error', error => {
    console.error(name, error.code || error.name);
    shutdown(1);
  });
  worker.on('exit', () => {
    workers.delete(worker);
    if (!finishing) shutdown(1);
  });
}

async function waitForScoring() {
  const deadline = Date.now() + 12000;
  while (!finishing && Date.now() < deadline) {
    try {
      for (const servicePort of [base, base + 3]) {
        const response = await fetch('http://127.0.0.1:' + servicePort + '/health', { signal: AbortSignal.timeout(800) });
        if (!response.ok) throw new Error('Servicio aún no preparado');
        await response.json();
      }
      return;
    } catch {
      await delay(150);
    }
  }
  throw new Error('El scoring y las fuentes de prueba no estuvieron disponibles al iniciar.');
}

process.on('SIGINT', () => shutdown(0));
process.on('SIGTERM', () => shutdown(0));
launch('scoring', base);
launch('portfolio', base + 1);
launch('education', base + 2);
try {
  await waitForScoring();
  if (!finishing) launch('credit', port);
} catch (error) {
  if (!finishing) console.error(error.message);
  await shutdown(1);
}
