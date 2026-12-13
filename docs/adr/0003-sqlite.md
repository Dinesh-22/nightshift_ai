# ADR-0003: Persist operational truth in SQLite

## Status

Accepted

## Context

A single machine must recover task, money and evidence together.

## Considered alternatives

Flat JSON files, append-only event sourcing, Redis or a hosted database.

## Decision

Use better-sqlite3 on local disk, WAL, FULL sync, numbered migrations and short BEGIN IMMEDIATE writes. Persist current state with an ordered event journal. Back up before upgrades.

## Rationale

Transactional claims and snapshots fit one worker. [SQLite transactions](https://www.sqlite.org/lang_transaction.html) specify writer contention.

## Trade-offs

Native dependency and a single writer. Check bundled SQLite for the [WAL reset fix](https://www.sqlite.org/wal.html) in 3.51.3 or a documented patched equivalent.

## Security implications

Private directory, no credentials in rows, restore into quarantine until remote work is reconciled.

## Performance implications

Index eligibility and event cursors. Track lock wait and event-loop delay before changing storage.

## Validation

M6 two-process contention, migration drift, rollback, online backup, restore and integrity tests.

## Revisit conditions

Persistent lock contention, nonlocal storage or unsupported native driver.
