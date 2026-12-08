import { randomBytes } from 'node:crypto';
import { execFile, spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { promisify } from 'node:util';
import pg from 'pg';
import { dataPath, encryptedStorage, secret } from './secrets.mjs';
import { additions, schemas } from './schema.mjs';

const run = promisify(execFile);
const clusterPath = () => dataPath('postgres');
const host = '127.0.0.1';
const clusterUser = 'neolend_admin';
const credential = name => secret(name + '.key', () => randomBytes(32).toString('hex')).toString('utf8');
const databaseName = service => 'neolend_' + service;
const roleName = service => databaseName(service) + '_app';

function localPort() {
  const port = Number(process.env.NEOLEND_PG_PORT || 5436);
  if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error('NEOLEND_PG_PORT debe ser un puerto válido.');
  return port;
}

function executable(name) {
  const file = process.platform === 'win32' ? name + '.exe' : name;
  if (process.env.PG_BIN) return join(process.env.PG_BIN, file);
  const installation = process.platform === 'win32'
    ? join(process.env.ProgramFiles || 'C:\\Program Files', 'PostgreSQL')
    : '/usr/lib/postgresql';
  if (existsSync(installation)) {
    const versions = readdirSync(installation).filter(item => /^\d+(?:\.\d+)?$/.test(item));
    for (const version of versions.sort((a, b) => Number(b) - Number(a))) {
      const binary = join(installation, version, 'bin', file);
      if (existsSync(binary)) return binary;
    }
  }
  return file;
}

async function command(name, args) {
  return run(executable(name), args, { windowsHide: true, timeout: 45000 });
}

async function launchCluster(settings) {
  // On Windows postgres can inherit pg_ctl's streams. Wait for pg_ctl itself.
  const child = spawn(executable('pg_ctl'), [
    'start', '-D', clusterPath(), '-l', dataPath('postgres.log'), '-o', settings, '-w', '-t', '25'
  ], { windowsHide: true, stdio: 'ignore' });
  const [code] = await once(child, 'exit');
  if (code !== 0) throw new Error('PostgreSQL no inició. Revisa ' + dataPath('postgres.log'));
}

export function adminClient(database, port, password, server = host) {
  return new pg.Client({ host: server, port, user: clusterUser, password, database, connectionTimeoutMillis: 5000 });
}

async function importLegacy(client, service, tables) {
  const path = dataPath(service + '.sqlite');
  if (!existsSync(path)) return;
  const { DatabaseSync } = await import('node:sqlite');
  const legacy = new DatabaseSync(path, { readOnly: true });
  try {
    legacy.exec('BEGIN');
    const scoringStorage = service === 'scoring' ? encryptedStorage(service) : null;
    for (const table of tables) {
      for (const row of legacy.prepare('SELECT * FROM ' + table).iterate()) {
        if (table === 'evaluations') {
          const snapshot = JSON.parse(row.snapshot);
          await client.query('INSERT INTO evaluations (id, person_id, snapshot, complete) VALUES ($1, $2, $3, $4)',
            [row.id, row.person_id, scoringStorage.encrypt(snapshot), snapshot.score !== null]);
          continue;
        }
        const columns = Object.keys(row);
        const values = columns.map((name, index) => '$' + (index + 1));
        await client.query('INSERT INTO ' + table + ' (' + columns.join(', ') + ') VALUES (' + values.join(', ') + ')', Object.values(row));
      }
    }
  } finally {
    legacy.close();
  }
}

export async function provision(cluster, service, port, adminPassword, {
  server = host, password = credential(roleName(service)), legacy = true
} = {}) {
  const schema = schemas[service];
  const user = roleName(service);
  const database = databaseName(service);
  if (!/^[a-f0-9]{64}$/.test(password)) throw new Error('La credencial local de ' + service + ' tiene formato inválido.');
  const role = await cluster.query('SELECT 1 FROM pg_roles WHERE rolname = $1', [user]);
  if (!role.rowCount) await cluster.query("CREATE ROLE " + user + " LOGIN NOINHERIT PASSWORD '" + password + "'");
  const db = await cluster.query('SELECT 1 FROM pg_database WHERE datname = $1', [database]);
  if (!db.rowCount) await cluster.query('CREATE DATABASE ' + database);
  await cluster.query('REVOKE ALL ON DATABASE ' + database + ' FROM PUBLIC');
  await cluster.query('GRANT CONNECT ON DATABASE ' + database + ' TO ' + user);
  const client = adminClient(database, port, adminPassword, server);
  await client.connect();
  try {
    await client.query('BEGIN');
    await client.query('REVOKE ALL ON SCHEMA public FROM PUBLIC');
    await client.query('GRANT USAGE ON SCHEMA public TO ' + user);
    await client.query('CREATE TABLE IF NOT EXISTS schema_version (version INTEGER PRIMARY KEY)');
    const migration = await client.query('SELECT 1 FROM schema_version WHERE version = 1');
    if (!migration.rowCount) {
      for (const statement of schema.sql) await client.query(statement);
      if (legacy) await importLegacy(client, service, schema.legacy);
      await client.query('INSERT INTO schema_version VALUES (1)');
    }
    const expansion = additions[service];
    const migrated = await client.query('SELECT 1 FROM schema_version WHERE version = 2');
    if (!migrated.rowCount) {
      for (const statement of expansion.sql) await client.query(statement);
      await client.query('INSERT INTO schema_version VALUES (2)');
    }
    for (const grant of [...schema.grants, ...expansion.grants]) await client.query('GRANT ' + grant + ' TO ' + user);
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    await client.end();
  }
  return 'postgresql://' + user + ':' + password + '@' + server + ':' + port + '/' + database;
}

export async function startDatabase() {
  const port = localPort();
  const password = credential('pg-admin');
  if (!existsSync(join(clusterPath(), 'PG_VERSION'))) {
    await command('initdb', [
      '-D', clusterPath(), '--username=' + clusterUser, '--pwfile=' + dataPath('pg-admin.key'),
      '--auth-host=scram-sha-256', '--auth-local=scram-sha-256', '--encoding=UTF8', '--locale=C', '--wal-segsize=1'
    ]);
  }
  let started = false;
  const stop = async () => {
    if (started) await command('pg_ctl', ['stop', '-D', clusterPath(), '-m', 'fast', '-w', '-t', '15']);
  };
  try {
    try {
      await command('pg_ctl', ['status', '-D', clusterPath()]);
    } catch (error) {
      if (error.code !== 3) throw error;
      const settings = [
        '-h ' + host, '-p ' + port, '-c max_connections=28', '-c shared_buffers=16MB',
        '-c max_wal_size=24MB', '-c min_wal_size=4MB', '-c unix_socket_directories='
      ].join(' ');
      await launchCluster(settings);
      started = true;
    }
    const cluster = adminClient('postgres', port, password);
    await cluster.connect();
    try {
      await cluster.query('SELECT pg_advisory_lock(624301)');
      await cluster.query('REVOKE CONNECT ON DATABASE postgres, template1 FROM PUBLIC');
      const urls = {};
      for (const service of Object.keys(schemas)) urls[service] = await provision(cluster, service, port, password);
      return { urls, stop };
    } finally {
      await cluster.end();
    }
  } catch (error) {
    try { await stop(); } catch {}
    throw error;
  }
}
