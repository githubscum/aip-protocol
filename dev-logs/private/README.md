<!--
  SPDX-License-Identifier: Apache-2.0
  Copyright (c) 2026 AIP Protocol contributors

  dev-logs/private/README.md  -  Private log conventions.

  THIS FILE IS COMMITTED, BUT EVERYTHING ELSE IN THIS DIRECTORY IS
  IGNORED. The README exists only to document the convention; the
  private log itself never leaves the author's machine.
-->

# Private log  -  NOT COMMITTED

> **This entire directory is private to the author.** The session
> files, the dev-timeline entries, and any work-in-progress for the
> full development record live here. They are gitignored and
> encrypted at rest on the author's machine.

## Session

```
aip-development-private
```

This is the **complete, unredacted record** of AIP's development.
It includes:

- The full pre-split history (host project, file paths, contributors,
  commercial context)
- Internal design discussions, including ones that didn't make it
  into the public changelog
- Human-reconstruction entries (events dated to when the underlying
  artifact was created, reconstructed from memory at the time of
  writing the entry, and clearly marked with
  `payload.reconstructed: true`)
- Drafts of public entries before they are reissued

## Conventions

- Each entry has `payload.disclosureClass` ∈ {`PUBLIC`, `PRIVATE`,
  `SELECTIVE`} indicating its intended audience.
- `PUBLIC` entries are eligible for `reissue.mjs` projection with no
  redaction.
- `SELECTIVE` entries can be projected with field-level redaction
  (the `reissue.mjs` script reads `payload.disclosureRules` to know
  what to keep and what to drop).
- `PRIVATE` entries are never projected; they live in this log only.

## When to share

The private log is shared on a case-by-case basis, at the author's
discretion. Typical cases:

- An arXiv endorser who has been verified and asks for the full
  record
- A future regulator or auditor who has lawful authority
- A future collaborator who needs full context to evaluate the work
- A future version of the author who needs to reconstruct the
  history

The public log is the default. The private log is the exception.

## Verification

The author can verify the private log with:

```bash
node scripts/verify.mjs private
```

The chain must be green. If it isn't, the entries are no longer
trustworthy  -  investigate, restore from backup, and document the
incident in a new private entry with `eventType: INCIDENT_REPORT`.

## Backup

The private log is the highest-value artifact in the project. Back
it up:

- **Daily**: encrypted sync to a second machine (e.g., via
  age-encrypted rsync to a NAS)
- **Weekly**: offline copy to an encrypted USB drive, stored in a
  physically separate location
- **Per release**: the entire `dev-logs/private/` directory is
  added to the release tarball, but the tarball is itself
  encrypted with a key that is held offline

The public log can always be re-derived from the private log +
the reissue records. The private log is the source of truth.
