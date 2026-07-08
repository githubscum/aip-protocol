<!--
  SPDX-License-Identifier: Apache-2.0
  Copyright (c) 2026 AIP Protocol contributors

  dev-logs/SELECTIVE-DISCLOSURE.md  -  Whitepaper §5.4 companion.

  This document is the design pattern that the dev-logs/ scaffold
  instantiates. It is intended to be folded into the whitepaper as
  §5.4 (Selective disclosure) and into the launch document.
-->

# §5.4 Selective disclosure over a hash-chained, signed audit log

**Version 1.1.0 · 2026-07-08**

This section is the design pattern for the most under-documented
property of AIP: **the audit log is private; the proof is selective;
the disclosure is up to the owner of the log.** It is the pattern the
`dev-logs/` scaffold instantiates.

## The pattern

AIP's headline property is that the audit log is *yours*  -  locally
held, signed by your agent's key, hash-chained, and verifiable
offline by anyone who holds a copy. The corollary is that the log is
*also* private. You do not have to publish it. You do not have to
publish any of it. You can publish as much or as little as you choose,
and the published subset is internally consistent and verifiable.

This is not a corner case. It is the canonical use case for any
system that produces signed, hash-chained, locally-held audit logs.
It is how lawyers, doctors, journalists, regulators, security
researchers, and intelligence agencies all want to use the
technology.

## The dual-log pattern

The simplest implementation is two logs from the same key:

| Property        | Public log                | Private log                |
|-----------------|---------------------------|----------------------------|
| Audience        | anyone                    | author only                |
| Committed?      | yes (in a public repo)    | no (encrypted at rest)     |
| Chain anchor    | independent               | independent                |
| Cryptographic link to the other log | none (by design) | none (by design) |

**There is no cryptographic link between the two logs.** This is the
privacy boundary. A reader of the public log cannot prove that a
private log exists, let alone prove anything about its contents.
The author can show the public log and the public log alone.

The two logs share an Ed25519 key. The public key is published (in
the same repo, in a file like `keys/PUBLIC-AIP-DID.json`). The
private key never leaves the author's machine.

## Projection, not redaction

The author's tool for moving an event from the private log to the
public log is a *projection*  -  the new public entry is a fresh audit
entry, signed live, with its own `entryId`, `entryHash`, and
`signature`. The projection:

1. Reads the private entry.
2. Copies only the fields the author chooses to disclose
   (`summary`, plus whitelisted `payload.*` fields).
3. Writes a new entry to the public log, with a `payload.reissuedFrom`
   block that points to the source entry by ID and hash.
4. The reissued entry's `eventType` is the same as the source. The
   `eventDate` (the date of the underlying event, not the date of
   reissue) is preserved. The `issuedAt` is the actual signing time.

The projection is *not* a field-level redaction of the original. The
original is untouched. The reader of the public log never sees a
"this field was redacted" marker  -  the field simply is not there,
because the public entry was constructed without it.

## Field-level allowlist

A typical projection allowlist:

```javascript
// Keep
'summary'
'payload.disclosureClass'   // 'PUBLIC' or 'SELECTIVE'
'payload.artifact'          // reference to a contemporaneous artifact
'payload.eventDate'         // when the underlying event happened
'payload.notes'            // if disclosureClass is 'PUBLIC'

// Drop
'payload.hostProject'      // anything that names a host context
'payload.contributors'     // named individuals
'payload.commercialContext'
'taskId'                    // always; tasks are private
```

The `disclosureClass` field on a private entry is the author's
explicit declaration of how that entry may be projected. Three
classes:

- **`PUBLIC`**  -  summary and full payload are suitable for the
  public log. Projection is a no-op.
- **`SELECTIVE`**  -  payload has a mix. The author's allowlist
  controls what is projected.
- **`PRIVATE`**  -  the entry is never projected. It lives in the
  private log only. (The `reissue.mjs` script refuses to project
  `PRIVATE` entries by default.)

## The honest bootstrap

Most development logs are bootstrapped *after* the work is done.
This is normal. The honest framing for an audit log is:

> *This log was bootstrapped on DATE. Events dated before this
> date are reconstructed from contemporaneous artifacts (GitHub
> commit history, Zenodo DOI timestamps, OpenTimestamps anchors,
> release tags). The reconstruction is verifiable: each event
> references the underlying artifact in its payload. The chain
> itself is signed live from this date forward; every entry from
> this date onward was committed at the time it happened.*

This is more credible than a backdated chain. A reviewer can read
the bootstrap clause, see that the chain's `issuedAt` matches the
underlying artifact's timestamp, and conclude that the author knows
the difference between *cryptographic proof* and *self-report*.

## Why this matters for AIP adoption

Selective disclosure is the property that makes AIP adoptable in
real-world trust contexts:

- **A regulated enterprise** can run AIP internally and produce a
  signed audit log. When a regulator asks, the enterprise can
  disclose the relevant subset of the log, signed, and prove
  nothing else.
- **A security researcher** can publish a vulnerability report
  with a signed proof-of-concept chain, and disclose only the
  chain entries that prove the vulnerability was found at a
  specific date  -  without disclosing the rest of their work.
- **An agent's owner** can publish a curated timeline of their
  agent's actions (for accountability to a partner, an employer,
  or a public audience) and disclose only what they choose.
- **A protocol author** (the case this scaffold was built for)
  can publish a development log that proves the protocol existed
  at a specific date and evolved along a specific trajectory,
  without disclosing the host product, the commercial context,
  or the contributors.

## The cryptographic guarantee

What the public log proves:

- Every entry was signed by the dev-logs agent's Ed25519 key.
- Every entry references the prior entry's hash, forming a chain.
- No entry has been altered since it was written.
- The chain anchor for any entry is unbroken back to the
  `SESSION_OPEN`.

What the public log does *not* prove:

- That a private log exists.
- That any specific private entry was ever written.
- That the public log is the complete development history of the
  author. (It is a *projection*; the author is free to project more
  entries over time, or to project nothing further.)

This is the right asymmetry. The author is in control. The reader
sees what the author chose to disclose, with cryptographic
confidence in its integrity.

## Implementation in `dev-logs/`

The `dev-logs/` scaffold in this repository is the reference
implementation of the pattern:

- `dev-logs/scripts/init-keys.mjs`  -  generate the Ed25519 keypair,
  write the public DID, gitignore the private key
- `dev-logs/scripts/init-logs.mjs`  -  bootstrap both logs with
  `SESSION_OPEN` entries
- `dev-logs/scripts/append.mjs`  -  append an event to one log
- `dev-logs/scripts/reissue.mjs`  -  project a private entry to the
  public log with field-level allowlist
- `dev-logs/scripts/verify.mjs`  -  verifyChain on one or both logs
- `dev-logs/scripts/dev-timeline.mjs`  -  one-shot scaffold for the
  human-reconstruction entries

See `dev-logs/README.md` for the layout and `dev-logs/keys/README.md`
for key management.

## Future work

- **Multi-agent patterns.** A single signature stream is simple but
  not always appropriate. A multi-agent system may want separate
  agents for "publisher" (signs public entries) and "operator"
  (signs private entries). The pattern is the same  -  two
  independent chains, no link  -  but with two DIDs and two keys.
- **Merkle inclusion proofs.** When the public log is large, a
  reader may want to verify a single entry without downloading
  the whole log. A Merkle tree of entries (with the root
  published alongside the chain anchor) gives O(log n) inclusion
  proofs. This is a v1.2 candidate.
- **Verifiable claims.** A future "claim" primitive could let an
  author publish a *statement about* the private log (e.g.,
  "this entry was created before 2026-07-08") without revealing
  the entry. Combined with OpenTimestamps, this could give a
  zero-knowledge proof of historical authorship. This is a
  v1.2+ research direction.
