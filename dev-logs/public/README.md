<!--
  SPDX-License-Identifier: Apache-2.0
  Copyright (c) 2026 AIP Protocol contributors

  dev-logs/public/README.md  -  What is in the public log.
-->

# Public log

The public log is the **canonical, world-readable record of AIP's
development history**. It is signed, hash-chained, and verifiable
by anyone using `node scripts/verify.mjs public`.

## Session

```
aip-protocol-timeline
```

The session opens on 2026-07-08 with a `SESSION_OPEN` entry that
includes an honest bootstrap clause:

> *This log was bootstrapped on 2026-07-08. Events dated before
> this date are reconstructed from contemporaneous artifacts
> (GitHub commit history, Zenodo DOI timestamps, OpenTimestamps
> anchors, release tags). The reconstruction is verifiable:
> each event references the underlying artifact in its payload.
> The chain itself is signed live from 2026-07-08 forward; every
> entry from this date onward was committed at the time it
> happened.*

## What goes in this log

- Releases (with reference to the release commit SHA, the tag, the
  Zenodo DOI, the OTS proof)
- Whitepaper and spec edits (with reference to the commit SHA)
- License changes
- Major version milestones
- Public acknowledgments
- AIP protocol design decisions that are not pre-split or
  host-specific (i.e., things you would write in a public
  changelog)

## What does NOT go in this log

- Pre-split context (the host project from which AIP was extracted)
- Internal naming, file paths, or contributor rosters of the
  host project
- Anything that names a specific commercial relationship
- Anything that reveals competitive strategy or product roadmap
  beyond what is already public
- Private human-reconstruction entries that have not been
  reissued via `reissue.mjs` with redacted payloads

The full record of these excluded events lives in the private log
(`../private/`), which never leaves the author's machine.

## Verification

Anyone can verify the public log:

```bash
git clone https://github.com/githubscum/aip-protocol
cd aip-protocol
npm install
node dev-logs/scripts/verify.mjs public
```

This walks the chain, recomputes each `entryHash`, and verifies
each Ed25519 signature against the published public key in
`keys/PUBLIC-AIP-DID.json`. A green output means: every entry was
signed by the `aip` agent's key, every chain link points to the
prior entry's hash, and no entry has been altered since it was
written.

## Reissuing from the private log

A new public entry can be created from a private entry via:

```bash
node scripts/reissue.mjs <privateEntryId>
```

The `reissue.mjs` script reads the private entry, copies only the
fields the author chooses to disclose (`summary` and a redacted
`payload`), and writes a fresh entry to the public log. The new
public entry has its own `entryId`, `entryHash`, and `signature`.
The redaction is at the *entry-creation* layer, not the
*field-mutation* layer. The public log never holds a "this field
was redacted" marker; the field simply isn't there.
