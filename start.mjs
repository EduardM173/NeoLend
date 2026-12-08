import { randomBytes } from 'node:crypto';
import { spawn } from 'node:child_process';
import { mkdirSync, existsSync } from 'node:fs';

if (existsSync('.env')) process.loadEnvFile();
mkdirSync('.data', { recursive: true });
const base = Number(process.env.BASE_PORT || 8081);
const env = { ...process.env, INTERNAL_TOKEN: randomBytes(32).toString('hex'), BASE_PORT: String(base) };
const services = ['scoring', 'portfolio', 'education', 'credit'];
const workers = services.map((name, offset) => spawn(process.execPath,
  [name === 'portfolio' || name === 'education' ? 'foundation.mjs' : name + '.mjs', name, String(base + offset)],
  { env, stdio: 'inherit' }));
let closing = false;
function stop(code) {
  if (closing) return;
  closing = true;
  process.exitCode = code;
  for (const worker of workers) worker.kill();
}
for (const worker of workers) {
  worker.on('error', error => { console.error(error.message); stop(1); });
  worker.on('exit', code => stop(code || 1));
}
process.on('SIGINT', () => stop(0));
process.on('SIGTERM', () => stop(0));
