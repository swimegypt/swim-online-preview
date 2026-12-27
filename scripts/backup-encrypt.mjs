#!/usr/bin/env node
// Encrypt a backup directory into a single file before it leaves the machine.
//
// AES-256-GCM, one random key per backup run, key kept in the user's vault and
// never written to the repository or to a log. The output is a tar-like
// container: a JSON header (file list + sizes) followed by the ciphertext.
//
// Usage:
//   node scripts/backup-encrypt.mjs --from <backup dir> --out <file.enc> [--key-file <path>]
//   (the key is 32 random bytes, base64, on one line)

import { createCipheriv, randomBytes } from 'node:crypto';
import { readdirSync, readFileSync, statSync, writeFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';

function arg(name, fallback = undefined) {
  const i = process.argv.indexOf(`--${name}`);
  if (i === -1) return fallback;
  const v = process.argv[i + 1];
  return v && !v.startsWith('--') ? v : true;
}

const from = arg('from');
const out = arg('out');
const keyFile = arg('key-file');
if (!from || !out) {
  console.error('need --from <dir> and --out <file>');
  process.exit(2);
}

function walk(dir, base = dir, acc = []) {
  for (const name of readdirSync(dir)) {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) walk(full, base, acc);
    else acc.push(path.relative(base, full));
  }
  return acc;
}

const key = keyFile
  ? Buffer.from(readFileSync(keyFile, 'utf8').trim(), 'base64')
  : randomBytes(32);
if (key.length !== 32) throw new Error('key must be 32 bytes, base64');

const files = walk(from).sort();
const payload = Buffer.concat(files.map((f) => readFileSync(path.join(from, f))));
const header = JSON.stringify({
  format: 'aquanex-backup-v1',
  created_at: new Date().toISOString(),
  cipher: 'aes-256-gcm',
  files: files.map((f) => ({ name: f, bytes: statSync(path.join(from, f)).size })),
});

const iv = randomBytes(12);
const cipher = createCipheriv('aes-256-gcm', key, iv);
const body = Buffer.concat([cipher.update(payload), cipher.final()]);
const tag = cipher.getAuthTag();

const headerBytes = Buffer.from(header, 'utf8');
const len = Buffer.alloc(4);
len.writeUInt32BE(headerBytes.length, 0);

mkdirSync(path.dirname(out), { recursive: true });
writeFileSync(out, Buffer.concat([Buffer.from('AQNX'), len, headerBytes, iv, tag, body]));

if (!keyFile) {
  // The key is printed once, to be saved in the vault. It is never stored next
  // to the backup: a key beside its ciphertext protects nothing.
  console.log(JSON.stringify({
    out,
    files: files.length,
    bytes: statSync(out).size,
    key_base64: key.toString('base64'),
    note: 'save key_base64 in the vault now; it is not recoverable',
  }, null, 2));
} else {
  console.log(JSON.stringify({ out, files: files.length, bytes: statSync(out).size }));
}
