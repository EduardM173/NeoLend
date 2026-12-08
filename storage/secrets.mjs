import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

export function dataPath(...parts) {
  return resolve(process.env.NEOLEND_DATA_DIR || '.data', ...parts);
}

export function secret(name, generate) {
  mkdirSync(dataPath(), { recursive: true });
  const path = dataPath(name);
  try {
    return readFileSync(path);
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  try {
    writeFileSync(path, generate(), { flag: 'wx', mode: 0o600 });
  } catch (error) {
    if (error.code !== 'EEXIST') throw error;
  }
  return readFileSync(path);
}

export function encryptedStorage(service) {
  const key = secret(service + '-aes.key', () => randomBytes(32));
  return {
    encrypt(value) {
      const nonce = randomBytes(12);
      const cipher = createCipheriv('aes-256-gcm', key, nonce);
      const ciphertext = Buffer.concat([cipher.update(JSON.stringify(value)), cipher.final()]);
      return Buffer.concat([nonce, cipher.getAuthTag(), ciphertext]).toString('base64');
    },
    decrypt(value) {
      const buffer = Buffer.from(value, 'base64');
      const decipher = createDecipheriv('aes-256-gcm', key, buffer.subarray(0, 12));
      decipher.setAuthTag(buffer.subarray(12, 28));
      return JSON.parse(Buffer.concat([decipher.update(buffer.subarray(28)), decipher.final()]));
    }
  };
}
