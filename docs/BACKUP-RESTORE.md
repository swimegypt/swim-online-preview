# Backup and restore

Everything here runs against a scratch project first. Production is read-only
until a restore has been proven on the copy.

## What a backup contains

`node scripts/db-backup.mjs --ref <project> --out <dir> [--with-auth]`

- `schema.json` — an ordered list of DDL statements (extensions, types,
  sequences, tables, constraints, indexes, functions, foreign keys, triggers,
  views, policies, RLS, grants). Ordered so it can be replayed top to bottom.
- `schema.sql` — the same statements as a readable file.
- `data/<table>.json` — every row of every public table.
- `auth/users.json`, `auth/identities.json` — Supabase Auth users and
  identities, including password hashes. Never commit these.
- `manifest.json` — project ref, time, row count and sha256 per table.

## Restore into a scratch project

```
node scripts/db-restore.mjs --ref <scratch> --from <dir> --reset --only schema
node scripts/db-restore.mjs --ref <scratch> --from <dir> --only auth --with-auth
node scripts/db-restore.mjs --ref <scratch> --from <dir> --only data --truncate --keep-triggers-off
node scripts/db-restore.mjs --ref <scratch> --from <dir> --only schema --kinds trigger
node scripts/db-restore.mjs --ref <scratch> --from <dir> --only verify --verify
node scripts/db-restore.mjs --ref <scratch> --from <dir> --only compare
```

The data phase drops the user triggers, inserts, and puts the triggers back:
audit triggers write `recorded_by` from `auth.uid()`, which is null in a SQL
session, and would otherwise null out the restored values.

The data phase also repairs every sequence from the restored maximum, because
the dump recreates sequences without their `OWNED BY` link and
`pg_get_serial_sequence()` returns null for them.

`--only verify` compares row counts; `--only compare` compares every row.
Both must come back clean before the backup counts as a backup.

## Encryption

```
node scripts/backup-encrypt.mjs --from <dir> --out <file.enc> --key-file <key>
node scripts/backup-decrypt.mjs --in <file.enc> --out <dir> --key-file <key>
```

AES-256-GCM, one random 32-byte key per run, key kept in the user's vault. The
key is never stored beside the ciphertext and never written into the repository.
Round trip is verified by decrypting into a temporary directory and diffing it
against the source directory.
