<!--
  SPDX-License-Identifier: Apache-2.0
  Copyright (c) 2026 AIP Protocol contributors

  PDLC for examples/openclaw.

  This document is a handoff for an autonomous agent (Claude CLI or
  equivalent) to execute. Read it in full before doing anything. Do
  not edit src/; do not edit docs/; do not commit secrets; do not run
  npm publish. Do not add Python, Docker, or a separate database.
-->

# PDLC — `examples/openclaw`

## Purpose

Scaffold `examples/openclaw/`: a runnable demonstration that two
OpenClaw personal-AI instances, on the same LAN, can discover each
other, perform a mutual AIP-signed handshake, recognize
complementary skills via a published manifest, and delegate a
calendar read from one instance to the other with cryptographic
attestation and a hash-chained audit trail on both sides.

AIP runs **alongside** OpenClaw, not inside it. OpenClaw is a black
box the user already runs. This example never patches, forks, or
imports OpenClaw's source. It uses OpenClaw's documented public
surface (JSON-RPC over WebSocket: `agent`, `agent.identity.get`,
`agents.list`) only as a stimulus for an AIP bridge process that
sits alongside the OpenClaw workspace.

## Threat model (the demo's reason for existing)

Scenario: a user has two OpenClaw instances on the same LAN, owned
by two different people (or two contexts of the same person).
Instance A needs to read a calendar; instance B holds the
calendar's OAuth token. A cannot use B's OAuth directly; A has no
trust relationship with B's user; B will not execute arbitrary
requests from arbitrary peers.

The example demonstrates:

1. **A's request is provably from A.** B verifies A's signature
   on a `TaskEnvelope` before doing any work. A cannot later deny
   sending the request.
2. **B's response is provably from B.** A verifies B's signature
   on a `ResultEnvelope` before acting on the data. B cannot
   later deny executing the task.
3. **A and B are not impersonable.** Each holds a long-lived
   Ed25519 key bound to an `AgentDID` of the form
   `did:aip:<type>:<base32>` per AIP spec §5.1. The handshake
   exchanges and verifies both DIDs.
4. **Both sides can prove what happened after the fact.** Each
   side appends to its own local hash-chained JSONL audit log
   (per AIP spec §10). Either side can hand its log to anyone —
   the other user, a regulator, a future auditor — and that
   person can re-verify the chain locally. No third party
   hosts, aggregates, or witnesses the log; the math is the
   witness. See "How verification works" below for the step-by-
   step path a verifier walks.

This is a property OpenClaw does not provide today — its docs
describe a single-gateway multi-agent model and do not document
cross-instance identity or audit reconciliation. AIP fills that
gap as an external integration. The example is honest about this
in the README.

## How verification works

This is the step-by-step path a verifier walks after the
collaboration is over. It is intentionally explicit so the
property claim in the threat model is reproducible, not
aspirational.

1. **Each bridge writes to its own local log file.** The
   example uses one log file per bridge, with paths set via
   the `AIP_AUDIT_LOG_PATH` environment variable so A and B
   never share a log file. The logs are JSONL (one JSON object
   per line). They live on the bridge's host filesystem. There
   is no remote server, no aggregator, no shared database, no
   consensus mechanism. The location of A's log and the
   location of B's log are unrelated.

2. **Each entry in the log is signed and chained.** Per AIP
   spec §10, every entry contains:
   - `signature`: an Ed25519 signature over the canonical-JSON
     (RFC 8785) form of the entry body, made by the bridge's
     private key.
   - `previousHash`: the SHA-256 hex digest of the previous
     entry's canonical body, or `null` for the first entry in
     a session.
   - `entryHash`: the SHA-256 hex digest of *this* entry's
     canonical body (computed before signing).
   The chain is therefore a doubly-anchored structure: every
   link points back to the prior link's hash, and every link
   is signed by whoever wrote it.

3. **The log is self-contained.** No external state is needed
   to verify it. There is no sidecar database, no Merkle root
   anchored in a transparency log, no blockchain, no witness
   server. Everything required to verify any entry is in the
   entry itself plus the prior entries in the same log file.

4. **A verifier is anyone who has a copy of the log.** That
   can be the bridge's owner, the other user in the
   collaboration, a regulator, an arbitrator, or a future
   auditor reading the file years later. The verifier needs:
   - the JSONL log file (or both log files, if verifying a
     cross-bridge interaction),
   - the bridge's public key (to verify the Ed25519 signatures
     on each entry — this is published in the bridge's
     `AgentDID` document per spec §5.1),
   - the ability to call `verifyChain(sessionId)` from
     `src/auditLog.js` (or the equivalent checks manually:
     recompute each `entryHash` from the canonical body, walk
     the `previousHash` chain, and verify each `signature`
     against the bridge's public key).

5. **What the verifier checks.** The verifier walks the log
   from the first entry of a session (where `previousHash` is
   `null`, event type `SESSION_OPEN`) to the last entry, and
   for each entry confirms:
   - the `signature` is valid for the entry body, given the
     bridge's public key,
   - the `entryHash` matches a fresh SHA-256 of the canonical
     entry body,
   - the `previousHash` matches the previous entry's
     `entryHash` (or is `null` for the first entry).
   If any check fails, the chain is broken at that entry.
   `verifyChain` returns `false` and reports the first
   inconsistent entry. A broken chain is unambiguous evidence
   of tampering or forgery.

6. **What the verifier learns.** After `verifyChain` returns
   `true`, the verifier knows, for every entry in the session:
   - *who* wrote it (the signature ties it to a specific
     bridge's Ed25519 key, which is bound to a specific
     `AgentDID`),
   - *what* the entry claims happened (the entry's `body`
     describes the event in plain JSON),
   - *that the chain has not been altered* since the entry
     was written.
   The verifier does **not** learn the calendar contents. The
   audit log records that a delegation happened, not the data
   the delegation returned. The data itself is in the
   `ResultEnvelope`, which is verified separately against the
   responder's signature if and when the parties choose to
   share it.

7. **What the verifier does *not* need.** They do not need
   access to the other bridge's log to verify their own
   bridge's log. They do not need a network connection. They
   do not need to trust the bridge that wrote the log. They
   do not need a timestamp authority. They do not need a
   third-party timestamp or witness. The verification is a
   pure function of the log file and the bridge's public key.

8. **What this does and does not protect against.** This
   protects against retroactive tampering with a log someone
   has a copy of, and against forgery of entries (because the
   signature binds each entry to the bridge's key). It does
   *not* protect against a bridge whose private key is
   compromised at the time of writing — that bridge can sign
   fraudulent entries and the chain will verify fine. Key
   compromise is a separate problem handled by key rotation
   per spec §3.4 (the DID stays stable across rotations, but
   the verification key changes, and there is a 30-day grace
   period per §14.2). It also does not protect against a
   bridge that *refuses to write* an entry — but the
   `MessageEnvelope` protocol means every cross-boundary
   action has a signed envelope that the counterparty can
   keep as an independent record.

9. **Cross-bridge verification.** To reconstruct the full
   collaboration from both sides' logs, the verifier asks
   each bridge for a copy of its log. The verifier then walks
   each chain independently, confirms each is intact, and
   matches entries across logs by `sessionId` and `taskId`
   (both are part of the entry body and are part of the
   signed envelope). A complete cross-bridge reconciliation
   is a planned follow-on to this example; the data model
   already supports it, but the example does not implement
   it.

10. **Plain-language summary.** Each bridge keeps its own
    tamper-evident diary. The diary is signed and chained so
    any change breaks the chain. Anyone with a copy of the
    diary and the bridge's public key can check the diary by
    themselves, on their own machine, without asking anyone's
    permission, without trusting the bridge that wrote it,
    and without revealing the diary's contents to anyone
    they don't already share them with.

## Integration boundary (do not violate)

- **Do not modify** any file in `src/`, `tests/` (the protocol
  tests), `circuits/`, `docs/`, or `package.json` at the repo
  root.
- **Do not import** any file from `openclaw/...` — the OpenClaw
  package is **not** a dependency. This example simulates the
  parts of OpenClaw we touch.
- **Do** import from `../../src/index.js`. This is the only
  sanctioned dependency for the example.
- **Do** write all example artifacts under `examples/openclaw/`.
- The OpenClaw Agent Protocol surface we exercise is documented at
  `https://openclaw-openclaw.mintlify.app/api/agent-protocol` and
  uses JSON-RPC 2.0 over WebSocket. The example does not need a
  real OpenClaw install to run — a stub of the relevant methods
  is part of the scaffold (see `src/openclawStub.js`).

## What the example does not claim

The README must state these explicitly:

- This is an integration alongside OpenClaw, not a fork, patch,
  or upstream contribution.
- Cross-instance agent-to-agent collaboration is not a
  documented OpenClaw feature. This example shows AIP providing
  that capability externally; it does not imply OpenClaw
  supports it natively.
- The example uses synthetic data (`fixtures/calendar.json`). No
  real OAuth tokens, no real calendar access, no real network
  calls to OpenClaw.
- Discovery in the example is a stub function. A real deployment
  would use mDNS / Bonjour on the LAN. The stub is honest about
  this and is the only stubbed piece.
- ZK attestation is scaffolded for a later iteration but is **not**
  exercised in this example. Ed25519 signatures on envelopes are
  sufficient for the threat model above.

## Acceptance criteria (binary, automatable)

All of the following must be true at end of execution:

1. `examples/openclaw/package.json` exists and is valid; running
   `npm test` from inside the directory exits 0.
2. `examples/openclaw/PDLC.md` (this file) exists and is unchanged.
3. `examples/openclaw/README.md` exists and contains: the threat
   model, the integration boundary, the run command, the demo
   transcript path, and a "what this does and does not claim"
   paragraph.
4. `examples/openclaw/manifest.example.json` exists with at least
   two contrasting sample manifests (one with a `calendar.read`
   skill, one without) so the skill-matching demo is reproducible.
5. The test suite contains **at least** the following four
   `node --test` cases, all passing:
   - `tests/handshake.test.js` — two bridges complete a mutual
     handshake; the resulting `MessageEnvelope` verifies with
     `verifyMessageEnvelope` from `src/messageEnvelope.js`.
   - `tests/skillMatcher.test.js` — given two manifests, the
     matcher returns the responder with the higher score for a
     given task. Includes a sub-case for threshold rejection.
   - `tests/delegation.test.js` — a signed `TaskEnvelope` is sent
     from bridge A to bridge B; B verifies A's signature, executes
     the task against the fixture, returns a signed
     `ResultEnvelope`; A verifies B's signature. A tampered
     envelope is rejected.
   - `tests/auditChain.test.js` — after a successful round trip,
     `verifyChain(sessionId)` from `src/auditLog.js` returns true
     on both bridges' local logs. A tampered entry is detected.
6. `examples/openclaw/transcript.txt` exists, generated by running
   `npm run demo`, and shows a human-readable round trip:
   manifest exchange, skill match, task delegation, result
   verification, audit append. The transcript must include the
   AgentDIDs of both bridges and the sessionId used.
7. No secrets, no real OAuth tokens, no real calendar data. The
   calendar read is satisfied by `examples/openclaw/fixtures/
   calendar.json` (a small synthetic fixture committed to the
   repo).

## Artifact list (what to write)

The example must write the following files (paths are relative
to `examples/openclaw/`):

```
PDLC.md                 (this file, already present at start)
README.md
package.json
transcript.txt          (produced by npm run demo)
manifest.example.json
fixtures/calendar.json
src/agentA.js           (bridge A: identity, manifest, bridge process)
src/agentB.js           (bridge B: same shape, different DID + manifest)
src/bridge.js           (mutual handshake + envelope send/receive)
src/manifest.js         (manifest schema, sign/verify)
src/skillMatcher.js     (deterministic score function)
src/openclawStub.js     (minimal OpenClaw JSON-RPC surface, documented as stub)
src/audit.js            (writes to AIP audit log, per-bridge log path)
tests/handshake.test.js
tests/skillMatcher.test.js
tests/delegation.test.js
tests/auditChain.test.js
```

No other files. No `Dockerfile`, no `docker-compose.yml`, no
Python, no `policies.yaml`, no separate SQLite database. The audit
log uses AIP's existing JSONL format from `src/auditLog.js`.

## Skill-matcher scoring rule (locked, do not change)

The example must implement exactly this rule in
`src/skillMatcher.js`:

```js
// scoreManifest(responderManifest, task) -> number in [0.0, 1.0]
//
//   1. exact match on task.skill against manifest.skills[].name
//        → 1.0
//   2. case-insensitive substring match of task.skill in
//      manifest.skills[].name or manifest.skills[].description
//        → 0.7
//   3. tag overlap (Jaccard) between task.tags and
//      manifest.skills[].tags, multiplied by 0.6
//        → up to 0.6
//   4. otherwise
//        → 0.0
//
// Threshold: 0.5. Below threshold → no delegation.
```

The function must be pure, deterministic, and exported. Tests
must cover at least one case per branch and the threshold.

## Mutual handshake flow (locked)

1. Each bridge holds a long-lived Ed25519 key, generated via
   `getOrCreateAgentDID` from `src/agentDid.js`. The DID is of
   the form `did:aip:<type>:<base32>` per spec §5.1.
2. On LAN discovery (the example simulates this — the
   `openclawStub` exposes a method that returns a peer; in a real
   deployment this would be mDNS), each side builds a
   `MessageEnvelope` of `messageType: "handshake.request"` and
   `messageType: "handshake.response"`.
3. Each envelope is signed via `createMessageEnvelope` and
   verified via `verifyMessageEnvelope` (both from
   `src/messageEnvelope.js`). Canonical JSON per RFC 8785.
4. Each envelope's `body` contains the sender's manifest (a
   `manifest.example.json` instance, signed by the sender).
5. After both envelopes verify, each bridge records a
   `SESSION_OPEN` audit entry via `writeAuditEntry` from
   `src/auditLog.js`. `previousHash` is `null` for the first
   entry per spec §10.2.
6. The handshake is "mutual" because both sides independently
   verify the other's signature; neither side proceeds without
   verification. A failed verification produces a
   `governance_violation`-style error envelope and a
   `security_alert` audit entry.

## Delegation flow (locked)

1. Bridge A receives a request from its local OpenClaw instance
   (the stub). The request names a skill and a task.
2. A runs `scoreManifest` against each known peer's manifest
   (from the earlier handshake). The highest scorer above the
   threshold is selected.
3. A builds a `TaskEnvelope` via `createTaskEnvelope` from
   `src/taskEnvelope.js`, with `delegationChain` starting as A's
   own record. The body is signed.
4. A sends the envelope to B over a local WebSocket (A and B
   listen on localhost ports; port numbers are configurable in
   `package.json`).
5. B calls `verifyMessageEnvelope`. If verification fails, B
   emits a `governance_violation` error envelope back to A and
   writes a `security_alert` audit entry.
6. On success, B executes the task against the local fixture
   (`fixtures/calendar.json`) and returns a signed
   `ResultEnvelope` via `createResultEnvelope` from
   `src/resultEnvelope.js`.
7. A verifies the result, writes a `task_complete` audit entry,
   and returns the result to its local OpenClaw instance.
8. Both bridges append the relevant entries to their local audit
   logs throughout. At the end of the demo,
   `verifyChain(sessionId)` must return true on both sides.

## Step-by-step (the agent's checklist)

1. **Confirm boundary.** Confirm `src/`, `tests/`, `docs/` exist
   and are untouched at start. If anything outside `examples/` is
   dirty, stop and report.
2. **Scaffold files.** Create the artifact list with empty or
   placeholder content where needed. Do not implement yet.
3. **Implement `src/manifest.js`.** Manifest schema, sign,
   verify. Reuses `sign`/`verify` from `src/agentDid.js`.
4. **Implement `src/skillMatcher.js`.** Exact rule above. Pure
   function, exported.
5. **Implement `src/openclawStub.js`.** Minimal WebSocket server
   that responds to JSON-RPC methods: `agent` (echoes back with a
   synthetic reply), `agent.identity.get`, `agents.list`.
   Documented as a stub, not as OpenClaw.
6. **Implement `src/agentA.js` and `src/agentB.js`.** Each:
   calls `getOrCreateAgentDID`, listens for its local OpenClaw
   stub, runs the bridge, writes to its own audit log via
   `writeAuditEntry` from `src/auditLog.js`. Per-bridge log
   path: `AIP_AUDIT_LOG_PATH` env var, distinct for A and B.
7. **Implement `src/bridge.js`.** Handshake, manifest exchange,
   score, delegate, verify, return.
8. **Implement tests.** Four test files per the acceptance
   criteria above. Use `node --test` (no Jest, no Mocha).
9. **Implement `src/audit.js`.** Thin wrapper that calls
   `writeAuditEntry` with the right `sessionId`, `eventType`,
   and `actorAgentType` for each step.
10. **Write `manifest.example.json` and `fixtures/calendar.json`.**
    Two contrasting manifests; one small calendar fixture (a
    couple of free/busy slots for a fake week).
11. **Run `npm test`.** All four suites must pass. If any fail,
    fix; do not paper over.
12. **Run `npm run demo`.** Generates `transcript.txt` showing
    the round trip.
13. **Run the chain verification.** The demo script must call
    `verifyChain` on both logs and print the result. Both must
    return true.
14. **Print summary.** A 10-line summary of what was built, what
    tests pass, and a list of files written.

## What the README must contain

A successful README has these sections, in this order, none
optional:

1. **Threat model** (4–8 lines): the specific scenario, the
   specific attacker, the specific property the example
   demonstrates.
2. **What this is and is not** (5–10 lines): an explicit statement
   that this is an integration alongside OpenClaw, not a fork or
   patch; a statement that cross-instance collaboration is not a
   documented OpenClaw feature and that this example demonstrates
   AIP filling that gap, not OpenClaw providing it.
3. **Run** (copy-pastable commands): install, test, demo.
4. **Limitations** (5–10 lines): stubbed OpenClaw, synthetic
   fixture, no real OAuth, no real mDNS in the demo (just a stub
   discovery function), no ZK attestation in this example (it's
   scaffolded for a later iteration).

## Out of scope (explicit)

- Editing `src/`, `tests/` (the protocol tests), `circuits/`,
  `docs/`, or the root `package.json`.
- Importing any `openclaw/...` package.
- Any new dependency beyond what `package.json` already declares
  at the repo root.
- Python, Docker, Docker Compose, OPA, separate SQLite, or any
  policies.yaml file.
- Cycle / rhythm bookkeeping files (`cycle_status.json`,
  `CYCLE.md`, resume tokens, wall-clock budgets). Those are
  separate from this example.
- Building cycle 2 (audit reconciliation) or any future
  iteration. This PDLC is for one deliverable: the
  `examples/openclaw/` example.

## Notes for the agent (non-binding)

- If you find yourself about to edit `src/`, stop. That's a
  different task.
- If you find yourself writing a Dockerfile, stop. Out of scope.
- If you find yourself writing more than ~600 lines of code
  total across the example, stop and surface that. The example
  is meant to be small.
- If the OpenClaw docs you've internalized turn out to be wrong,
  document the divergence in the README under "Limitations" —
  don't paper over it. The example is honest about what it
  actually does.
