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

## One job per database

A restore and the CI database suite must never run against the same project at
the same time. Both write; when they overlapped on 2026-12-27 the restore landed
on rows a test was creating and left a child row without its parent, and two
suites that both toggle table triggers deadlocked each other.

So every automated job takes the named lock first (`0065_ops_lock.sql`):

```sql
select ops.lock_acquire('staging', 'restore-2026-12-27d', 45);  -- false means busy
select ops.lock_release('staging', 'restore-2026-12-27d');
```

- A restore job takes it before the first replay step and releases it after the
  last: `node scripts/db-lock.mjs acquire <ref> staging restore-<tag>`, and the
  same command with `release` at the end. Exit code 1 means busy — do not write.
- CI takes it before the database step and releases it after; if it is busy the
  job says so and stops instead of writing on top of the other job.
- A lock expires on its own, so a crashed job cannot block the project.
- The lock lives in schema `ops`, not `public`, because a restore starts by
  dropping `public` and a lock that vanished with the reset would protect
  nothing at the one moment it is needed.

After a replay, apply any migration file newer than the backup to the target
before running anything against it: the restored schema is production's, so it
lacks whatever has not reached production yet.

## Replay order

Replay in this order, each step inside one command window:

1. `--reset --only schema --kinds extension,type,sequence,table,constraint,index`
2. `--only schema --kinds function`
3. `--only data --tables <first half>`, then the second half
4. `--only auth --with-auth`
5. `--only schema --kinds foreign-key,trigger,policy,rls,grant` — foreign keys
   come last, after the data, or they reject rows before their parents exist
6. `--only sequences` — move every identity sequence past the restored ids, one
   last time; a sequence left behind makes the next insert collide with a row
   that is already there (this is what broke `audit_events` after a replay)
7. `--only verify --verify`
