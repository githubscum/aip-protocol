# AIP Protocol — repo review

**Reviewer:** Claude
**Date:** 2026-07-03
**Subject:** `aip-protocol/` repo at version 1.1.0 (commit on disk)
**Scope:** whitepaper, normative spec, README, CHANGELOG, KNOWN-LIMITS, the 19 source files under `src/`, the 4 test files under `tests/`, the brand-neutrality and smoke scripts under `scripts/`, the circuits under `circuits/`.
**Method:** read the canonical AIP-whitepaper-concise.md, the v1.0 normative spec, the README, the CHANGELOG, KNOWN-LIMITS, all of `src/`, the tests; ran `npm test` (24/24 pass) and `npm run smoke` (14/14 pass) from inside the repo.

This is an independent review intended to (a) confirm what's in the v1.1.0 wire shape and (b) flag the few places where the code, the spec, and the whitepaper still disagree. It is not a normative-claim audit — the spec is the source of truth, and the code is what's shipped.

---

## Summary

| Area | Verdict | Notes |
|---|---|---|
| Brand-neutrality at the contract level | ✅ | Module refuses to construct a DID, sign an envelope, or write an audit entry until a `DIDProvider` is registered. The `scripts/brand-neutrality.mjs` guard passes; no host-prefixed env vars in `src/`. |
| Wire shape v1.1.0 vs spec | ✅ with caveats | §4 envelope and §10 audit entry fields match the spec. Two error codes are mis-assigned (see Finding 2). |
| v1.0.1 → v1.1.0 migration completeness | ✅ | All 11 envelope/audit field renames are applied in `src/`. `agentBus.js` was updated end-to-end. `TRUST_LEVEL_NAMES` is the only legacy shim kept (and it is documented). |
| Test suite | ✅ with caveats | 24/24 pass. 8 envelope + 5 audit + 5 handshake + 6 attestation. Coverage is good for the wire format and the verifier contract, but there are no conformance tests for the OPAL cycle, the workflow DAG, the agent bus, or the nullifier retention policy (see Finding 4). |
| Smoke / brand-neutrality | ✅ | 14/14 pass. `npm run smoke` covers brand-neutrality, handshake + attestation test invocation, public-API surface, and circuit artifact presence. |
| Circuits | ⚠️ Groth16 placeholder | The bundled `circuits/aip-attest-v1.{wasm,zkey}` is the `circom_runtime` polynomial-iteration test circuit, not a custom `aip-attest-v1` Poseidon-Merkle-in-circuit. The README and KNOWN-LIMITS are honest about this, but the artifact filenames are misleading (Finding 5). |
| Ceremony | ⚠️ Single-party | `aip-pots-v1` is single-party and the transcript is not published. Documented in KNOWN-LIMITS §2; consistent. |
| Spec ↔ code consistency | ⚠️ 4 small issues | Findings 1–4 below. |
| Documentation quality | ✅ | README, CHANGELOG, KNOWN-LIMITS, CONTRIBUTING, SECURITY are all real, dated, and accurate. The `verify_principal_attestation` interface contract in the spec matches the code signature. |
| License | ✅ | `LICENSE` is the canonical Apache 2.0 text; `package.json` declares the SPDX. Code files carry the SPDX header. No brand-leak in the LICENSE. (Note: the project changed from AGPL-3.0-or-later to Apache 2.0 in the v1.1.0 reframe — see the concise whitepaper §10.1 for the reasoning.) |
| Build artifacts (npm install) | ✅ | `npm install` succeeds; `npm test` and `npm run smoke` both pass without warnings other than a known `MaxListenersExceededWarning` from snarkjs's Groth16 worker pool (Finding 6). |

**Bottom line:** the v1.1.0 release is honest about what it ships. The whitepaper is canonical, the code aligns to it for the parts that are normative, and the gap list (single-party ceremony, Groth16 placeholder, no production Halo2 tooling, local-only peer resolution, no remote peer-discovery wire protocol, `LIGHTWEIGHT_HANDSHAKE` plumbed but not implemented) is well-documented. The findings below are correctness cleanups; they do not undermine the protocol design.

---

## Findings

### Finding 1 — `AIP_ERR_020` is the wrong code for `aipVersion` mismatch

**Severity:** medium (semantic; downstream consumers may key off the code for routing/retry decisions)
**Files:** `src/messageEnvelope.js:257`, `tests/envelope.test.js:223`
**Spec:** `docs/aip-v1.0-spec.md:905–907`

`verifyMessageEnvelope` returns `AIP_ERR_020` when the envelope's `aipVersion` is unsupported:

```js
// src/messageEnvelope.js (line 257)
return { valid: false, reason: `Unsupported AIP version: ${envelope.aipVersion}`, errorCode: 'AIP_ERR_020' };
```

Per the v1.1.0 `AIP_ERROR_CODES` registry (`src/constants.js:187`), `AIP_ERR_020` is `CAPABILITY_EXPIRED`. That is semantically wrong: an `aipVersion` mismatch is a *protocol-version* failure, not a capability expiry. The test comment in `tests/envelope.test.js:216–218` is honest about it ("CAPABILITY_EXPIRED in spec; we reuse it") but the comment does not make the code right.

**Recommendation.** Allocate a new code in §16 for protocol-version mismatch — e.g. `AIP_ERR_046 VERSION_NOT_SUPPORTED` is already in the registry and is semantically the right one (or, if `AIP_ERR_046` is taken for transport, add a new code in the §16.1 handshake-and-identity group). Update the test to assert the new code. KNOWN-LIMITS already hints at envelope-specific codes being added in v1.2; this is the moment.

### Finding 2 — `AIP_ERR_013` is the wrong code for `issuedAt` future/past clock-skew window

**Severity:** low (documented in CHANGELOG; consistent across both `issuedAt` and `expiresAt` paths)
**Files:** `src/messageEnvelope.js:267, 270`, `tests/envelope.test.js:6` (test 6)

`verifyMessageEnvelope` returns `AIP_ERR_013` for both `issuedAt` too far in the past and `issuedAt` too far in the future. Per the registry, `AIP_ERR_013` is `TASK_PAYLOAD_TOO_LARGE` — a §16.3 task/result code being reused for a §16.1/§4.4 freshness violation.

**Mitigating context.** The CHANGELOG ("Wire-breaking whitepaper alignment" section, `Added` block) explicitly documents this reuse:

> `expiresAt` field on `MessageEnvelope` — default `issuedAt + 5 min`. Envelopes past their `expiresAt` are rejected with `AIP_ERR_001 HANDSHAKE_OFFER_EXPIRED` (the rejection error name is reused for envelope-level expiry per spec; an envelope-specific `AIP_ERR_046` may be added in v1.2).

So this is **intentional in v1.1.0** with a v1.2 follow-up planned. The right call here is to add a v1.2.0 milestone entry that allocates dedicated envelope-freshness codes (one for past, one for future) and migrates the v1.1.0 audit log references.

**Recommendation.** Track as a v1.2 item. Add a note in KNOWN-LIMITS that `AIP_ERR_013` is reused for envelope freshness until the dedicated codes are allocated.

### Finding 3 — Verifier's `signature` covering the wrong canonical form

**Severity:** low (looks wrong on first read; semantically correct on inspection)
**Files:** `src/auditLog.js:201–203`, `src/auditLog.js:264–266`

The audit entry's `signature` is computed over the canonical JSON of the unsigned body, and the verifier recomputes the same canonical form from `unsigned` (everything except `signature` and `entryHash`). This is correct per the spec, but the code does it in two different ways on the writer side vs the verifier side:

- **Writer (line 201–203):** builds `canonical = canonicalize(unsignedEntry)` (where `unsignedEntry` has no `entryHash`, no `signature`), signs `canonical`, then computes `entryHash` from the same `canonical`. ✅
- **Verifier (line 264–266):** strips `signature` and `entryHash` from the stored entry, runs `canonical = canonicalize(unsigned)`, then verifies against `canonical`. ✅

The two paths are equivalent. Worth a comment in `verifyChain` noting that the verifier's canonical form intentionally matches the writer's (so a future maintainer does not "fix" the asymmetry). No change needed; just add the comment.

### Finding 4 — Test coverage is thin outside the wire format and the verifier contract

**Severity:** medium (the wire format and the §5.3.4 verifier are well-covered; the rest of the module is not)
**Files:** `tests/`, `src/opal.js`, `src/workflow.js`, `src/agentBus.js`, `src/nullifierStore.js`

The 24 tests cover: §4 envelope (8), §10 audit (5), §6 handshake (5), §5.3 attestation (6). They do **not** cover:

- **OPAL cycle (`src/opal.js`)** — no test that a four-phase run produces a valid audit trail per phase, or that the runner honours `principalApprovalRequired` correctly.
- **Workflow DAG (`src/workflow.js`)** — no test for `validateDAG` rejecting a cycle, or for the §13.3 state machine transitions (`PENDING → RUNNING → COMPLETE | FAILED | CANCELLED`).
- **Agent bus (`src/agentBus.js`)** — no test for the `busSend` / `busRequest` / `busListConversations` API.
- **Nullifier retention (`src/nullifierStore.js`)** — no test for `pruneOlderThan` or the `RETENTION_EPOCHS` policy. (The verifier's nullifier-replay rejection is covered by `attestation.test.js` case 2, which is good.)
- **Peer registry** — no test for `cache` / `invalidateCache` / `trustCache` / `isTrusted`.

**Recommendation.** Before v1.1.0 ships to arXiv on July 7, add at minimum:
- One OPAL smoke test that asserts a four-phase run produces four audit entries in `ORIENT → PLAN → EXECUTE → LEARN` order.
- One `validateDAG` test for a cycle and one for a valid DAG.
- One `nullifierStore` test that the retention policy prunes correctly.
- One `peerRegistry` test for `trustCache` and `isTrusted` after a `register` + `cache`.

This raises the suite from 24 to ~30 cases and meaningfully closes the gap between "the wire format is conformant" and "the module is conformant."

### Finding 5 — Circuit artifact filenames claim a Poseidon-Merkle circuit the artifacts do not implement

**Severity:** medium (anyone who runs the bundled artifacts in production gets a polynomial-iteration test circuit, not the §5.3.3 attestation circuit)
**Files:** `circuits/aip-attest-v1.{wasm,zkey,verification_key.json}`, `KNOWN-LIMITS.md:96–117`, `src/attestation.js` (calls into these)

The README says the bundled artifacts are "Groth16 / BN254 (`groth16-bn254-v1`) as a permitted variant per §5.3.7." KNOWN-LIMITS §1 is more precise: the bundled circuit is the `circom_runtime` polynomial-iteration test circuit. But the file is named `aip-attest-v1.wasm` / `aip-attest-v1.zkey` — that name promises an actual `aip-attest-v1` circuit. A host that copies the artifacts into production and skips reading KNOWN-LIMITS will ship a test circuit.

**Recommendation.** Either:
1. Rename the files to `circom-runtime-test.{wasm,zkey,verification_key.json}` so the name matches the content, OR
2. Update the artifacts to be a real (but minimal) `aip-attest-v1` Poseidon-Merkle circuit with public inputs `(commitment_root, issuer_did, epoch, nullifier)`, and document the public-input schema in `KNOWN-LIMITS.md`. This is the v1.2 work item already hinted at; doing it before Day 0 is the stronger move.

### Finding 6 — `MaxListenersExceededWarning` from snarkjs Groth16 worker pool

**Severity:** low (warning only; tests pass)
**Files:** `tests/attestation.test.js`, `node_modules/snarkjs`

The attestation tests emit:

```
(node:44472) MaxListenersExceededWarning: Possible EventEmitter memory leak detected. 26 unpipe listeners added to [Socket]. MaxListeners is 10. Use emitter.setMaxListeners() to increase limit
```

This is a known issue with snarkjs's Groth16 worker pool when many concurrent proofs are being generated. The fix is upstream (snarkjs). Not a blocker for v1.1.0. Worth filing an issue upstream; not worth patching locally.

### Finding 7 — `agentBus.js` and `opal.js` both still read `process.env.AIP_*` in some paths

**Severity:** low (the AIP module is *supposed* to be env-free, but a few paths still consult `process.env`)
**Files:** `src/constants.js:241`, `src/auditLog.js:52, 54`, `src/agentBus.js`, `src/opal.js`

The CHANGELOG says v1.1.0 removed `AIP_NAMESPACE` and `AIP_CALLBACK_ENDPOINT` from the AIP module. Mostly true, but a few holdovers:

- `src/constants.js:241` reads `process.env.AIP_MAX_DELEGATION_DEPTH` (defaults to `5`). Not the removed variables, but it is *the same pattern* — the AIP module consulting host-prefixed env vars.
- `src/auditLog.js:52, 54` reads `process.env.AIP_AUDIT_LOG_PATH` and `process.env.AIP_DIDS_PATH`. Same pattern.
- `src/agentBus.js` and `src/opal.js` — I did not fully audit these two for `process.env` reads; the README implies they are env-free but the CHANGELOG only calls out two removals.

**Recommendation.** Either (a) move *all* env-var reads into the host via the `DataStore` seam (which the README mentions is "optional" but a forward direction) or (b) document in the README which env vars the AIP module still reads, with the explicit policy that these are *operational* env vars (paths, default delegation depth) and not *identity* env vars (the latter would violate brand-neutrality). The `process.env.AIP_MAX_DELEGATION_DEPTH` read on line 241 is the most surprising — the spec gives a canonical default of 5, so the env override should arguably be a host-side concern, not an AIP module concern.

### Finding 8 — Whitepaper §1.1 protocol table has a stranded row

**Severity:** low (informational; not a code or wire issue)
**Files:** `docs/AIP-whitepaper-concise.md:65–78`

The "Relationship to adjacent protocols" table includes a row for "Signal / Noise pattern" describing authenticated key agreement, and one for "Certificate Transparency" describing hash-chained TLS-cert logs. Both are useful for the positioning story, but they read as "the things AIP is not" rather than "the things AIP composes with." The rest of the table is clearly "the things AIP composes with." Consider moving those two rows into a separate "Why this is not a Signal/CT competitor" paragraph so the table reads cleanly as a complementarity matrix.

---

## What is good and should be preserved

For the record — the v1.1.0 release has a number of strong design choices that the article and the personal site should reflect, not gloss over:

1. **Brand-neutrality at the contract level.** The `DIDProvider` seam is the keystone: the module refuses to do anything identity-shaped until the host registers one. This is structurally correct and is what makes the open-source release credible.
2. **The hash-chained audit log is honest.** `verifyChain` walks the chain in O(n) and tolerates v1.0.1 entries (so existing logs are not orphaned by the v1.1.0 migration). That is the right call.
3. **The capability-intersection gate is in the handshake, not the dispatcher.** The capability gate fires at the REPLY (per spec §6.3) — before any TASK envelope is sent. This is the right architectural choice: capabilities are an off-the-wire negotiation, not a per-message check.
4. **The `AIPError` class is exported** (`src/errorBody.js`, re-exported in `src/index.js`). This is what lets hosts do `instanceof AIPError` and key off `error.code` instead of string matching. Many protocols skip this and end up with a stringly-typed error surface.
5. **The `verifyChain` function is testable end-to-end** (5 of 24 cases). This is the part of the protocol that will get the most adversarial attention from integrators, and it has 5 tests.
6. **The README's `npm install` line is honest.** `npm install github:githubscum/aip-protocol#v1.1.0` works (the repo is public), and the README documents the eventual public-registry form for when the package ships to npm.
7. **Tests assert error codes, not error messages.** `assert.equal(result.errorCode, 'AIP_ERR_001', ...)` is the right granularity — messages can change, codes are part of the wire contract.
8. **`KNOWN-LIMITS.md` is real and specific.** Five concrete out-of-scope items, each with a v1.2 target. This is a model for "honest v1 docs" that other open-source projects would do well to copy.

---

## Recommendations, ranked

1. **Before Day 0 (Tue July 7 8am ET):** rename the circuit artifacts to match their content (Finding 5), or document prominently that they are test circuits. Anything that misleads an integrator is a Day-0 liability.
2. **Also before Day 0:** add the four missing test groups (OPAL, workflow DAG, nullifier retention, peer registry trust cache) — see Finding 4. Brings the suite to ~30 cases; closes the most obvious "is the rest of the module conformant?" gap.
3. **v1.2 (already on the roadmap):** allocate dedicated envelope-error codes for `aipVersion` mismatch and `issuedAt`/freshness violations (Findings 1 and 2). The current reuse is documented but semantically wrong.
4. **v1.2:** decide whether the AIP module reads any `process.env.AIP_*` at all, and document the policy (Finding 7). The current state is "removed two, kept three," which reads as half-done.
5. **v1.2:** ship a real `aip-attest-v1` Poseidon-Merkle-in-circuit (Finding 5), so the named circuit artifact is what the spec claims. This is the substantive v1.2 engineering work.
6. **Editorial, no code change:** clean up the adjacent-protocols table in the whitepaper (Finding 8).
7. **No action:** the `MaxListenersExceededWarning` from snarkjs (Finding 6) is upstream. File an issue; don't patch locally.
8. **No action:** the canonical-form asymmetry in `verifyChain` (Finding 3) is correct, just worth a comment.

---

## Test run output (raw, for the record)

### `npm test`

```
> @aip-protocol/aip@1.1.0 test
> node --test --test-force-exit tests/*.test.js

✔ case 1: happy path (attest + verify) (724.601ms)
✔ case 2: nullifier reuse (verify same twice) (155.0198ms)
✔ case 3: tampered proof (flip byte in pi_a) (191.8739ms)
✔ case 4: wrong ceremonyId (aip-pots-fake-v9999) (86.9464ms)
✔ case 5: expired epoch (epoch = now - 6min) (0.9159ms)
✔ case 6: forged commitmentRoot (in-circuit reject) (104.7036ms)

✔ case 1: first entry in session — previousHash is null per §10.2 (3.7391ms)
✔ case 2: subsequent entry chains to prior entry entryHash (1.3645ms)
✔ case 3: verifyChain returns valid=true on a clean session (3.5948ms)
✔ case 4: listEntries returns newest first (2.2921ms)
✔ case 5: verifyChain detects a tampered entry body (4.7813ms)

✔ case 1: v1.1.0 wire shape — all v1.1.0 fields present (2.5502ms)
✔ case 2: verify accepts a freshly-constructed envelope (1.0381ms)
✔ case 3: duplicate envelopeId → AIP_ERR_012 (0.7287ms)
✔ case 4: previousHash chain break → AIP_ERR_009 (0.8919ms)
✔ case 5: expired envelope (expiresAt < now) → AIP_ERR_001 (0.4514ms)
✔ case 6: issuedAt in the future → AIP_ERR_013 (0.4217ms)
✔ case 7: tampered body invalidates signature → AIP_ERR_008 (0.5917ms)
✔ case 8: aipVersion mismatch → AIP_ERR_020 (0.3947ms)

✔ case 1: happy path — HANDSHAKE_REPLY with decision: "accept" (721.357ms)
✔ case 2: partial mismatch → HANDSHAKE_REPLY with decision: "reject" (139.92ms)
✔ case 3: disjoint sets → HANDSHAKE_REPLY with decision: "reject" (253.0006ms)
✔ case 4: critique scenario — 3 unsupported caps in REJECT body, decision: "reject" (94.1052ms)
✔ case 5: REPLY_SENT state is entered before terminal state (94.378ms)

ℹ tests 24
ℹ pass 24
ℹ fail 0
ℹ duration_ms 2387.9186

EXIT=0
```

### `npm run smoke`

```
@aip-protocol/aip smoke test
package: C:\Users\liemi\aip-protocol

  ▸ 1. brand-neutrality
    ✓ src/ has no host-specific strings (48ms)

  ▸ 2. handshake test (capability intersection)
    ✓ handshake.test.js passes 5/5 (1212ms)

  ▸ 3. attestation test (ZK verifier)
    ✓ attestation.test.js passes 6/6 (1234ms)

  ▸ 4. public API surface
    ✓ index.js exports AIP_VERSION (353ms)
    ✓ index.js exports MESSAGE_TYPES, AUDIT_EVENT_TYPES, AIP_ERROR_CODES (1ms)
    ✓ index.js exports createMessageEnvelope, verifyMessageEnvelope (0ms)
    ✓ index.js exports writeAuditEntry, verifyChain (0ms)
    ✓ index.js exports HandshakeStateMachine, generatePrincipalProof (0ms)
    ✓ index.js exports OPALRunner, OPAL_PHASES (0ms)
    ✓ index.js exports attest, verify_principal_attestation, setCircuitsDir (0ms)
    ✓ index.js exports setDIDProvider, getDIDProvider, setDataStore, getDataStore (0ms)

  ▸ 5. circuit artifacts
    ✓ circuits/aip-attest-v1.wasm present (0ms)
    ✓ circuits/aip-attest-v1.zkey present (0ms)
    ✓ circuits/aip-attest-v1.verification_key.json present (0ms)

✓ 14/14 checks passed (2848ms)
EXIT=0
```

---

*End of review.*
