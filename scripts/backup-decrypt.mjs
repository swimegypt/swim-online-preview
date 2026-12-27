#!/usr/bin/env node
// Decrypt a backup produced by scripts/backup-encrypt.mjs.
//
// Usage:
//   node scripts/backup-decrypt.mjs --in <file.enc> --out <dir> --key-file <path>

import { createDecipheriv } from 'node:crypto';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';

function arg(name) {
  const i = process.argv.indexOf(`--${name}`);
  return i === -1 ? undefined : process.argv[i + 1];
}

const input = arg('in');
const outDir = arg('out');
const keyFile = arg('key-file');
if (!input || !outDir || !keyFile) {
  console.error('need --in, --out and --key-file');
  process.exit(2);
}

const raw = readFileSync(input);
if (raw.subarray(0, 4).toString() !== 'AQNX') throw new Error('not an aquanex backup');
const headerLen = raw.readUInt32BE(4);
const header = JSON.parse(raw.subarray(8, 8 + headerLen).toString('utf8'));
let p = 8 + headerLen;
const iv = raw.subarray(p, p + 12); p += 12;
const tag = raw.subarray(p, p + 16); p += 16;
const body = raw.subarray(p);

const key = Buffer.from(readFileSync(keyFile, 'utf8').trim(), 'base64');
const decipher = createDecipheriv('aes-256-gcm', key, iv);
decipher.setAuthTag(tag);
const payload = Buffer.concat([decipher.update(body), decipher.final()]);

let offset = 0;
for (const file of header.files) {
  const target = path.join(outDir, file.name);
  mkdirSync(path.dirname(target), { recursive: true });
  writeFileSync(target, payload.subarray(offset, offset + file.bytes));
  offset += file.bytes;
}
console.log(JSON.stringify({ out: outDir, files: header.files.length, created_at: header.created_at }));
