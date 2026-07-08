<!--
  SPDX-License-Identifier: Apache-2.0
  Copyright (c) 2026 AIP Protocol contributors

  dev-logs/keys/README.md  -  Key management for the dev-logs DID.
-->

# Keys

This directory holds the Ed25519 keypair for the `aip` agent type that
signs the dev-logs audit chains.

## Files

- **`aip-private-key.json`**  -  *gitignored*. Ed25519 private key in
  JSON form (raw 32-byte seed, base64url-encoded). Never commit.
- **`PUBLIC-AIP-DID.json`**  -  committed. The agent's public DID
  document. Contains:
  - `did`  -  the `did:aip:aip:<base32>` form
  - `controller`  -  the controller's public key, base64url-encoded
  - `verificationMethod`  -  full W3C-style method block
  - `created` / `updated`  -  ISO-8601 timestamps
  - `proof`  -  a self-signed proof binding the public key to the DID

## Generating keys

```bash
node scripts/init-keys.mjs
```

This will:
1. Generate a fresh Ed25519 keypair (or reuse the existing one if
   `aip-private-key.json` is present)
2. Compute the `did:aip:aip:<base32>` DID from the public key
3. Write `aip-private-key.json` (gitignored)
4. Write `PUBLIC-AIP-DID.json` (committed)
5. Print a human-readable summary for the operator

## Key rotation

If the key is compromised or you simply want a fresh one:

```bash
# 1. Back up the old key (offline, encrypted)
cp keys/aip-private-key.json keys/aip-private-key.<old-issuedAt>.bak

# 2. Delete the current key + DID
rm keys/aip-private-key.json keys/PUBLIC-AIP-DID.json

# 3. Re-run init
node scripts/init-keys.mjs
```

**Note on chain continuity:** the dev-logs are signed by a single
`aip` agent. Rotating the key mid-chain would break the existing
chains' signatures. For now, the keys in this directory are intended
to be stable for the life of the v1.1.0 dev-logs. If you rotate,
consider closing the existing sessions and starting new ones with
the new key, then writing a SESSION_OPEN with a "key rotation" event
that references the prior DID.

## Why a single agent, not multiple

For the public log, the "aip" agent is a *signature of authorship*,
not a behavioral actor. Using one stable agent keeps the chain
readable and avoids the "who did this?" question in the public
record. The private log uses the same agent for symmetry  -  the
verifier who eventually gets access to the private log will see a
single signature stream, not a multi-actor timeline.

If you want to model multiple actors (e.g., a separate "publisher"
agent for the public log), see `SELECTIVE-DISCLOSURE.md` §"Multi-
agent patterns".
