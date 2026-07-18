<!--
  SPDX-License-Identifier: Apache-2.0
  Copyright (c) 2026 AIP Protocol contributors

  PDLC for the repo-review remediation (branch claude/repo-review-bugs-bm7vkn).

  This document is a handoff for an autonomous agent (Claude CLI or
  equivalent) to execute. Read it in full before doing anything. It
  fixes confirmed defects in src/ and aligns the three normative
  documents (docs/AIP-whitepaper.md, docs/aip-v1.0-spec.md, README.md).
  Do not commit secrets. Do not run npm publish. Do not add Python,
  Docker, or a database. Keep every change on the wire minimal and
  spec-justified.
-->

# PDLC — Repo Review Remediation (v1.1.1)

## Purpose

A code-and-whitepaper review of `@aip-protocol/aip` found 18 issues:
10 code defects, 5 cross-document inconsistencies, and 3 cosmetic
drifts. Five of the code defects were reproduced by direct execution
(see "Evidence" below). This PDLC specifies the fix for every one of
them so a single agent can land a clean, tested, spec-aligned
remediation on branch `claude/repo-review-bugs-bm7vkn`.

The guiding rule when the three documents disagree: **the whitepaper
(`docs/AIP-whitepaper.md`) is canonical** per README, *except* where
the spec-doc changelog (`docs/aip-v1.0-spec.md` §17.1) records a
deliberate later correction — those are called out explicitly below
and the whitepaper is updated to match.

Target version: **v1.1.1** (patch: bug fixes + doc alignment; two
wire/proof-semantic corrections are permitted at this patch because
the protocol is pre-adoption and the current behavior is
non-conformant, not merely suboptimal — both are documented in
CHANGELOG.md as corrections, not features).

## Two locked decisions (resolved with the maintainer)

- **D1 — OPAL third phase is `ACT`, not `EXECUTE`.** The spec-doc
  §17.1 already declares `EXECUTE` a mistake and `ORIENT → PLAN →
  ACT → LEARN` canonical. Rename in code and whitepaper. Keep
  `EXECUTE` as a deprecated alias for one release so existing callers
  do not break.
- **D2 — Fix the two deep semantic gaps now** (session-ID derivation
  §3.5, and attestation epoch granularity §7.2). Both are currently
  non-conformant with the whitepaper; fixing at v1.1.1 is cheaper than
  carrying them forward.

## Evidence (already reproduced — do not re-litigate)

Ran against the real `src/` with all state redirected to a scratch dir
(`AIP_DIDS_PATH`, `AIP_AUDIT_LOG_PATH`, `AIP_NULLIFIER_STORE_PATH`):

- `AUDIT_RETENTION_DAYS.STANDARD` = **90** (must be ≥365).
- `buildTaskEnvelopeBody` throws "invalid taskType" for `build`,
  `review`, `deploy`, `evaluate`.
- `WORKFLOW_STATES.VETOED` is `undefined`; transitioning a step to
  `VETOED` throws `AIP_ERR_006`.
- Cache-poisoning: a **forged** envelope (bad signature, rejected
  `AIP_ERR_008`) marks its `envelopeId` seen; the **genuine** envelope
  with that same id is then rejected `AIP_ERR_012 Duplicate`.
- Empty `requestedCaps` throws in the `HandshakeStateMachine`
  constructor though §3.6 permits it.

---

## Section A — Code defects (fix all)

Each item: **file:line → change → why → test.**

### A1. Audit retention floor 90 → 365
- **File:** `src/constants.js:257-262` (`AUDIT_RETENTION_DAYS.STANDARD`).
- **Change:** `STANDARD: 90` → `STANDARD: 365`. Leave `VETO:365`,
  `KEY:730`, `ZKP:180` (all already match whitepaper §6.5).
- **Why:** whitepaper §6.5 and spec §10.3 mandate ≥365 days for
  standard session events; the constant's own comment says 365.
- **Test:** add `tests/constants.test.js` asserting
  `AUDIT_RETENTION_DAYS.STANDARD >= 365`.

### A2. Verify signature BEFORE mutating duplicate/chain state
- **File:** `src/messageEnvelope.js:252-317` (`verifyMessageEnvelope`).
- **Change:** reorder so signature verification (currently lines
  303-311) runs **before** `markEnvelopeIdSeen` (282) and before the
  `previousHash`/`setLatestHash` bookkeeping. Concretely: check
  version → issuedAt bounds → expiresAt → **signature** → then
  duplicate-id → then chain-advance. Only a signature-valid envelope
  may write to `_seenEnvelopeIds` / `_latestEnvelopeHash`.
- **Why:** whitepaper §15 invariant #1 — the signature is verified
  "before any body field is processed." Current order lets an
  unauthenticated forgery poison the session's seen-set and DoS the
  genuine envelope (reproduced).
- **Test:** `tests/envelope.test.js` new case — forge a bad-signature
  copy of a valid envelope, verify it (expect `AIP_ERR_008`), then
  verify the genuine original (expect `valid:true`, NOT `AIP_ERR_012`).

### A3. Allocate a real DUPLICATE_MESSAGE_ID code; stop overloading 012
- **Files:** `src/constants.js` (registry), `src/messageEnvelope.js:281-283`,
  `docs/AIP-whitepaper.md` §B (Appendix B), `docs/aip-v1.0-spec.md` §16.
- **Change:** `AIP_ERR_012` is `TASK_PAYLOAD_INVALID` in the registry,
  but the envelope code returns it for a duplicate id. Add a dedicated
  code — reuse the §16.10 envelope-freshness group: allocate
  `AIP_ERR_053 = DUPLICATE_ENVELOPE_ID` (retryable:false). Update
  `messageEnvelope.js` to return `AIP_ERR_053`. Register the name in
  both docs' error tables and shrink the "reserved" range to 054-099.
- **Why:** the whitepaper references `DUPLICATE_MESSAGE_ID` (§4.1) but
  no such code exists; 012 already means something else.
- **Test:** update `envelope.test.js` case 3 to expect `AIP_ERR_053`.

### A4. Complete the TASK_TYPES registry
- **File:** `src/constants.js:47-54`.
- **Change:** add the four missing whitepaper §5.1 types:
  `BUILD:'build'`, `REVIEW:'review'`, `DEPLOY:'deploy'`,
  `EVALUATE:'evaluate'`. Keep existing six. Final set must equal the
  10 in §5.1: research, analyze, content, consult, synthesize,
  delegate, build, review, deploy, evaluate.
- **Why:** `buildTaskEnvelopeBody` throws on valid spec task types
  (reproduced).
- **Test:** `tests/taskEnvelope.test.js` — loop all 10, assert each
  builds without throwing; assert an unknown type still throws.

### A5. Remove/repair dead workflow states
- **File:** `src/workflow.js:184,263-273,275-284`.
- **Decision:** `constants.js` intentionally dropped `AWAITING_APPROVAL`
  and `VETOED` (whitepaper §8.2 shows them, but spec §13.3 and the
  v1.1.0 changelog deliberately removed them from the *canonical*
  enum). Keep them **out** of the enum, and delete the dangling
  references so nothing evaluates to `undefined`:
  - `allTerminal()` (267): terminals = `[COMPLETE, FAILED, CANCELLED]`.
  - `mapStateToAuditEvent()` (275): remove the `VETOED` and
    `AWAITING_APPROVAL` cases.
  - Fix the class JSDoc (183-184) to describe the real enum
    `PENDING → RUNNING → COMPLETE|FAILED|CANCELLED`.
- **Whitepaper:** §8.2 Figure 5 and its state list still show the
  7-state machine with `AWAITING_APPROVAL`/`VETOED`. Align §8.2 to the
  5-state canonical enum (note the human-approval gate is a host-layer
  concern per constants.js comment, reachable via OPAL begin/endPhase).
- **Why:** `WORKFLOW_STATES.VETOED` is `undefined`; the veto path
  throws `AIP_ERR_006` and is silently unreachable (reproduced).
- **Test:** `tests/workflow.test.js` — a full PENDING→RUNNING→COMPLETE
  path audits correctly; an invalid transition (e.g. →`VETOED`) throws
  a clear "unknown workflow state" error, not a masked one.

### A6. Session ID must be the §3.5 SHA-256 derivation (D2)
- **File:** `src/handshake.js:180,289-297` (+ add an explicit
  initiator/responder nonce).
- **Change:** replace `this.sessionId = randomUUID()` with the
  derivation once both nonces exist:
  `sessionId = sha256hex(initiatorDid | "|" | responderDid | "|" |
  initiatorNonce | "|" | responderNonce)`. Per §3.5, the initiator
  nonce may be the OFFER's `envelopeId` (document this); the responder
  nonce is the value already generated in the REPLY (line 296) — which
  is currently discarded. So: the OFFER is sent with a provisional
  session scope, the REPLY carries `responderNonce`, and the canonical
  `sessionId` is computed at REPLY time and recorded in the
  `SESSION_OPEN` audit anchor. Keep a UUID only as a human-readable
  display alias in logs (whitepaper §3.5 explicitly permits this),
  never as the canonical id on the wire.
- **Why:** §3.5 defines the session id as a hash binding both parties'
  identities and nonces (a replay/mix-and-match defense). A random
  UUID provides none of that binding, and `responderNonce` is dead.
- **Test:** `tests/handshake.test.js` new case — run a handshake, then
  recompute the SHA-256 from the four inputs and assert equality with
  `m.sessionId`; assert changing any input changes the id.

### A7. Reject reply must be addressed to the initiator
- **File:** `src/handshake.js:357-360` (`_buildReject`).
- **Change:** `toDid: this.responderDid` → `toDid: this.offerEnvelope.from`
  (matching the accept path at line 301).
- **Why:** a rejection sent to the responder itself never reaches the
  initiator who needs the `unsupportedCapabilities` to reroute (§3.4).
- **Test:** `tests/handshake.test.js` — on a reject, assert
  `reply.to === offerEnvelope.from`.

### A8. Permit empty requestedCaps
- **File:** `src/handshake.js:171`.
- **Change:** drop the `if (!params.requestedCapabilities?.length)
  throw` guard; accept `[]` (default to `[]` when omitted). The
  audit-only session path (§3.6) must construct successfully; an empty
  intersection still yields the normal accept-with-empty-matched or the
  §3.6 audit-only semantics — do NOT auto-reject empty.
- **Why:** §3.6 — "An empty `requestedCaps` in the offer is permitted
  and means the initiator is opening a session for audit-only
  purposes." (reproduced: currently throws.)
- **Test:** `tests/handshake.test.js` — construct with `[]`, send
  offer, assert no throw and a well-formed OFFER.

### A9. Attestation epoch must have a defined duration (D2)
- **Files:** `src/handshake.js:127`, `src/attestation.js` (epoch
  freshness at 419-431), `src/nullifierStore.js` (retention doc),
  `docs/AIP-whitepaper.md` §7.2/§7.3.
- **Change:** define a canonical epoch duration constant in
  `constants.js` (e.g. `ATTESTATION_EPOCH_SECONDS = 3600` — one hour;
  pick and document the value in §7.2). Compute
  `epoch = Math.floor(Date.now()/1000 / ATTESTATION_EPOCH_SECONDS)`.
  Update `attestation.js` epoch-freshness to compare against the epoch
  *number* (allow current epoch ±1), not a raw millisecond window.
  `nullifierStore` "100 epochs" then means ~100 hours, a real window.
- **Why:** `epoch = floor(Date.now()/1000)` makes every wall-clock
  second its own epoch, so `nullifier = Poseidon(principalId, epoch)`
  changes every second — the "use-once per epoch" and "unlinkable
  across epochs" guarantees (§7.1-7.3, §15 invariant #4) collapse to
  1-second granularity, and retention becomes ~100 seconds.
- **Test:** `tests/attestation.test.js` — two `attest()` calls <1s
  apart in the same epoch produce the **same** nullifier (so the
  second verify is rejected `AIP_ERR_030`); a call one epoch later
  produces a different nullifier. Guard runtime with a fake clock so
  the test is deterministic and fast.

### A10. Delete the dead no-op validation block
- **File:** `src/messageEnvelope.js:179-181`.
- **Change:** remove the empty-body `if` that references the
  non-existent `params.messageTypes`. The real validation is the
  following block (182-184); keep it.
- **Why:** dead code referencing a typo'd field; no behavior, pure
  confusion.
- **Test:** covered by existing envelope tests (no regression).

---

## Section B — Cross-document inconsistencies (align the three docs)

### B1. OPAL phase rename EXECUTE → ACT (D1)
- **Files:** `src/opal.js` (`OPAL_PHASES.EXECUTE`→`ACT`, method
  `execute()`→`act()` with `execute` kept as a thin deprecated alias),
  `docs/AIP-whitepaper.md` §8.3 (Figure 6 + phase table),
  `docs/aip-v1.0-spec.md` §13.1 (already says ACT — verify),
  `README.md:17` (OPAL cycle description).
- **Change:** canonical phases `ORIENT → PLAN → ACT → LEARN`
  everywhere. `OPAL_PHASES.EXECUTE` remains as an alias equal to
  `'ACT'`? No — aliasing an enum value is confusing; instead keep the
  method alias `OPALRunner.prototype.execute = OPALRunner.prototype.act`
  and mark `@deprecated`. Update all §8.3 prose and the phase-role
  table row label.
- **Test:** `tests/opal.test.js` — `OPAL_PHASES.ACT === 'ACT'`;
  `runner.act(...)` works; `runner.execute(...)` still works and is
  documented deprecated.

### B2. Reconcile the TASK_TYPES registry across all three docs
- **Files:** `docs/AIP-whitepaper.md` §5.1, `docs/aip-v1.0-spec.md`
  §7.2, `src/constants.js`.
- **Change:** pick the whitepaper §5.1 list of 10 as canonical (A4
  makes code match it). Update spec-doc §7.2 (currently only 5:
  RESEARCH/BUILD/REVIEW/DEPLOY/EVALUATE) to the same 10. Note in the
  changelog that `EXECUTE` is intentionally NOT a task type (it's the
  orchestrator's verb per spec §7.2 note).
- **Test:** doc-only; A4 covers code.

### B3. Error codes 051/052 vs the whitepaper's reserved range
- **Files:** `docs/AIP-whitepaper.md` §B.10.
- **Change:** whitepaper §B.10 reserves `051-099` for vendors, but
  spec-doc §16.10 and the code define 051/052 as core. Update
  whitepaper §B: add the §16.10 block (051 ENVELOPE_VERSION_NOT_SUPPORTED,
  052 ENVELOPE_FRESHNESS_VIOLATION), add 053 DUPLICATE_ENVELOPE_ID
  from A3, and move the reserved range to **054-099**. All three docs
  then agree.
- **Test:** doc-only; add a `tests/constants.test.js` assertion that
  every code the code returns exists in `AIP_ERROR_CODES`.

### B4. Whitepaper cites error names not in its own registry
- **File:** `docs/AIP-whitepaper.md` (§4.1, §11.2-11.3, §3.8, §5.6, §3.7).
- **Change:** reconcile each dangling name to a real registry entry:
  - `DUPLICATE_MESSAGE_ID` (§4.1) → `DUPLICATE_ENVELOPE_ID` (new 053).
  - `VERSION_NOT_SUPPORTED` (§4.1, §11) → `ENVELOPE_VERSION_NOT_SUPPORTED`
    (051).
  - `SESSION_EXPIRED` (§3.8) → `SESSION_TTL_EXCEEDED` (042).
  - `DELEGATION_CHAIN_INVALID` (§5.6) → either add a real code or use
    `DELEGATION_CHAIN_DEPTH_EXCEEDED` (025) for the depth case and
    describe the generic-invalid case with `TASK_PAYLOAD_INVALID`
    (012); pick one and make §5.6 consistent.
  - `PRINCIPAL_ATTESTATION_REQUIRED` (§3.7) → add a registry code
    (allocate `AIP_ERR_054`) or map to `CONSENT_REQUIRED` (043);
    prefer a dedicated 054 since §3.7 is a distinct condition.
- **Test:** doc-only + the B3 registry-coverage assertion.

### B5. Key-rotation grace period: one number, one knob
- **Files:** `docs/AIP-whitepaper.md` §2.4, `README.md`,
  `src/peerRegistry.js:35`, `src/agentDid.js` (rotate/grace),
  `src/constants.js`.
- **Change:** make it 30 days everywhere and actually honor the env
  knob. Add `KEY_ROTATION_GRACE_SECONDS` to `constants.js`
  (default `30*24*3600`, read from `AIP_KEY_ROTATION_GRACE_SECONDS`).
  `peerRegistry.js` uses that constant instead of the hardcoded
  `30*24*60*60*1000`. Rewrite whitepaper §2.4 to state a single value
  (30 days) and the env override; delete the self-contradictory
  "24h for v1.1.0 / spec default 30 days / implementation 24h" prose.
- **Test:** `tests/peerRegistry.test.js` — set the env var to a tiny
  value, a `revokedAt` just past it → `resolve` returns
  `AIP_ERR_026`; within it → still resolvable.

---

## Section C — Cosmetic / hygiene

### C1. Fix test-count claims
- **Files:** `docs/AIP-whitepaper.md` §14.1, `README.md:217`.
- **Change:** state the real counts after this PDLC lands. Recompute at
  the end (do not hardcode a guess): count cases in every
  `tests/*.test.js` and write the true total in both docs.

### C2. Version-tag drift
- **Files:** `@version` JSDoc in `src/attestation.js` (1.0.1),
  `src/resultEnvelope.js`, `src/workflow.js`, `src/nullifierStore.js`,
  `src/ceremonyRegistry.js`, `src/didProvider.js` (1.0.0);
  `src/workflow.js:155` (`workflowVersion:'1.0'` → `'1.1.1'` or the
  §8.1 value — align with whitepaper §8.1 which says `"1.0.2"`; pick
  the current release string and make §8.1 match);
  whitepaper §6.2 AuditEntry example (`aipVersion:"1.0.2"` → `"1.1.1"`).
- **Change:** bump all module `@version` to `1.1.1`; unify
  `workflowVersion` and the §8.1/§6.2 examples to the release version.

### C3. `maxDelegationDepth` field vs the §2.2 schema
- **Files:** `docs/AIP-whitepaper.md` §2.2, `src/agentDid.js`
  (`buildDocument`).
- **Change:** the DID document includes `maxDelegationDepth` (from spec
  §7.4) but it is absent from whitepaper §2.2's normative schema. Add
  it to §2.2 as an OPTIONAL field (documented, default
  `MAX_DELEGATION_DEPTH_DEFAULT`), so code and whitepaper agree.

---

## Acceptance criteria (binary, automatable)

1. `npm test` exits 0 with new/updated cases for A1-A9, B1, B3, B5.
2. `npm run smoke` exits 0 (barrel exports still resolve; ACT rename
   and any new exports are reflected in `src/index.js`).
3. A script that walks every `errorCode` string literal returned in
   `src/**` confirms each exists in `AIP_ERROR_CODES` (B3/B4).
4. `buildTaskEnvelopeBody` succeeds for all 10 §5.1 task types.
5. `WORKFLOW_STATES` has no `undefined` members referenced anywhere in
   `src/` (grep clean for `WORKFLOW_STATES.VETOED` /
   `WORKFLOW_STATES.AWAITING_APPROVAL`).
6. Forged-then-genuine envelope test: genuine verifies `valid:true`.
7. A handshake's `sessionId` equals the recomputed §3.5 SHA-256.
8. Two same-epoch attestations share a nullifier; cross-epoch differ.
9. `grep -rn "EXECUTE" src/ docs/` shows only the deprecated-alias and
   changelog mentions; canonical phase is `ACT`.
10. The three documents (whitepaper, spec-doc, README) agree on: OPAL
    phases, task-type list, error registry (incl. 051-054 and reserved
    054-099→055-099 after 054 is allocated), key-rotation grace,
    test counts.
11. `CHANGELOG.md` has a `v1.1.1` entry describing every change as a
    fix/correction, with the two D2 semantic corrections called out.
12. Nothing outside the intended files changed; `circuits/` untouched;
    no new runtime dependency; no Python/Docker/DB.

## Step-by-step (agent checklist)

1. **Branch.** `git fetch origin` then check out
   `claude/repo-review-bugs-bm7vkn` (create from the default branch if
   absent). Confirm a clean tree.
2. **Code fixes first** (A1-A10, then A6/A9 which are larger). After
   each, run the targeted test.
3. **OPAL rename** (B1) — code + `index.js` exports + docs.
4. **Registry + doc alignment** (A3, B2-B5, C1-C3). Allocate codes 053
   (DUPLICATE_ENVELOPE_ID) and 054 (PRINCIPAL_ATTESTATION_REQUIRED) in
   all three docs and `constants.js`; shrink reserved range to 055-099.
5. **Whitepaper edits** — §2.2, §2.4, §7.2, §8.2, §8.3, §B, §6.2
   example, §14.1 counts.
6. **CHANGELOG.md** — add the `v1.1.1` section.
7. **Full `npm test` + `npm run smoke`.** Fix regressions; do not
   paper over.
8. **Recount tests** and write the true numbers into §14.1 and README.
9. **Self-review** against the 12 acceptance criteria.
10. **Summary.** 10-line summary: files changed, tests added, counts,
    any spec decision made while executing.

## Out of scope (explicit)

- Any change to `circuits/` artifacts or the trusted-setup transcript.
- Implementing the v1.2 items (remote DID resolution, wire handshake,
  Halo2 proving system, DataStore routing, cross-bridge audit
  reconciliation, WebSocket binding). Leave the honest "v1.2 follow-up"
  notes intact.
- New runtime dependencies; Python, Docker, Docker Compose, a database,
  or a `policies.yaml`.
- Committing or pushing beyond branch `claude/repo-review-bugs-bm7vkn`,
  and opening a PR — do NOT open a PR unless the maintainer asks.

## Notes for the agent (non-binding)

- The whitepaper is canonical, but §17.1 of the spec-doc records
  deliberate corrections (OPAL `ACT`, `EXECUTE` removed as a task
  type). Where those conflict with older whitepaper prose, update the
  whitepaper — that is the whole point of B1/B2.
- A6 and A9 change bytes on the wire / in the proof. Keep them
  surgical, document them in CHANGELOG as conformance corrections, and
  make the tests assert the *new* canonical behavior.
- If a fix turns out larger than this doc implies (e.g. §3.5 forces an
  explicit `initiatorNonce` field into the OFFER body schema), stop and
  surface it rather than expanding scope silently — record the schema
  delta in the whitepaper §3.3 too.
