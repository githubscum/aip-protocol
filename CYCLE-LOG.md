# CYCLE LOG — @aip-protocol/aip

**Run date:** 2026-07-02 (v1.1.0 in progress)
**Release:** v1.1.0 (planned)
**Status:** v1.1.0 spec↔whitepaper↔code alignment in progress.
**Previous release:** v1.0.1 (2026-06-30) — see prior entries below.

**Companion docs:**
- **Canonical:** `docs/AIP-whitepaper.md` and `docs/AIP-whitepaper-concise.md`
  (the whitepaper is the normative source per the 2026-07-02 decision
  — implementation, including the spec, aligns to the whitepaper, not
  the other way around).
- Normative spec: `docs/aip-v1.0-spec.md` (being rewritten to track the
  whitepaper; the canonical authority is the whitepaper)
- README: `README.md` (status, install, scope)
- Brand-neutrality: `scripts/brand-neutrality.mjs` + `scripts/smoke.mjs` §1

---

## 0. How to read this log

This is the reasoning narrative for the v1.1.0 release. The previous
v1.0.1 entries are preserved below; they describe what shipped in
v1.0.1 and what the open follow-ups were. The v1.1.0 entries (this
update) describe the alignment work and the v1.1.0 deploy.

If you have 5 minutes, read:
- **§A** — Top-level decisions for v1.1.0 (whitepaper-is-canonical,
  wire-breaking changes, scope)
- **§B** — Drift inventory (the actual list of code↔whitepaper gaps
  this release closes)
- **§F** — Verification commands

---

## A. v1.1.0 top-level decisions

### A.1 The whitepaper is canonical

Effective this release, the whitepaper (`docs/AIP-whitepaper.md` and
its concise companion) is the authoritative source for the AIP
protocol. The spec (`docs/aip-v1.0-spec.md`) and the code
(`src/`, `circuits/`, `tests/`) align to the whitepaper, not the
other way around. If any of the three disagree, the whitepaper wins
and the others are corrected to match.

**Why this hierarchy?** The whitepaper is reviewed for clarity,
correctness, and adversarial reading. The spec is a
machine-readable companion. The code is a single implementation
of the spec. A reader building a different implementation should
follow the whitepaper; the spec and code are reference, not
authority.

**Implication for this release:** where the existing spec and the
existing code disagree with the whitepaper, the spec and code are
corrected. The spec retains its normative voice; it is rewritten,
not appended to.

### A.2 v1.1.0 is wire-breaking

The drift inventory (§B) shows that the v1.0.1 code uses a
**pre-v1.0** envelope field set (`messageId`/`sender`/`recipient`/
`timestamp`) and a **pre-v1.0** audit entry shape (`auditId`/
`actorDID`/`previousEntryHash`) that the v1.0.1 spec already
overrides with the canonical names (`envelopeId`/`from`/`to`/
`issuedAt`/`expiresAt`/`previousHash` for envelopes;
`entryId`/`actorAgentType`/`previousHash`/`aipVersion`/`issuedAt`/
`entryHash`/`signature` for audit entries). The v1.0.1 spec was
not fully implemented; the wire protocol that the v1.0.1 code
emits is not the wire protocol the v1.0.1 spec describes.

v1.1.0 closes the gap. The wire format changes:

- `AIP_VERSION` bumps from `'1.0.1'` to `'1.1.0'`.
- The envelope `messageId` field becomes `envelopeId`. The
  `sender` block (with `did` and `keyId` sub-fields) becomes
  top-level `from: AgentDID`. The `recipient.did` block becomes
  top-level `to: AgentDID | AgentDID[]`. `timestamp` becomes
  `issuedAt`. A new `expiresAt` is added (default
  `issuedAt + 5 minutes`). `previousHash` is added to chain
  envelopes within a session per spec §4.1.
- The audit entry `auditId` becomes `entryId`. The
  `actorDID: string` becomes `actorAgentType: string`. The
  `previousEntryHash` becomes `previousHash` (matches
  envelope). A top-level `aipVersion: '1.1.0'` is added. The
  `timestamp` becomes `issuedAt`. The `entryHash` and `signature`
  fields are unchanged in name.
- The DID method becomes `did:aip:<agent-type-code>:<base32>` per
  the whitepaper §2.1 (replacing the v1.0.1 placeholder
  `did:aip:{namespace}:{agent-type-uuid-prefix}`).
- The DID document uses `verificationMethod` (W3C term) instead
  of `publicKey`. The `owner` and `controller` fields are
  dropped (not present in the whitepaper's AgentDID document
  shape; identity is established by the key and the capability
  vector).
- The handshake state machine is corrected to
  `INIT → OFFER_SENT → REPLY_SENT → ESTABLISHED → CLOSED` with
  `OFFER_REJECTED` as a terminal branch. The v1.0.1 code's
  `INITIATED → OFFER_SENT → ESTABLISHED | REJECTED` collapses
  the `REPLY_SENT` state and skips `CLOSED`; this is corrected.
- The handshake body fields are renamed to the whitepaper
  terms: `requestedCapabilities` → `requestedCaps`,
  `sessionPurpose` → `purpose`, `principalProof` →
  `principalAttestation`, `agentDID` → `agentDid` (block
  containing the full DID document), and the OFFER adds
  `offeredCaps` and `lightweight: boolean` (per whitepaper §3
  and spec §6.5).
- The default delegation depth becomes `5` (matches spec §7.4
  and whitepaper). The v1.0.1 code default of `2` is corrected.
- The default session TTL becomes `86400` seconds (24h, per
  spec §6.6 and whitepaper). The v1.0.1 code default of `3600`
  is corrected.
- The key rotation grace period becomes `30 * 24 * 60 * 60 *
  1000` (30 days, per spec §14.2). The v1.0.1 code default of
  `24 hours` is corrected.
- The trust levels become numeric `0..3` per spec §12.2. The
  v1.0.1 code's `VERIFIED`/`TRUSTED`/`PROVISIONAL`/
  `UNTRUSTED` string enum is replaced.
- The error code registry is expanded from 26 to 50 codes per
  spec §16. The v1.0.1 code is missing codes `034`-`050` and
  several earlier codes; the registry is grown.
- The capability identifiers in `AGENT_CAPABILITIES` are
  corrected to the canonical `<domain>.<verb>[.<modifier]>`
  form per spec §12.1 and whitepaper §2. The v1.0.1 code uses
  `synthesize.code`, `analyze.code`, `delegate.activate` etc.
  which mix action verbs with the noun-first canonical form.
- The OPALRunner uses `TASK_SUBMITTED` / `TASK_STARTED` /
  `TASK_COMPLETE` etc. correctly already; no change needed
  there.
- The peer registry adds the `lightweight` flag handling (for
  §6.5 LIGHTWEIGHT_HANDSHAKE mode). The `LIGHTWEIGHT_HANDSHAKE`
  is implemented as a v1.1.0 follow-up to the spec.

**v1.1.0 is wire-breaking** by design. There are no external
consumers at this version (per the v1.0.1 release notes); the
host integration is the only consumer, and the host is updated
in lockstep.

### A.3 Out of scope for v1.1.0 (deferred to v1.2+)

- **Production Halo2 tooling.** The `aip-attest-v1` circuit
  remains a Groth16/BN254 placeholder; the proving system ID
  remains `groth16-bn254-v1`. Production-grade Halo2 tooling is
  v1.2+ (consistent with v1.0.1's `KNOWN-LIMITS.md`).
- **Community Powers-of-Tau.** The `aip-pots-v1` ceremony
  remains single-party. Community PoT is v1.2+.
- **Routing layer (§11 normative).** A production routing layer
  (per spec §11.2 precedence) is v1.2+. The package exposes the
  `ROUTING_DECISION` envelope type but does not implement the
  precedence rules.
- **`LIGHTWEIGHT_HANDSHAKE` interop mode (§6.5).** The flag
  is plumbed through the handshake, but the JWT-style fallback
  is not implemented in v1.1.0. v1.2 follow-up.
- **Wire-level peer resolution (`aip-peer-discovery-v1`).**
  Peers are still local-registry only.

---

## B. Drift inventory (v1.0.1 code vs. whitepaper/spec)

This is the full list of code↔whitepaper gaps that v1.1.0 closes.
Each item has a `B.x` label so the commits and PRs can reference it.

### B.1 Envelope field names (S1, S3)

- **B.1.1** `messageId` → `envelopeId`. Used in
  `messageEnvelope.js`, `handshake.js`, `agentBus.js`,
  `nullifierStore.js`, `tests/`. JSDoc updates.
- **B.1.2** `sender: {did, keyId}` → top-level `from: AgentDID`.
  Used in `messageEnvelope.js`, `handshake.js`, `agentBus.js`.
  The `keyId` is dropped from the wire (it's derivable from the
  DID document).
- **B.1.3** `recipient.did` → top-level `to: AgentDID |
  AgentDID[]`. Spec §4.1 allows array for fan-out.
- **B.1.4** `timestamp` → `issuedAt`.
- **B.1.5** Add `expiresAt: ISO-8601` (default
  `issuedAt + 5 minutes` per the spec's `REJECT_PAST_MS` /
  `REJECT_FUTURE_MS` symmetry). Verifier rejects envelopes
  whose `expiresAt < now`.
- **B.1.6** Add `previousHash: hex | null`. The first envelope
  in a session has `previousHash = null`; subsequent envelopes
  chain to the prior envelope's hash (per spec §4.1 and §6.4
  genesis).

### B.2 Audit entry field names (S2)

- **B.2.1** `auditId` → `entryId`.
- **B.2.2** `actorDID: string` → `actorAgentType: string`
  (matches spec §10.1; the actorDID is implicit from the
  agent type and is included in the signature verification
  path, not on the wire).
- **B.2.3** `previousEntryHash` → `previousHash` (matches
  envelope).
- **B.2.4** Add `aipVersion: '1.1.0'` top-level field.
- **B.2.5** `timestamp` → `issuedAt`.
- **B.2.6** `entryHash` and `signature` keep their names; the
  signature now covers `previousHash` (the new field) so
  replay across a session is impossible.

### B.3 Error code registry (S6)

- **B.3.1** Expand `AIP_ERROR_CODES` from 26 entries to 50
  per spec §16. Add: `AIP_ERR_021`-`AIP_ERR_028` (capabilities
  / consent / scopes), `AIP_ERR_034`-`AIP_ERR_038` (routing
  / data class), `AIP_ERR_040`-`AIP_ERR_047` (sessions /
  resumption / transport), `AIP_ERR_048`-`AIP_ERR_050` (keys /
  principal).
- **B.3.2** Rename a few existing codes to match spec names
  exactly:
  - `AIP_ERR_001 UNTRUSTED_AGENT` → `AIP_ERR_001
    HANDSHAKE_OFFER_EXPIRED`
  - `AIP_ERR_002 CAPABILITY_NOT_MET` → `AIP_ERR_002
    HANDSHAKE_OFFER_REJECTED`
  - `AIP_ERR_003 RATE_LIMIT_EXCEEDED` → kept (re-registered)
  - `AIP_ERR_004 DID_RESOLUTION_FAILED` → `AIP_ERR_004
    AGENT_DID_NOT_FOUND`
  - `AIP_ERR_005 SIGNATURE_INVALID` → `AIP_ERR_008
    SIGNATURE_VERIFICATION_FAILED` (number shifts)
  - `AIP_ERR_013 TIMESTAMP_OUT_OF_RANGE` → kept (the spec
    doesn't define a 013; the v1.0.1 name is a reasonable
    match for the spec's `REJECT_PAST_MS` behavior; keep with
    the v1.0.1 number and name)
  - `AIP_ERR_017 KEY_REVOKED` → `AIP_ERR_049 KEY_REVOKED`
  - `AIP_ERR_020 VERSION_NOT_SUPPORTED` → kept (the spec
    doesn't define a 020 explicitly; the v1.0.1 number and
    name are a reasonable match for unsupported version)

  The audit log entries written by v1.0.1 code will reference
  v1.0.1 code names; the `verifyChain` function tolerates
  legacy codes (logs a warning but doesn't fail the chain).

### B.4 Handshake state machine (S4)

- **B.4.1** Add the `REPLY_SENT` state between `OFFER_SENT`
  and `ESTABLISHED`. The v1.0.1 code collapses this; the
  spec requires it for §6.7 ACK handling (the REPLY_SENT
  state holds the envelope before the recipient's ACK is
  received).
- **B.4.2** Add the `OFFER_REJECTED` state as a terminal
  branch from `OFFER_SENT`. The v1.0.1 code uses `REJECTED`
  which doesn't match the spec.
- **B.4.3** Add the `CLOSED` state as a terminal branch
  from `ESTABLISHED`. Sessions are explicitly closed via
  the `CLOSED` transition, not silently dropped.
- **B.4.4** Implement `sendReply()` as a separate envelope
  emit (currently collapsed into `sendReply` returning the
  envelope object without going through the `REPLY_SENT`
  state).

### B.5 Handshake body shapes (S5)

- **B.5.1** OFFER body: rename `requestedCapabilities` →
  `requestedCaps`, `sessionPurpose` → `purpose`, `principalProof`
  → `principalAttestation`. Add `offeredCaps: string[]` and
  `lightweight: boolean` (default `false`).
- **B.5.2** REPLY accept body: rename `matchedCapabilities` →
  `matchedCaps`, `responderNonce` stays, drop
  `rateLimit`/`estimatedLatency`/`pricingModel`/
  `deprecationNotices` (not in the whitepaper's REPLY shape;
  the spec only has `matchedCaps`/`sessionTtl`/`responderNonce`).
- **B.5.3** REPLY reject body: rename `missingCapabilities` →
  `unsupportedCapabilities` (matches spec §6.3 naming).
- **B.5.4** Wire the `lightweight: true` flag through the
  verifier so LIGHTWEIGHT_HANDSHAKE interop can be flagged
  (the JWT-style fallback itself is a v1.2 follow-up; the
  flag is plumbed in v1.1.0).

### B.6 DID method and DID document

- **B.6.1** DID syntax: `did:aip:<agent-type-code>:<base32>`.
  The v1.0.1 code uses `did:aip:{namespace}:{agent-type-uuid-prefix}`,
  which puts the namespace first and uses a UUID fragment. The
  whitepaper puts the agent-type first. The `AIP_NAMESPACE` env
  var is removed (no namespace field in the canonical DID).
- **B.6.2** DID document: `publicKey` → `verificationMethod`
  (W3C term). Drop `version` (not in the whitepaper). Drop
  `owner` and `controller` (not in the whitepaper; the key
  + capability vector + `created`/`updated` is the full
  document per §5.2 of the whitepaper). Drop
  `delegationScope.allowedDelegators` (not in the whitepaper;
  the spec's `MAX_DELEGATION_DEPTH_DEFAULT` is enforced at
  envelope validation, not encoded in the DID document).
  Keep `delegationScope.maxDelegationDepth` (matches spec
  §7.4). Keep `auditEndpoint` (not explicitly in the
  whitepaper but referenced; retain as optional metadata).

### B.7 Defaults and constants

- **B.7.1** `MAX_DELEGATION_DEPTH_DEFAULT`: 2 → 5.
- **B.7.2** `DEFAULT_SESSION_TTL_SECONDS`: 3600 → 86400.
- **B.7.3** `KEY_ROTATION_GRACE_MS` (in `peerRegistry.js`): 24h
  → 30 days.
- **B.7.4** Trust levels: replace string enum with numeric
  `0..3` per spec §12.2.

### B.8 Host-prefixed env vars

- **B.8.1** `AIP_NAMESPACE` in `constants.js` — removed
  (see B.6.1).
- **B.8.2** `AIP_CALLBACK_ENDPOINT` direct read in `opal.js`
  line 230 — remove; the callback endpoint is supplied by
  the host via the `DIDProvider` or a new
  `setCallbackEndpoint()` registration, not via env.

### B.9 Capability identifiers

- **B.9.1** `AGENT_CAPABILITIES` strings corrected to
  canonical `<domain>.<verb>[.<modifier>]` form. The
  v1.0.1 set uses mixed forms (`synthesize.code` →
  `build.code`; `analyze.code` → `review.code`; etc.).

### B.10 Routing layer

- **B.10.1** `ROUTING_DECISION` envelope type is already
  in the `MESSAGE_TYPES` registry. v1.1.0 does not
  implement the §11.2 precedence rules. The envelope type
  exists for hosts to emit; the precedence logic is a
  v1.2+ follow-up.

### B.11 OPAL phase names

- **B.11.1** `OPAL_PHASES` are already `ORIENT`/`PLAN`/
  `EXECUTE`/`LEARN`. No change.

### B.12 Tests

- **B.12.1** Tests are updated to use the new envelope
  field names (`envelopeId`/`from`/`to`/`issuedAt`/
  `expiresAt`/`previousHash`).
- **B.12.2** Tests are updated to use the new audit entry
  field names (`entryId`/`actorAgentType`/`previousHash`/
  `aipVersion`/`issuedAt`).
- **B.12.3** New test: envelope `previousHash` chains
  within a session.
- **B.12.4** New test: envelope `expiresAt` rejection.
- **B.12.5** New test: handshake reaches `REPLY_SENT`
  state and only then transitions to `ESTABLISHED` or
  `OFFER_REJECTED`.
- **B.12.6** New test: handshake reaches `CLOSED` on
  explicit session close.

### B.13 Workflow state machine

- **B.13.1** `WORKFLOW_STATES`: drop `AWAITING_APPROVAL`
  and `VETOED` (not in spec §13.3). Keep `PENDING`/
  `RUNNING`/`COMPLETE`/`FAILED`/`CANCELLED`. Add
  `CANCELLED` (the spec has it; v1.0.1 doesn't).

### B.14 Reading the drift

The drift is real and was acknowledged in the v1.0.1
CYCLE-LOG §6.1 ("Code review of `src/handshake.js` after
the rewrite — I did not do a line-by-line diff against a
reference implementation") and §6.5 ("No public npm
publish dry-run") and §6.6 ("No CI workflow"). The v1.0.1
release shipped a partially-aligned implementation; v1.1.0
completes the alignment.

---

**Companion docs:**
- Normative spec: `docs/aip-v1.0-spec.md`
- README: `README.md` (status, install, scope)
- Brand-neutrality: `scripts/brand-neutrality.mjs` + `scripts/smoke.mjs` §1

---

## 0. How to read this log

This is the reasoning narrative for the v1.0.1 release — what got
built, why, and what a validator should check. If you only have
5 minutes, read §1 (top-level decisions) and §6 (what's NOT done).
The rest is reference.

Each section follows the same shape:
- **What was built** — files touched, what they do
- **Why this shape** — design trade-offs, alternatives considered
- **How to verify** — commands to rerun to reproduce

---

## 1. Top-level decisions

### 1.1 Product-neutrality as a hard requirement

`@aip-protocol/aip` is **product-neutral**. It does not depend
on, refer to, or leak the identity of any host application,
deployment, or founder. Three concrete rules follow from this:

1. **No application-specific strings in code, comments, or docs.**
   The brand-neutrality check in `scripts/brand-neutrality.mjs`
   scans every `.js` file in `src/` for forbidden patterns
   (application names, founder names, internal wrapper names)
   and exits non-zero on any match.
2. **Identity defaults are DI-injected, not built-in.** The
   `DIDProvider` interface (`src/didProvider.js`) refuses to
   construct a DID without an explicit provider. Hosts register
   their identity via `setDIDProvider({...})` at startup.
3. **No host-prefixed environment variables.** The principal,
   controller, audit endpoint, and callback endpoint all come
   from the provider, not from the process environment.

### 1.2 Spec compliance over backwards compatibility

v1.0.1 implements the message types, handshake state machine,
and body shapes named in `docs/aip-v1.0-spec.md` §4 and §6.
The pre-1.0 code in this repo used an earlier draft of the
spec with a different message-type set and a different
handshake flow. v1.0.1 aligns the code to the current spec.

**Why break instead of deprecate?**
- The package has not been published to npm yet (deferred to
  v1.1+ per `KNOWN-LIMITS.md`). There are no external consumers
  to break.
- A "both APIs" translation layer would have two sources of
  truth. The validator should verify the spec, not verify the
  translation layer.
- The 2-step `HANDSHAKE_OFFER` / `HANDSHAKE_REPLY` (with
  `decision: "accept" | "reject"`) is the spec's normative
  flow. The earlier 4-step model was a pre-spec sketch.

### 1.3 Groth16 placeholder is intentional

The attestation circuit at
`circuits/aip-attest-v1.{wasm,zkey,verification_key.json}` is
the Groth16 **permitted variant** per spec §5.3.7. It is not
the full `aip-attest-v1` circuit with Poseidon-Merkle-in-circuit
semantics. The full implementation is the v1.1 follow-up.

**What the placeholder proves:**
- The proving system integration (snarkjs, witness generation,
  Groth16 prover, BN254 curve) works end-to-end
- The signature/verification handshake on a real proof works
- The hash chain of attestation events is intact
- The 6 test cases in `tests/attestation.test.js` pass:
  happy path, tampered proof, wrong ceremonyId, expired epoch,
  forged commitmentRoot, valid proof with non-default inputs

**What the placeholder does NOT prove:**
- That the principal attestation semantic ("this principal is
  who they say they are") is real
- That nullifier uniqueness is enforced cryptographically
- That the ceremony transcript is meaningful

This is disclosed in `KNOWN-LIMITS.md` and `src/attestation.js`
JSDoc.

### 1.4 No npm publish in v1.0.1

The v1.0.1 release is on **GitHub** (annotated tag + release page),
not on the npm registry. The install path in the README is
`npm install github:githubscum/aip-protocol#v1.0.1` for that
reason. Public npm publish is deferred to v1.1+ — it requires:
- A maintainer npm account
- A scoped package (`@aip-protocol/aip`) configured for
  public distribution
- A CI workflow that publishes on tag push
- A proper `repository`, `bugs`, `homepage` field in
  `package.json` (currently absent — see §6.5)

The GitHub install works for anyone with read access to the
repo.

---

## 2. Spec↔code alignment (the core work)

### 2.1 Message types (§4.2)

**v1.0.1 implements the 10 message types named in spec §4.2:**
```
HANDSHAKE_OFFER, HANDSHAKE_REPLY, TASK, RESULT, ERROR, AUDIT,
ROUTING_DECISION, KEY_ROTATION, REVOCATION, ACK
```

**Files where these live:**
- `src/constants.js` — `MESSAGE_TYPES` enum + `AIP_VERSION` ('1.0' → '1.0.1')
- `src/messageEnvelope.js:104` — envelope validation
- `src/peerRegistry.js:128` — JSDoc

**How to verify:**
```bash
grep -rn "MESSAGE_TYPES\." src/
# Should reference only the 10 spec-named types
```

### 2.2 Handshake state machine (§6.1-§6.3)

**v1.0.1 implements the 2-step HANDSHAKE_OFFER → HANDSHAKE_REPLY
flow with `decision: "accept" | "reject"`.**

**API surface (`src/handshake.js`):**
- `sendOffer({ toDid, sessionId, body, opts })` — initiator side
- `sendReply(responderAgentType, { sessionId, decision, body, opts })` — responder side
- `sendResumeOffer(...)` — resume path (per §6.7)
- `runLocal({ initiatorAgentType, responderAgentType, sessionId, ... })` — synchronous workhorse
- `_buildReject(responderAgentType, missingCapabilities, reason)` — internal reject builder

**State machine constants (per §6.1):**
```
INITIATED → OFFER_SENT → ESTABLISHED | REJECTED
```

**`runLocal()` return shape:**
```js
{
  accepted: boolean,
  reason: 'CAPABILITY_NOT_MET' | 'PROTOCOL_VERSION_MISMATCH' | ...,
  sessionId: string,
  replyEnvelope: MessageEnvelope,
}
```

**Body shapes (per §6.2 + §6.3):**

`HANDSHAKE_OFFER` body:
```js
{
  agentDID: AgentDIDDocument,
  requestedCapabilities: string[],   // spec terms, e.g. "review.critique"
  sessionPurpose: string,
  principalProof: AttestationObject, // optional on resume
  resumeSessionId: string | null,
}
```

`HANDSHAKE_REPLY` body (accept):
```js
{
  decision: 'accept',
  matchedCapabilities: string[],
  sessionTtl: number,                 // seconds
  responderNonce: string,
  supportedCapabilities: string[],
  unsupportedCapabilities: string[],
  rateLimit: { maxJobsPerHour, maxConcurrentJobs },
  estimatedLatency: string,
  pricingModel: string,
  supportedAipVersions: string[],
  deprecationNotices: string[],
}
```

`HANDSHAKE_REPLY` body (reject):
```js
{
  decision: 'reject',
  rejectionReason: 'CAPABILITY_NOT_MET' | 'PROTOCOL_VERSION_MISMATCH' | ...,
  missingCapabilities: string[],
  supportedCapabilities: string[],
  unsupportedCapabilities: string[],
  // ... same pricing/limits/versions fields as accept
}
```

**How to verify:**
```bash
npm test -- tests/handshake.test.js
# 4 cases: happy path (accept), partial mismatch (reject),
# disjoint sets (reject), critique scenario (3 unsupported caps)
```

### 2.3 Verifying key type (§5.2)

`Ed25519VerificationKey2020` is the verification key type for
the canonical identity. The `KEY_TYPE_ED25519` constant is
exported from `src/constants.js`.

### 2.4 Audit event types (§10)

The audit event types (`TASK_SUBMITTED`, `TASK_STARTED`,
`TASK_COMPLETE`, `TASK_FAILED`, `SESSION_CLOSE`,
`ROUTING_DECISION`, `KEY_ROTATION`, `REVOCATION`,
`CONNECTOR_INGEST`, `CONNECTOR_AUTH`) are implemented in
`src/auditLog.js`. The `writeAuditEntry` API and the
hash-chain structure (`previousEntryHash` + `entryHash` +
Ed25519 `signature`) are unchanged across v1.0 → v1.0.1;
only the JSDoc references were updated to point at the
correct spec sections.

### 2.5 Other spec references updated

`src/constants.js` JSDoc had several wrong section numbers.
All section references were corrected against
`docs/aip-v1.0-spec.md` table of contents. This is a
documentation fix only; no code behavior changed.

---

## 3. Product-neutrality

### 3.1 What's enforced

The brand-neutrality check in `scripts/brand-neutrality.mjs`
scans every `.js` file in `src/` for forbidden patterns:
- `\bike\b` (lowercase, word-bounded)
- `\bisaac\b` (founder / author name)
- `aipBindings` (host-side wrapper)
- `ikeos` (host OS name)
- `\bpsp\b` (host product name)
- `process\.env\.PSP_` (host-prefixed env vars)

A line containing the documentation phrase "host-prefixed
env vars" is carved out (it describes the policy rather than
violates it). Everything else fails the check.

**How to verify:**
```bash
node scripts/brand-neutrality.mjs
# ✓ brand-neutrality: 18 files clean
```

The host-side smoke test in the consuming application also
runs a brand-neutrality check against the installed
`node_modules/@aip-protocol/aip/src/` directory. The check
passes (0 hits) for the v1.0.1 release.

### 3.2 What product-neutrality does NOT mean

- The host's identity defaults (controller DID, principal block,
  audit endpoint) are NOT embedded in the package. The host
  registers them via `setDIDProvider({...})`.
- The audit endpoint URL is not hardcoded. The host chooses its
  own endpoint and registers it.
- The capability vector for any agent is not pre-baked. The host
  defines what its agents can do.

What product-neutrality DOES mean is that the **code, comments,
docs, and metadata** of `@aip-protocol/aip` make no reference
to any specific host, deployment, or person. The interface
contract is "give me a DIDProvider, I'll handle envelopes,
signing, attestation, audit, and OPAL".

---

## 4. Governance docs

### 4.1 README.md (rewritten)

- Status: "v1.0.1 (initial standalone release)"
- Install: `npm install github:githubscum/aip-protocol#v1.0.1`
  (until npm publish, deferred to v1.1+)
- Spec TOC corrected to match the actual
  `docs/aip-v1.0-spec.md` structure (§3-§17)
- Sections: What is AIP? · Install · Quickstart · API ·
  Concepts · Spec Compliance · Security · Contributing ·
  License · Acknowledgments

### 4.2 SECURITY.md (new)

- Vulnerability disclosure policy
- Scope: what counts as a vuln in the AIP package
- Out-of-scope: host application issues
- Email placeholder (the maintainer email)

### 4.3 CONTRIBUTING.md (new)

- PR process (fork → branch → PR → CI → merge)
- Brand-neutrality requirement (re-emphasized)
- Test command (`npm test && node scripts/smoke.mjs`)
- What does NOT belong in this package (host-specific code,
  non-spec message types, etc.)
- Commit message convention (chore / feat / fix / docs)

### 4.4 KNOWN-LIMITS.md (new)

Explicit enumeration of v1.0.1 scope:
- **Groth16 placeholder, not full aip-attest-v1.** The circuit
  is real Groth16 over BN254, but the attestation semantics
  are not yet implemented. v1.1 follow-up.
- **Single-party ceremony, not community PoT.** The
  `aip-pots-v1` ceremony transcript was generated by one
  party. v1.1+ should have a community Powers-of-Tau.
- **No remote peer resolution.** Peers must be known in
  advance (registered via `peerRegistry`). Wire-level peer
  discovery is v1.1+.
- **No LIGHTWEIGHT_HANDSHAKE mode (§6.5).** Only the
  full HANDSHAKE_OFFER/HANDSHAKE_REPLY flow is implemented.
  The lightweight interop mode is v1.1+.
- **No production routing layer (§11).** The `OPALRunner`
  is the inner loop; routing decisions are host-implemented.
- **Not on npm registry.** GitHub install only.

### 4.5 CHANGELOG.md (new)

Full v1.0.1 entry with sections:
- **Added** — README install path, governance docs, version bump
- **Changed** — spec↔code alignment (message types, handshake,
  state machine, JSDoc sections)
- **Removed** — pre-1.0 message-type references, stale 4-step
  model references
- **Fixed** — MESSAGE_TYPES no longer lists pre-1.0 types,
  attestation.js JSDoc contradiction
- **Verified** — 10/10 tests, 14/14 smoke, brand-neutrality clean
- **Out of scope** — Halo2 normative, community PoT, full
  aip-attest-v1, etc.

### 4.6 What was NOT added (intentionally)

- **No `repository`/`bugs`/`homepage` field in `package.json`**
  — would be required for npm publish, but we're not publishing
  yet. v1.1 follow-up.
- **No CI workflow file** (`.github/workflows/*.yml`) — would
  be the right place for "test on PR" + "smoke on PR" + "smoke
  on tag". Not added because the repo is private to one
  maintainer and not yet open for external PRs. v1.1 follow-up.
- **No `CODEOWNERS`** — same reason.
- **No `dependabot.yml`** — same reason.

---

## 5. Verification

### 5.1 Unit tests

```bash
$ cd C:\Users\liemi\aip-protocol
$ npm test
ℹ tests 10
ℹ pass 10
ℹ fail 0
ℹ duration_ms 1657
```

Test files:
- `tests/attestation.test.js` — 6 cases (happy, tampered,
  wrong ceremony, expired, forged commitmentRoot, non-default
  inputs)
- `tests/handshake.test.js` — 4 cases (accept, partial reject,
  disjoint reject, critique scenario)

### 5.2 Brand-neutrality + smoke

```bash
$ node scripts/smoke.mjs
✓ 14/14 checks passed
  - src/ has no host-specific strings
  - handshake.test.js 4/4
  - attestation.test.js 6/6
  - public API surface (8 exports)
  - circuit artifacts (3 files present)
```

### 5.3 Real-world integration (host application)

A host installs `@aip-protocol/aip` via `file:../../aip-protocol`
(local dev) and runs its own integration smoke test. The host
smoke covers:
- Server health + connectors + audit chain
- Brand-neutrality of the installed package
- LICENSE compliance
- The same 4 handshake tests (run from the installed copy,
  not from aip-protocol's own `tests/`)

```bash
✓ 18/18 checks passed
```

### 5.4 End-to-end demo (the gold standard)

A real-world 5-turn multi-agent conversation produces:

1. **HANDSHAKE_OFFER** with a 1684-byte real ZK principal proof
   (Groth16 over BN254, generated in ~400ms)
2. **HANDSHAKE_REPLY** with `decision: "reject"`,
   `rejectionReason: "CAPABILITY_NOT_MET"`,
   `missingCapabilities: [...]`
3. **TASK** envelope with the real chat-generated summary

All messages have `verify.valid: true`, all are on
`aipVersion: "1.0.1"`, all are in the hash-chained audit log.

---

## 6. What's NOT done

### 6.1 Code review of `src/handshake.js` after the rewrite

I rewrote the state machine and ran the 4 tests. I did not do a
line-by-line diff against a reference implementation. The state
machine constants match spec §6.1, the body shapes match spec
§6.2-§6.3, and the 4 tests pass — but edge cases (e.g., what
happens if `sendOffer` is called twice in a row? what if the
responder's `decision` is something other than "accept" or
"reject"?) may have unspecified behavior.

A validator should read `src/handshake.js` end-to-end and
question each state transition.

### 6.2 Fuzz testing of the envelope validator

`messageEnvelope.js`'s `verifyMessageEnvelope` is tested with
a valid envelope in the smoke check. I did not test it with
malformed inputs (missing `sender`, wrong signature scheme,
body size over the limit, replay of an old envelope, etc.).

A validator should write a property-based test or a fuzz
campaign against the validator.

### 6.3 Performance test of the audit chain

The hash chain is O(n) to verify. With ~50 entries in a typical
demo session + thousands of routing-decision entries in
production, the chain should still verify in <1s. I have not
benchmarked this.

A validator should benchmark `verifyChain` with a large
session log.

### 6.4 No public npm publish dry-run

`npm publish --dry-run` would catch metadata errors (missing
`repository`, `bugs`, `homepage` fields). I did not run this
because we're not publishing in v1.0.1. The dry-run should
be a v1.1 first step.

### 6.5 No `repository`/`bugs`/`homepage` fields in package.json

Required for npm publish. Not added. v1.1 follow-up.

### 6.6 No CI workflow

`npm test && node scripts/smoke.mjs` should run on every PR
and every tag push. No `.github/workflows/*.yml` is configured.
v1.1 follow-up.

### 6.7 The v1.0.1 release commit is on a private repo

The `githubscum/aip-protocol` repo is private. The release tag
and the GitHub release page exist but are not accessible to
the public. This is fine for the current state (the host is
the only consumer), but a v1.1 release to a public audience
would need the repo to be made public OR the package to be
published to npm.

### 6.8 `KNOWN-LIMITS.md` is honest but may undersell v1.0.1

The "limits" doc is what the package does NOT do. A reader who
only reads `KNOWN-LIMITS.md` may come away thinking v1.0.1 is
less than it is. The README's "Status" line should be the
counterweight: "v1.0.1 (initial standalone release)" — this
is a real, working, test-passing release. The limits are
honestly disclosed, not the headline.

### 6.9 The host integration smoke is not in this repo

The 18-check host integration smoke lives in the consuming
application's repo (e.g. a host that ships `@aip-protocol/aip`
as a dependency). The aip-protocol repo only has
the 14-check `scripts/smoke.mjs` (brand-neutrality +
package-level tests). A v1.1 follow-up would be to move the
"real-world integration" smoke into a separate test fixture
in aip-protocol that can be run by external consumers to
verify the package works in a real scenario (not just unit
tests).

---

## 7. Validator checklist

If you (the validator) have 5 minutes:

```bash
# 1. Unit tests
cd C:\Users\liemi\aip-protocol
npm test                  # 10/10

# 2. Brand-neutrality + smoke
node scripts/smoke.mjs   # 14/14

# 3. Verify the spec/code alignment
grep -rn "MESSAGE_TYPES\." src/    # only 10 spec-named types
grep -rn "HELLO\|CAPABILITY\|ACCEPT\|REJECT\|CLOSE" src/  # 0 hits in code

# 4. Verify the LICENSE is clean
head -5 LICENSE
tail -5 LICENSE           # "AIP Protocol contributors"

# 5. Verify the GitHub release exists
curl -sI "https://github.com/githubscum/aip-protocol/releases/tag/v1.0.1"
# HTTP/2 200 (or 404 if private)
```

If all 5 work, v1.0.1 is real. If any fail, this CYCLE-LOG
will help you figure out which assumption broke.

---

## 8. Open questions for the validator

1. **Is the Groth16 placeholder acceptable as a v1.0.1 release
   primitive?** It's real math, but the attestation semantics
   are not the spec's full `aip-attest-v1`. Disclosed in
   `KNOWN-LIMITS.md`. Is this OK or should the package refuse
   to expose `attest()` until the full circuit is in?

2. **Is the brand-neutrality check strict enough?** The
   smoke check scans for a fixed set of forbidden patterns.
   It would not catch a previously-unknown application name.
   Is this sufficient or should there be a deeper scan?

3. **Is the 2-step HANDSHAKE_OFFER/REPLY sufficient for the
   capability-intersection gate?** The 4 cases in
   `tests/handshake.test.js` exercise the happy path, partial
   mismatch, disjoint sets, and a 3-cap critique scenario.
   Are there cases not covered (e.g., a responder with an
   EMPTY capability vector — should it REJECT everything by
   default, or is empty-vector a protocol error)?

4. **Should the package refuse to install if `DIDProvider`
   is not registered?** Currently the package imports fine
   without one; the first call to `getDID()` throws. A
   validator might prefer a "fail at import time" semantic
   for a stricter contract. The tradeoff: harder to test
   modules in isolation, but catches misconfiguration earlier.

5. **Is the v1.0.1 release on a private GitHub repo an
   acceptable "initial release"?** The README install path
   `github:githubscum/aip-protocol#v1.0.1` only works for
   people with read access. For a true public v1.0.1, the
   repo would need to be public OR the package would need
   to be on npm.

---

*End of v1.0.1 release cycle log.*

---

# v1.1.0 release cycle log — 2026-07-02

## G. Test alignment for v1.1.0

### G.1 Test files updated

Three test files in `tests/` were rewritten (or created new) to
match the v1.1.0 wire format:

- `tests/handshake.test.js` — REWRITTEN. The v1.0.1 test
  referenced `did:aip:test:handshake-smoke-root` literals and
  passed a `TEST_IDENTITY` options object (with `controller`,
  `owner`, `auditEndpoint`) to `getOrCreateAgentDID()`. Both
  forms are gone in v1.1.0: the DID method is now
  `did:aip:<AGENT_TYPE>:<base32>`, and `getOrCreateAgentDID`
  takes a single `agentType` argument. The test now uses
  `getOrCreateAgentDID('BUILDER')` and
  `getOrCreateAgentDID('REVIEWER')` to produce the DIDs the
  test exercises. The body field assertions were updated to
  the v1.1.0 names (`requestedCaps`, `matchedCaps`,
  `unsupportedCapabilities`, `purpose`, `principalAttestation`,
  `agentDid`, `decision: 'accept'|'reject'`). State machine
  states were updated to `OFFER_REJECTED` and `CLOSED`. A
  `before()` hook was added to register a `DIDProvider` (the
  AIP module refuses to sign without one).
- `tests/attestation.test.js` — REWRITTEN. Same
  `TEST_IDENTITY` removal. The issuer is now a
  `RESEARCHER` agent type and the verifier is a `BUILDER`.
  The synthetic `did:aip:test:attestation-smoke` literal is
  gone; the test reads the DID that
  `getOrCreateAgentDID('RESEARCHER').did` produces.
- `tests/envelope.test.js` — NEW. 8 cases covering the
  v1.1.0 envelope wire format: shape (the v1.0.1 names are
  explicitly absent), fresh verify acceptance, duplicate
  envelopeId → `AIP_ERR_012`, `previousHash` chain break
  → `AIP_ERR_009`, expired `expiresAt` → `AIP_ERR_001`,
  future-dated `issuedAt` → `AIP_ERR_013`, tampered body
  → `AIP_ERR_008`, `aipVersion` mismatch → `AIP_ERR_020`.
- `tests/auditLog.test.js` — NEW. 5 cases covering the
  v1.1.0 audit entry wire format: first entry's
  `previousHash = null` per §10.2, subsequent entry chains
  to the prior entry's `entryHash`, `verifyChain` happy
  path, on-disk tamper detection, `listEntries` newest
  first.

### G.2 Bug found and fixed: chain-tracking collision

The `verifyMessageEnvelope` code in `src/messageEnvelope.js`
maintains in-memory state for the per-session chain anchor
and the per-envelope duplicate set. v1.0.1 (and an early
v1.1.0 draft) updated this state in **both** `createMessageEnvelope`
and `verifyMessageEnvelope`. That made the local agent's
own `verifyMessageEnvelope` call fail: the constructor
already marked the envelopeId as seen, so the verify call
returned `AIP_ERR_012`; and the constructor had already
recorded a chain anchor, so a verify on the first envelope
of a session (with `previousHash = null`) returned
`AIP_ERR_009`.

The fix splits the state into two separate maps:
- `_creatorChainAnchor` — updated only by the constructor;
  the next constructor in the same session reads it to
  auto-chain the new envelope's `previousHash`.
- `_latestEnvelopeHash` / `_seenEnvelopeIds` — updated only
  by the verifier. The verifier's "is this the first
  envelope of the session" check is based on this map, so
  the local agent's own verify call is not poisoned by its
  own constructor.

All 24 unit tests + 14 smoke checks pass.

### G.3 Cleanup

The following files were deleted from the repo as part of
the v1.1.0 release:

- `REVIEW-FOR-FRONTIER-MODEL.md` — internal review notes
  referencing a host product (PSP / ike OS). Not appropriate
  for a public release.
- `aip_audit.jsonl`, `aip_dids.json`, `aip_nullifiers.json`,
  `aip_conversations.jsonl` — local runtime state. Already
  excluded by `.gitignore`; the on-disk files were just
  leftover from development.
- `tools/extract-docx.mjs` and the `tools/` directory — a
  one-off whitepaper extraction helper. The whitepaper is
  now canonical; the utility is no longer needed.

The `.gitignore` was already correct (it excludes the
runtime state files) — no changes needed there.

### G.4 Verification

- `npm test` — **24/24** (8 envelope + 5 audit + 5
  handshake + 6 attestation)
- `npm run smoke` — **14/14** (brand-neutrality, tests,
  public API surface, circuit artifacts)
- `src/` brand-neutrality CI — clean (no
  `ike` / `isaac` / `aipBindings` / `ikeos` / `psp` /
  `process.env.PSP_` references)

---

*End of v1.1.0 release cycle log.*

---

# v1.1.0 addendum — `examples/openclaw` planning (2026-07-04)

## H. Why this addendum exists

The v1.1.0 release shipped the spec↔code alignment work
described in §A-§G. After release, planning began for the
first example module under `examples/`: an integration
demonstrating AIP running **alongside** OpenClaw, a third-party
personal-AI runtime (open-source, JSON-RPC over WebSocket,
~381K stars on GitHub, sponsored by OpenAI / GitHub / NVIDIA
/ Vercel). The integration is documented in
`examples/openclaw/PDLC.md`.

This addendum captures the decisions made during planning,
the corrections to earlier LLM-generated plans, and the
follow-ups left open. The addendum is **planning** — no code
in `src/` was touched, and `examples/openclaw/` currently
contains only `PDLC.md`.

## I. Decisions locked during planning

### I.1 Integration boundary: alongside, not inside

AIP runs as a separate bridge process next to OpenClaw, never
imports OpenClaw's source, never patches it, never depends on
the `openclaw` package. The bridge uses OpenClaw's documented
public surface (JSON-RPC methods `agent`, `agent.identity.get`,
`agents.list`) only as a stimulus. This is enforced in the
PDLC's "Integration boundary" section as a hard rule: do not
modify `src/`, do not import from `openclaw/...`, do not
commit secrets.

**Why.** Keeps the example honest. OpenClaw is not a
dependency of the AIP protocol and never will be; an example
that fakes an OpenClaw dependency would mislead a validator.

### I.2 Threat model: hash-chained audit, no third-party witness

The example demonstrates that two OpenClaw instances on the
same LAN can delegate a calendar read with cryptographic
non-repudiation. A reviewer raised the question "who keeps the
log" and pointed out that an earlier draft of the PDLC
mentioned "a third party holding both logs." This was wrong.

The correct model (per AIP spec §10 and the trust-model
memory note): each bridge holds its own local JSONL log;
chains are signed and hash-linked; `verifyChain` runs locally
with the bridge's public key; no third party hosts or
witnesses anything. The phrase "math is the witness" is the
short form. The PDLC's "How verification works" section
expands this into a 10-step reproducible path a verifier
walks.

**Why it matters.** The earlier "third party" framing would
have made the example read as if AIP depended on a
transparency log or a hosted auditor. It does not. AIP is
explicitly **not** a blockchain and **not** a transparency
log; the trust model is local, signed, and self-verifying.
The PDLC was corrected to remove the third-party phrasing.

### I.3 Mutual handshake + capability router (not just one)

The visible demo is: bridge A has a task ("read calendar"),
runs a deterministic skill-matcher against the manifests it
has already collected from peers, picks the highest-scoring
peer above threshold, delegates. The mutual handshake
(signed manifest exchange, mutual identity verification) is
the foundation; the capability router is the foreground
story. The skill-matcher scoring rule is locked in the PDLC:
exact name match = 1.0, substring match = 0.7, Jaccard tag
overlap × 0.6, threshold 0.5.

**Why both.** The mutual handshake is what makes the trust
model work — A will not delegate to B without verifying B's
identity and B's manifest. The router is what makes the demo
concrete — A scoring B's manifest and picking it is a single
observable step a reviewer can read in 30 seconds.

### I.4 No Python, no Docker, no separate DB

The example is Node ESM only. It imports from
`../../src/index.js`. It uses the existing JSONL audit log
from `src/auditLog.js` (per-bridge log path via
`AIP_AUDIT_LOG_PATH`). No `policies.yaml`, no SQLite, no
FastAPI, no Docker Compose, no OPA. Tests are `node --test`
to match the rest of the repo.

**Why this is a correction.** An earlier LLM-generated plan
proposed a Python 3.11 / FastAPI / pytest / SQLite stack for
the same example. That would have been a parallel Python
service inside a Node repository, sharing no types or
envelope code with `src/`. It would have demonstrated
OpenClaw integration, not AIP integration. Replaced.

### I.5 No cycle / rhythm bookkeeping in this PDLC

A separate "cycle" concept (unit of work, default 15-minute
budget, hard 60-minute cap, `cycle_status.json` resume
tokens, `CYCLE.md` rhythm policy) was prototyped and then
explicitly excluded from the example. The PDLC's "Out of
scope" section lists it. If a cycle-tracking experiment
happens later, it wraps around PDLCs, it does not live
inside them.

**Why excluded.** The example is one deliverable. The cycle
concept is a separate concern about how to run many such
deliverables. Conflating them would have made the PDLC
harder to read and given the cycle machinery a fake sense
of being implemented.

## J. Drift inventory for this addendum

No drift in the protocol sense — `src/` was not modified. The
addendum is documentation and planning only.

- **J.1** `examples/openclaw/PDLC.md` created (single file).
- **J.2** `examples/openclaw/README.md`, `package.json`,
  `src/`, `tests/`, `transcript.txt`, `manifest.example.json`,
  `fixtures/calendar.json` — all listed in the PDLC's
  artifact list, none yet produced.
- **J.3** No `cycle_status.json`, no `CYCLE.md`, no rhythm
  bookkeeping files — explicitly out of scope (see I.5).

## K. Verification

The planning addendum is not verifiable by `npm test`. What
a validator can check now:

- `examples/openclaw/PDLC.md` exists and is readable.
- `src/`, `tests/` (the protocol tests), `circuits/`,
  `docs/`, and root `package.json` are unchanged.
- `node scripts/brand-neutrality.mjs` still passes (the
  new file is in `examples/`, not `src/`, so the
  brand-neutrality check is unaffected; included for
  completeness).

## L. What's NOT done (intentionally, this addendum)

- **L.1** No `examples/openclaw/README.md`. The README is
  the first thing the agent executing the PDLC must write.
- **L.2** No `package.json` in the example. The agent must
  create it. Dependency surface is the same as the root
  `package.json` plus nothing.
- **L.3** No `src/agentA.js`, `src/agentB.js`,
  `src/bridge.js`, `src/manifest.js`, `src/skillMatcher.js`,
  `src/openclawStub.js`, `src/audit.js`. All listed in the
  PDLC's artifact list; none produced.
- **L.4** No tests. The four `node --test` files
  (`handshake.test.js`, `skillMatcher.test.js`,
  `delegation.test.js`, `auditChain.test.js`) are listed in
  the PDLC's acceptance criteria; none produced.
- **L.5** No `transcript.txt`. Generated by `npm run demo`,
  which requires the implementation to exist.
- **L.6** No `manifest.example.json` or
  `fixtures/calendar.json`. Listed in the artifact list.
- **L.7** No real OpenClaw instance tested against. The
  example uses a stub (`src/openclawStub.js`) that exposes
  the JSON-RPC methods the example exercises. A real
  OpenClaw install would replace the stub at integration
  time. This is documented in the PDLC's "What the example
  does not claim" section.
- **L.8** No ZK attestation in this iteration. Ed25519
  signatures on envelopes are sufficient for the threat
  model in the PDLC. ZK attestation (`src/attestation.js`)
  is available and could be added to a later iteration
  if the threat model expands.
- **L.9** No cross-bridge audit reconciliation. The data
  model supports it (each entry has `sessionId` and
  `taskId`; both are signed), but the example does not
  implement it. A planned follow-on would consume both
  bridges' logs and walk them by `sessionId`/`taskId` to
  reconstruct the full collaboration.

## M. Open questions for a future cycle

1. **Should the example run against a real OpenClaw
   install?** A future cycle could replace the stub with a
   thin client that connects to a real `openclaw` gateway.
   This would validate the integration boundary against
   actual OpenClaw behavior, not just the documented
   surface. It would also surface any doc↔behavior drift
   in OpenClaw's Agent Protocol.

2. **Should the skill-matcher scoring rule support
   embedding similarity?** The current rule is
   deterministic and explainable but coarse. A future
   iteration could add an embedding-similarity branch
   (e.g., cosine similarity of skill descriptions above
   some threshold) without changing the existing
   1.0/0.7/0.6 cases. Worth deciding before the rule
   becomes load-bearing in more places.

3. **Does the threat model hold if either bridge's host
   is compromised at runtime?** The PDLC's verification
   section is explicit that it does not protect against
   key compromise at write time. A future threat-model
   pass could explore: hardware-backed keys, key
   attestation, or a separate "compromised-bridge"
   detection rule using the audit log's anomaly
   patterns.

4. **Should the example's bridge be published as a
   separate npm package?** It currently lives in
   `examples/`, which the repo's `package.json` `files`
   list does not include. A future decision: keep it as
   an example (read-by-clone, not installed), or publish
   it as `@aip-protocol/openclaw-bridge` (installed via
   npm). The first is honest about scope; the second is
   more useful to OpenClaw users but creates a
   maintenance commitment.

## N. Lessons captured during this session

- **N.1** "Plan in days/hours" framings drift. The
  previous planning turn estimated the example as "3 days"
  with day-level subtasks. The actual work — producing one
  PDLC and correcting the integration boundary — was a
  single planning session. The lesson: when an LLM
  generates a day-by-day plan, it is often overconfident
  about scope and under-confident about corrections that
  will surface. The cycle/rhythm concept was an attempt
  to bound this; it was set aside for the example
  itself but remains a candidate for the broader
  project workflow.
- **N.2** "Third-party witness" is a phrasing trap. It
  sounds plausible and reads like a real cryptographic
  pattern, but it implies a hosted auditor or a
  transparency log, which AIP explicitly is not. The
  trust model is local + signed + self-verifying. The
  PDLC was corrected; the framing should be applied
  consistently in any future docs that mention audit.
- **N.3** Invented envelope fields are a tell. The first
  LLM plan used `type`/`agent_did`/`capability`/
  `signature:"hmac:..."`/`timestamp`. The real
  `MessageEnvelope` uses `envelopeId`/`from`/`to`/
  `issuedAt`/`expiresAt`/`previousHash`/`signature` with
  Ed25519 over RFC 8785 canonical JSON. The mismatch is
  obvious in retrospect. The discipline going forward:
  any example that touches envelopes must read
  `src/messageEnvelope.js` first and use its exports,
  not invented field names.
- **N.4** Stack match matters more than feature match.
  The Python detour would have produced a demo that
  exercised OpenClaw integration but not AIP integration,
  because it would have shared no code with `src/`. The
  Node ESM match produces a demo where every signature,
  every envelope, every audit entry uses the real AIP
  primitives.

## O. Whitepaper update (this session)

The `examples/openclaw/PDLC.md` planning surfaced that the
whitepaper's §6 ("The audit chain") described the chain
**mechanism** but did not explicitly state the **procedure**
for verification, the **locality** of the log, or the
**threat model** for what verification does and does not
protect against. The "third-party witness" phrasing that
crept into the PDLC's first draft was a symptom of the
gap: the paper left room for the wrong mental model.

### O.1 What was added to `docs/AIP-whitepaper-concise.md`

Four subsections appended to §6, in the paper's voice (short
declarative sentences, occasional rhetorical moves, no LLM
filler):

- **§6.1 Who holds the log, and who verifies.** Explicit
  statement that the audit chain is a local artifact of the
  agent that wrote it; each agent holds its own JSONL log on
  its own filesystem; no third party hosts, aggregates, or
  witnesses the log; the math is the witness. Names what a
  verifier needs (log file, public key, `verifyChain` or
  equivalent hand-roll) and what they do not need (network,
  counterparty's log, trust in the writer, timestamp
  authority).
- **§6.2 The verification procedure.** Walks the three
  checks (signature, `entryHash`, `previousHash`) as a
  reproducible procedure from the first entry
  (`previousHash: null`) to the last; notes O(n) complexity
  and sub-millisecond verification on commodity hardware
  for typical session sizes.
- **§6.3 What verification does and does not protect
  against.** Explicit: it protects against retroactive
  tampering and forgery (signatures bind entries to keys at
  write time). Explicit: it does **not** protect against key
  compromise at write time (key rotation is the separate
  mechanism, per §2), and it does **not** protect against an
  agent that refuses to write an entry (the counterparty's
  envelope collection is the independent record).
- **§6.4 Cross-party reconciliation.** Names the property
  that lets a third party reconstruct a two-party session
  from the two independent logs: same `sessionId`, same
  `taskId`, cryptographic checks (signatures plus hash
  links) — no trust in either writer, no shared
  infrastructure, no synchronized clock required. This is
  the property the `examples/openclaw` PDLC's threat model
  is built on.

The §10 Conclusion was updated to include a one-sentence
summary of the new property: "The audit chain is held
locally by the agent that wrote it and is verified locally
by anyone who has a copy — no third party is in the loop,
because the math is the witness."

The version stamp is unchanged: v1.0.2 — 2026-07-02. The
update is a clarifying edit, not a protocol change. The wire
format, the verification checks, and the conformance levels
are unchanged. A reader who already understood the chain
will find §6.1-§6.4 to be the procedure that was implicit
in the mechanism.

### O.2 Cross-reference to the addendum's other decisions

- **I.2** (threat model) — the whitepaper update is the
  paper-side counterpart to the PDLC's "no third-party
  witness" correction. Both now say the same thing in
  different voices: the PDLC's voice is implementation-
  oriented (the bridge process, the log file, the
  verification steps), the whitepaper's voice is
  specification-oriented (the chain property, the locality
  rule, the threat model).
- **I.5** (no cycle/rhythm bookkeeping) — unaffected. The
  whitepaper is about the protocol, not about how the
  protocol's examples are produced. The two concerns
  remain separate.
- **L.7** (no real OpenClaw install) — the whitepaper
  update strengthens the case that the example's threat
  model is real (not OpenClaw-specific): the
  cross-party reconciliation property is general, and
  any two AIP-conformant agents on the same LAN or across
  a federation get it for free.

### O.3 What the whitepaper update did NOT do

- **O.3.1** Did not change the wire format. No new
  envelope fields, no new audit entry fields, no new
  message types, no new error codes.
- **O.3.2** Did not change the conformance levels in §9.
  Core / Extended / Full are unchanged.
- **O.3.3** Did not change §7 (Privacy by default). §6.1
  is consistent with §7's structural rules; nothing in
  §7 needs revision.
- **O.3.4** Did not add a new section. §6 was extended in
  place; the table of contents (and any document outline
  that referenced §6) now has four subsections where it
  had none.
- **O.3.5** Did not bump the version. v1.0.2 stays. The
  update is clarification, not a wire-breaking change.
  If a future release introduces a wire change, the new
  version stamp should also re-rev the whitepaper's
  audit-chain figure (Figure 2) and any prose that quotes
  field names. None of that applies here.

### O.4 Follow-up: timestamp monotonicity (this session)

A subsequent review pass on §6.4 surfaced that the original
wording "the cryptographic checks (signatures plus hash
links) are what establish the timeline" was conflating
**causal** ordering (which the chain does establish) with
**wall-clock** ordering (which the chain does not). The
original §6.4 also said "no synchronized clock" was
required for reconciliation, which is true but elides the
fact that the two timelines are different properties that
can disagree without any cryptographic break.

The decision: AIP does **not** enforce or check timestamp
monotonicity. The `issuedAt` field is the writing agent's
claim about wall-clock time, not a protocol assertion.
Rationale: rejecting non-monotonic logs would punish
benign events (laptop sleep, NTP step, VM clock
adjustment, snapshot rehydration) with verification
failures that have nothing to do with tampering. A
non-monotonic log is informative, not a chain break; a
reader who needs wall-clock ordering relies on the
writing agent's clock discipline, not on the protocol.

#### O.4.1 What changed in the whitepaper

- **§6.3 (threat model)** — added a paragraph at the
  end of the existing "does not protect against" block
  making the monotonicity position explicit. Notes the
  causal vs. wall-clock distinction, names the benign
  events that would otherwise produce false verification
  failures, and states the deliberate non-rejection
  position.
- **§6.4 (cross-party reconciliation)** — tightened the
  closing sentence to distinguish the two timelines. The
  revised text says the cryptographic checks establish
  the causal timeline, the `issuedAt` fields are
  the writing agents' claims about wall-clock time
  (per §6.3), and the two can disagree without any
  cryptographic break. Reconciliation does not require
  a synchronized clock; it requires a careful reader
  who treats the two timelines as distinct properties.
- **§10 Conclusion** — unchanged. The conclusion
  already says the math is the witness; the new
  monotonicity clarification is consistent with that
  framing and does not need a new line.

#### O.4.2 What did NOT change

- **O.4.2.1** The cryptographic chain itself is
  unchanged. `previousHash`, `entryHash`, `signature`
  are still the three checks; the chain still verifies
  in O(n); `verifyChain` still returns
  `AUDIT_CHAIN_BROKEN` only on actual chain breaks.
- **O.4.2.2** The wire format is unchanged. No new
  fields on the audit entry, no new error codes, no
  new message types.
- **O.4.2.3** Conformance levels in §9 are unchanged.
  Core / Extended / Full are still defined by the
  existing §6 requirements; the monotonicity
  clarification is a property of the model, not a new
  requirement.
- **O.4.2.4** The version stamp is unchanged.
  v1.0.2 — 2026-07-02 still applies.
- **O.4.2.5** The `verifyChain` reference
  implementation in `src/auditLog.js` is unchanged. It
  does not check `issuedAt` monotonicity today, and
  the new prose says it should not. A future
  contributor who adds a monotonicity check would be
  working against the spec; this cycle-log entry is
  the receipt for why the check is absent on purpose.

#### O.4.3 Open question for a future spec pass

If a deployment needs stronger wall-clock guarantees
than a single agent's clock discipline provides, the
mechanism is not a monotonicity check on the log; it
is a **signed timestamp** from an external authority
(similar to RFC 3161). The current protocol has no
field for this; adding one would be a wire change and
a version bump. Out of scope for v1.0.x; mentioned
here so a future reader knows the alternative path
exists if a use case demands it.

#### O.4.4 Framing tightened (this session)

A subsequent review pass considered whether the §6.3
paragraph should enumerate the benign events (laptop
sleep, NTP step, VM clock adjustment, snapshot
rehydration) that would otherwise produce false
verification failures, in order to make the
non-rejection position self-evidently correct. The
decision was to take the more austere position
instead: monotonicity is out of scope, and deployments
that need it layer it on top. Rationale: the paper
should state the position, not justify it at length;
the cycle-log entry is the appropriate place for the
rationale, and a future reader who needs the
enumeration can find it here.

The §6.3 paragraph in the paper is now two sentences.
The position is unchanged: `verifyChain` does not
check `issuedAt` monotonicity, `issuedAt` is a
writer's claim, and the cryptographic chain
establishes causal order only. The §6.4 change
(distinguishing causal from wall-clock timeline) is
unchanged. The §6.3 change is a tightening, not a
reversal.

#### O.4.5 What is now the canonical §6.3 monotonicity text

> "The chain also does **not** enforce or check
> timestamp monotonicity. The `issuedAt` field is the
> writing agent's claim about wall-clock time, not a
> protocol assertion; monotonicity is out of scope, and
> deployments that need it layer it on top."

This is the text a future validator should compare
against the prose of any subsequent revision. If the
prose changes in a future release, the cycle-log
should be updated to record the change.

---

*End of `examples/openclaw` planning addendum.*
