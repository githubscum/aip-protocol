<!--
  SPDX-License-Identifier: Apache-2.0
  Copyright (c) 2026 AIP Protocol contributors

  PDLC for the repo-review remediation (branch claude/repo-review-bugs-bm7vkn).

  This document is a self-contained handoff for one or more autonomous
  agents to execute WITHOUT any prior conversation context. Everything
  needed to reproduce, fix, and verify each issue is in this file.
  Read it in full before touching anything.

  Hard rules: do not commit secrets; do not run npm publish; do not
  touch circuits/; do not add Python, Docker, or a database; do not add
  a runtime dependency; do not open a new PR (PR #2 already tracks this
  branch — pushing updates it).
-->

# PDLC — Repo Review Remediation (target release v1.1.1)

## 0. How to work this PDLC

**Repository:** `@aip-protocol/aip` (this repo). **Branch:**
`claude/repo-review-bugs-bm7vkn`. **PR:**
https://github.com/githubscum/aip-protocol/pull/2 already exists for this
branch — push commits to update it; do **not** open a new PR.

**The contract.** When the three normative documents disagree
(`docs/AIP-whitepaper.md`, `docs/aip-v1.0-spec.md`, `README.md`), the
**whitepaper is canonical** — *except* where the spec-doc changelog
(`docs/aip-v1.0-spec.md` §17.1) records a deliberate later correction.
Those exceptions are named in Section B and the whitepaper is edited to
match. Every code change must be justified by a spec clause cited here.

**Test harness (use for every code fix; never pollutes the repo).** The
AIP modules write DID/audit/nullifier state to package-internal paths by
default. Redirect them to a scratch dir so tests and manual checks leave
the tree clean:

```js
// verify.mjs — run from a scratch dir with: node verify.mjs
process.env.AIP_DIDS_PATH            = process.cwd() + '/aip_dids.json';
process.env.AIP_AUDIT_LOG_PATH       = process.cwd() + '/aip_audit.jsonl';
process.env.AIP_NULLIFIER_STORE_PATH = process.cwd() + '/aip_nullifiers.json';
const { setDIDProvider } = await import('<repo>/src/didProvider.js');
const { getOrCreateAgentDID, sign, verify } = await import('<repo>/src/agentDid.js');
setDIDProvider({ getDID: getOrCreateAgentDID, sign, verify });
// ... exercise the module under test ...
```

The `tests/*.test.js` suites already register a provider in `before()`;
new tests follow the same pattern. Never commit `aip_dids.json`,
`aip_audit.jsonl`, or `aip_nullifiers.json` (confirm `.gitignore`).

**Ordering & parallelization.** The only real dependency chain is the
**error registry**: allocate the new codes (Section D) *first*, in one
commit, because A3, B3, and B4 reference them. After that, A1-A10 and
B1/B5 can proceed in parallel; C1 (test counts) must run **last**.
Recommended commit grouping:

1. Error registry allocation (Section D).
2. Code fixes A1-A10 (one commit per fix or small logical groups).
3. OPAL rename B1 (code + exports + docs together).
4. Whitepaper/spec alignment B2-B5, C2-C3.
5. CHANGELOG + recount tests C1.

**Definition of done.** All 12 acceptance criteria in Section E pass;
`npm test` and `npm run smoke` exit 0; the tree has no scratch state
files; `CHANGELOG.md` has a complete `v1.1.1` entry.

## 1. Purpose

A code-and-whitepaper review found 18 issues: 10 code defects, 5
cross-document inconsistencies, 3 cosmetic drifts. Five defects were
reproduced by direct execution (Section 2). This PDLC specifies the
exact fix, spec justification, and test for every one.

Version bump: **v1.1.1** — bug-fixes + doc alignment. Two fixes (D2)
change bytes on the wire / in the proof; they are permitted at a patch
because the current behavior is *non-conformant* with the whitepaper,
not merely suboptimal. Both are recorded in `CHANGELOG.md` as
conformance corrections, not features.

## 2. Locked decisions & reproduced evidence

**Decisions (resolved with the maintainer — do not re-open):**

- **D1 — OPAL third phase is `ACT`, not `EXECUTE`.** Spec-doc §17.1
  already declares `EXECUTE` a mistake and `ORIENT → PLAN → ACT → LEARN`
  canonical. Rename in code and whitepaper; keep `EXECUTE` as a
  deprecated method alias for one release.
- **D2 — Fix the two deep semantic gaps now:** §3.5 session-ID
  derivation (A6) and attestation epoch granularity (A9). Locked
  implementation choices are given inline so no agent has to guess.

**Evidence (reproduced against real `src/`, state redirected to scratch
— do not re-litigate):**

| # | Observed | Expected |
|---|----------|----------|
| A1 | `AUDIT_RETENTION_DAYS.STANDARD === 90` | ≥ 365 |
| A2 | forged bad-sig envelope → `AIP_ERR_008`, then the **genuine** envelope with the same `envelopeId` → `AIP_ERR_012 Duplicate` | genuine verifies `valid:true` |
| A3 | duplicate returns `AIP_ERR_012` (registry name `TASK_PAYLOAD_INVALID`) | a dedicated duplicate code |
| A4 | `buildTaskEnvelopeBody({taskType:'build'|'review'|'deploy'|'evaluate'})` throws "invalid taskType" | all 10 §5.1 types accepted |
| A5 | `WORKFLOW_STATES.VETOED === undefined`; transition→VETOED throws `AIP_ERR_006` | no dangling refs |
| A8 | empty `requestedCaps` → constructor throws | accepted (audit-only session, §3.6) |

---

## Section A — Code defects (fix all 10)

Format: **file:line → change → spec → test.**

### A1 (F1). Audit retention floor 90 → 365
- **`src/constants.js:257-262`.** `STANDARD: 90` → `STANDARD: 365`.
  Leave `VETO:365`, `KEY:730`, `ZKP:180`.
- **Spec:** whitepaper §6.5 / spec §10.3 mandate ≥365 for standard
  session events; the constant's own comment says 365.
- **Test:** `tests/constants.test.js` — assert `STANDARD >= 365`.

### A2 (F2). Verify signature BEFORE mutating duplicate/chain state
- **`src/messageEnvelope.js:252-317` (`verifyMessageEnvelope`).**
  Reorder to: (1) `aipVersion`, (2) `issuedAt` bounds, (3) `expiresAt`,
  (4) **signature verification**, (5) duplicate `envelopeId`, (6)
  `previousHash` chain, (7) advance `setLatestHash`. Move the signature
  block (currently 303-311) above `markEnvelopeIdSeen` (282). No write
  to `_seenEnvelopeIds`/`_latestEnvelopeHash` for a signature-invalid
  envelope.
- **Spec:** whitepaper §15 invariant #1 — signature verified "before any
  body field is processed." Current order lets an unauthenticated
  forgery poison the seen-set and DoS the genuine envelope (reproduced).
- **Test:** `tests/envelope.test.js` new case — forge a bad-sig copy,
  verify (expect `AIP_ERR_008`), then verify the genuine original
  (expect `valid:true`, **not** a duplicate error).

### A3 (F5). Use the new DUPLICATE_ENVELOPE_ID code (Section D)
- **`src/messageEnvelope.js:281-283`.** Return `AIP_ERR_053` for the
  duplicate case, not `AIP_ERR_012`.
- **Spec:** whitepaper §4.1 references `DUPLICATE_MESSAGE_ID`, which
  never existed; 012 already means `TASK_PAYLOAD_INVALID`.
- **Test:** update `tests/envelope.test.js` case 3 to expect
  `AIP_ERR_053`.

### A4 (F4). Complete the TASK_TYPES registry
- **`src/constants.js:47-54`.** Add `BUILD:'build'`, `REVIEW:'review'`,
  `DEPLOY:'deploy'`, `EVALUATE:'evaluate'`. Final set = the 10 in §5.1.
- **Spec:** whitepaper §5.1 task-type registry.
- **Test:** `tests/taskEnvelope.test.js` — all 10 build without throw;
  unknown still throws.

### A5 (F3). Delete dead workflow-state references
- **`src/workflow.js:184,263-273,275-284`.** Keep `AWAITING_APPROVAL`
  and `VETOED` out of the enum. Remove dangling refs so nothing is
  `undefined`:
  - `allTerminal()` terminals → `[COMPLETE, FAILED, CANCELLED]`.
  - `mapStateToAuditEvent()` → drop the `VETOED`/`AWAITING_APPROVAL`
    cases.
  - Fix the class JSDoc to `PENDING → RUNNING → COMPLETE|FAILED|CANCELLED`.
- **Spec:** spec §13.3 canonical enum; human-approval is host-layer.
- **Test:** `tests/workflow.test.js` — PENDING→RUNNING→COMPLETE audits
  fine; an invalid transition throws a clear "unknown workflow state".

### A6 (F6). Session ID = §3.5 derivation (D2) — LOCKED approach
- **`src/handshake.js`.** Implement the whitepaper's two-phase model:
  1. **Handshake correlation id:** rename the constructor's
     `this.sessionId = randomUUID()` to `this.handshakeId` and use it as
     the `sessionId` field on the OFFER/REPLY envelopes only, so they
     chain as an envelope pair.
  2. **Canonical session id (new):** per §3.5 the initiator nonce is the
     OFFER's `envelopeId` ("in v1.1.0, the offer's `envelopeId` is used
     as the initiator nonce"); the responder nonce is the
     `responderNonce` generated in the accept REPLY (currently discarded
     ~line 296). On **accept**, compute
     `sessionId = sha256hex(initiatorDid | "|" | responderDid | "|" |
     offerEnvelope.envelopeId | "|" | responderNonce)` and store it as
     `this.sessionId`. All post-handshake envelopes and the audit chain
     use this canonical id.
  3. **Move `SESSION_OPEN` to accept-time.** §6.4 says `SESSION_OPEN` is
     emitted "when a session is established (handshake accepted)." Write
     it in `sendReply` on accept under the canonical id (not in
     `sendOffer`). Any offer-sent audit note uses `handshakeId`.
  - A UUID may still appear in logs as a human alias per §3.5, but the
    canonical `sessionId` on the wire is the hex hash.
- **No wire-schema change** (no new OFFER body field). If a case truly
  needs an explicit `initiatorNonce` field, that is a scope change →
  stop and surface it.
- **Spec:** whitepaper §3.5 (derivation), §6.4 (`SESSION_OPEN` timing).
- **Test:** `tests/handshake.test.js` — after accept, recompute the
  SHA-256 from the four inputs and assert equality with `m.sessionId`;
  changing any input changes the id; the `SESSION_OPEN` entry carries
  the canonical id.

### A7 (F7). Reject reply addressed to the initiator
- **`src/handshake.js:357-360` (`_buildReject`).** `toDid:
  this.responderDid` → `toDid: this.offerEnvelope.from` (match accept).
- **Spec:** §3.4 — the initiator needs `unsupportedCapabilities` to
  reroute; a reply to the responder itself never reaches it.
- **Test:** `tests/handshake.test.js` — on reject, assert
  `reply.to === offerEnvelope.from`.

### A8 (F8). Permit empty requestedCaps
- **`src/handshake.js:171`.** Remove the
  `if (!params.requestedCapabilities?.length) throw` guard; default to
  `[]`. An empty set must construct and send a well-formed OFFER.
- **Spec:** §3.6 — empty `requestedCaps` is permitted (audit-only).
- **Test:** `tests/handshake.test.js` — construct with `[]`, send offer,
  assert no throw and a well-formed OFFER.

### A9 (F9). Attestation epoch has a defined duration (D2) — LOCKED value
- **`src/constants.js`, `src/handshake.js:127`, `src/attestation.js:419-431`,
  `src/nullifierStore.js` (doc).**
  - Add `export const ATTESTATION_EPOCH_SECONDS = parseInt(
    process.env.AIP_ATTESTATION_EPOCH_SECONDS || '3600', 10);`
    (**locked default 3600 = 1 hour**).
  - `handshake.js`: `epoch = Math.floor(Date.now()/1000 /
    ATTESTATION_EPOCH_SECONDS)` (an epoch **number**).
  - `attestation.js`: freshness compares epoch *numbers* — accept
    `currentEpoch` and `currentEpoch ± 1`, replacing the raw-millisecond
    window at 419-431.
  - `nullifierStore`: "100 epochs" now means ~100 hours; leave
    `RETENTION_EPOCHS=100`.
- **Spec:** §7.1-7.3, §15 invariant #4 — nullifier use-once *per epoch*,
  unlinkable across epochs; a per-second epoch collapses both.
- **Test:** `tests/attestation.test.js` — with a fixed clock, two
  `attest()` calls in the same epoch yield the **same** nullifier (2nd
  verify → `AIP_ERR_030`); one epoch later yields a different nullifier
  that verifies clean.

### A10 (F10). Delete the dead no-op validation block
- **`src/messageEnvelope.js:179-181`.** Remove the empty-body `if` that
  references the non-existent `params.messageTypes`. Keep 182-184.
- **Test:** existing envelope tests (no regression).

---

## Section B — Cross-document inconsistencies (align all three docs)

### B1 (F11). OPAL rename EXECUTE → ACT (D1)
- **`src/opal.js`** — `OPAL_PHASES.EXECUTE` → `OPAL_PHASES.ACT`
  (value `'ACT'`); rename method `execute()` → `act()`; add
  `OPALRunner.prototype.execute = OPALRunner.prototype.act` marked
  `@deprecated`.
- **`src/index.js`** — export surface names unchanged; confirm smoke.
- **Docs** — whitepaper §8.3 (Figure 6 + phase-role row), `README.md:17`;
  verify spec-doc §13.1 already says `ACT`.
- **Test:** `tests/opal.test.js` — `OPAL_PHASES.ACT === 'ACT'`;
  `runner.act(...)` works; `runner.execute(...)` still works
  (deprecated).

### B2 (F12). Reconcile the TASK_TYPES registry across docs
- Canonical = whitepaper §5.1 (10 types; A4 makes code match). Update
  spec-doc §7.2 (currently 5) to the same 10. Note in changelog that
  `EXECUTE` is intentionally NOT a task type (orchestrator's verb).

### B3 (F13). Error codes 051/052 vs whitepaper reserved range
- Whitepaper §B.10 reserves `051-099` for vendors, but spec-doc §16.10
  and the code define 051/052 as core. Update whitepaper Appendix B: add
  051 `ENVELOPE_VERSION_NOT_SUPPORTED`, 052 `ENVELOPE_FRESHNESS_VIOLATION`
  plus Section-D codes 053/054, and move the reserved range to
  **055-099**.

### B4 (F14). Whitepaper cites error names not in its registry
- Reconcile each dangling name (whitepaper §4.1, §11.2-11.3, §3.8, §5.6,
  §3.7):
  - `DUPLICATE_MESSAGE_ID` (§4.1) → `DUPLICATE_ENVELOPE_ID` (053).
  - `VERSION_NOT_SUPPORTED` (§4.1, §11) → `ENVELOPE_VERSION_NOT_SUPPORTED`
    (051).
  - `SESSION_EXPIRED` (§3.8) → `SESSION_TTL_EXCEEDED` (042).
  - `DELEGATION_CHAIN_INVALID` (§5.6) → `DELEGATION_CHAIN_DEPTH_EXCEEDED`
    (025) for the depth case; `TASK_PAYLOAD_INVALID` (012) for the
    generic case. Make §5.6 consistent.
  - `PRINCIPAL_ATTESTATION_REQUIRED` (§3.7) → `AIP_ERR_054` (Section D).

### B5 (F15). Key-rotation grace period: one value, one honored knob
- **`src/constants.js`** — add `KEY_ROTATION_GRACE_SECONDS = parseInt(
  process.env.AIP_KEY_ROTATION_GRACE_SECONDS || String(30*24*3600), 10)`.
- **`src/peerRegistry.js:35`** — use that constant (× 1000 for ms)
  instead of the hardcoded value.
- **whitepaper §2.4 + `README.md`** — state a single value (30 days) and
  the env override; delete the "24h/30d/24h" contradiction.
- **Test:** `tests/peerRegistry.test.js` — tiny grace via env, a
  `revokedAt` just past it → `resolve` returns `AIP_ERR_026`; within it →
  resolvable.

---

## Section C — Cosmetic / hygiene

### C1 (F16). Fix test-count claims (run LAST)
- After all tests land, count cases in every `tests/*.test.js` and write
  the true total into whitepaper §14.1 and `README.md:217`. No guessing.

### C2 (F17). Version-tag drift
- Bump `@version` JSDoc to `1.1.1` in `attestation.js`,
  `resultEnvelope.js`, `workflow.js`, `nullifierStore.js`,
  `ceremonyRegistry.js`, `didProvider.js`. Set `workflow.js`
  `workflowVersion` and whitepaper §8.1/§6.2 examples to the release
  string (`1.1.1`), replacing stale `1.0`/`1.0.2`.

### C3 (F18). `maxDelegationDepth` in the §2.2 schema
- The DID document includes `maxDelegationDepth` (spec §7.4) but it is
  absent from whitepaper §2.2's normative schema. Add it to §2.2 as an
  OPTIONAL field (default `MAX_DELEGATION_DEPTH_DEFAULT`).

---

## Section D — Error-registry allocation (do this FIRST)

Add to `src/constants.js` `AIP_ERROR_CODES`, and to the error tables in
both `docs/AIP-whitepaper.md` (Appendix B) and `docs/aip-v1.0-spec.md`
(§16). Then shrink the reserved range to **055-099** everywhere.

| Code | Name | Retryable | Used by |
|------|------|-----------|---------|
| `AIP_ERR_053` | `DUPLICATE_ENVELOPE_ID` | false | A3 (messageEnvelope duplicate) |
| `AIP_ERR_054` | `PRINCIPAL_ATTESTATION_REQUIRED` | false | B4 §3.7; lightweight-handshake reject path |

(051 `ENVELOPE_VERSION_NOT_SUPPORTED` and 052 `ENVELOPE_FRESHNESS_VIOLATION`
already exist in code/spec-doc — this step also adds them to the
whitepaper Appendix B, per B3.)

---

## Section E — Acceptance criteria (binary, automatable)

1. `npm test` exits 0, with new/updated cases for A1-A9, B1, B5.
2. `npm run smoke` exits 0 (barrel exports resolve; ACT rename + new
   constants reflected in `src/index.js`).
3. Registry-coverage check: every `errorCode` string literal returned in
   `src/**` exists in `AIP_ERROR_CODES` (catches A3/B4).
4. `buildTaskEnvelopeBody` succeeds for all 10 §5.1 task types; unknown
   still throws.
5. `grep -rn "WORKFLOW_STATES.VETOED\|WORKFLOW_STATES.AWAITING_APPROVAL"
   src/` is empty.
6. Forged-then-genuine envelope test: the genuine envelope verifies
   `valid:true`.
7. A handshake's `sessionId` equals the recomputed §3.5 SHA-256, and the
   `SESSION_OPEN` audit entry carries that id.
8. Two same-epoch attestations share a nullifier (2nd verify rejected);
   cross-epoch nullifiers differ.
9. `grep -rn "EXECUTE" src/ docs/` shows only the deprecated-alias and
   changelog mentions; canonical phase is `ACT`.
10. Whitepaper, spec-doc, and README agree on: OPAL phases, task-type
    list, error registry (incl. 051-054 and reserved 055-099),
    key-rotation grace, and test counts.
11. `CHANGELOG.md` has a `v1.1.1` entry describing every change as a
    fix/correction, with the two D2 semantic corrections called out.
12. Tree is clean of scratch state files; `circuits/` untouched; no new
    runtime dependency; no Python/Docker/DB.

## Section F — Agent checklist

1. **Branch & clean tree.** On `claude/repo-review-bugs-bm7vkn`, confirm
   a clean working tree.
2. **Section D first** — allocate 053/054, shrink reserved range. Commit.
3. **Code fixes A1-A10.** Use the scratch-dir harness; add a test per
   fix. A6 and A9 follow the LOCKED approaches verbatim.
4. **OPAL rename B1** — code + exports + docs in one commit.
5. **Doc alignment B2-B5, C2-C3** — whitepaper §2.2/§2.4/§5.1/§7.2/§8.1/
   §8.2/§8.3/§B/§6.2-example; spec-doc §7.2/§16; README.
6. **CHANGELOG.md** — `v1.1.1` section.
7. **`npm test` + `npm run smoke`** — fix regressions honestly.
8. **C1** — recount tests, write true numbers into §14.1 + README.
9. **Self-review** against Section E (all 12).
10. **Push** to the branch (updates PR #2). Summarize in 10 lines. Do not
    open a new PR.

## Section G — Out of scope (explicit)

- `circuits/` artifacts / trusted-setup transcript.
- v1.2 items — remote DID resolution, wire handshake, Halo2 proving
  system, DataStore routing, cross-bridge audit reconciliation,
  WebSocket binding. Leave the honest "v1.2 follow-up" notes intact.
- New runtime dependencies; Python, Docker, Docker Compose, a database,
  a `policies.yaml`.
- Adding an explicit `initiatorNonce` OFFER field (A6) — wire schema
  change; if genuinely needed, stop and surface it.
- Opening a new PR (PR #2 already tracks this branch).

## Section H — Non-binding notes

- The whitepaper is canonical, but spec-doc §17.1 records deliberate
  corrections (OPAL `ACT`; `EXECUTE` removed as a task type). Where those
  conflict with older whitepaper prose, update the whitepaper — that is
  the point of B1/B2.
- A6/A9 change bytes on the wire / in the proof. Keep them surgical,
  document them in CHANGELOG as conformance corrections, and make the
  tests assert the *new* canonical behavior.
- If any single fix balloons past what this doc implies, stop and surface
  it rather than expanding scope silently.
