# AIP — Agent Interoperability Protocol

**Version:** 1.1.0
**Status:** Normative (this document is the spec)
**Last revised:** 2026-07-06

> **v1.1.0 alignment note.** The canonical authority is the AIP
> whitepaper (`docs/AIP-whitepaper.md` and its concise companion).
> The spec, the whitepaper, and the reference implementation
> ship together at v1.1.0. The whitepaper wins wherever the
> three disagree. See [`CHANGELOG.md`](../CHANGELOG.md) for the
> per-section migration list from v1.0.x.

This is the canonical specification of AIP, the inter-agent coordination
protocol used by conformant implementations. Sections marked
**[NORMATIVE]** are required for conformance. Sections marked
**[INFORMATIVE]** are explanatory and non-binding. Implementation notes are
labeled **[IMPL]**.

For the canonical protocol description, see the AIP whitepaper
(`docs/AIP-whitepaper.md` and `docs/AIP-whitepaper-concise.md`).
For an example production implementation and product-specific context,
see `appendix-ike-implementation.md` (informative).
For protocol history and superseded drafts, see `appendix-history.md`
(informative).

---

## Table of Contents

1. Introduction
2. Protocol positioning
3. Conventions and terminology
4. Message envelope
5. Identity and attestation
6. Handshake and session lifecycle
7. Task envelopes
8. Result envelopes
9. Error envelopes
10. Audit log
11. Routing (normative — promoted from §15.2)
12. Trust levels and capability vectors
13. Workflow and OPAL
14. Key management
15. Conformance and interoperability
16. Error code registry (50+ codes)
17. Change log

---

## 1. Introduction

### 1.1 Purpose

AIP defines a wire-level protocol for autonomous agents to discover one
another, negotiate capability, exchange tasks and results, and produce
auditable proof of every action. AIP is intentionally agnostic about the
work being done — its scope is coordination and accountability, not
domain semantics.

### 1.2 Scope

In scope:

- Agent identity and capability advertisement
- Session establishment, resumption, and teardown
- Task and result envelope structure
- Error reporting with stable codes
- Audit log format and hash-chaining
- Per-topic routing decisions based on data sensitivity
- Key rotation and revocation
- Delegation chains

Out of scope:

- Application-layer semantics ("what counts as a good research result")
- Specific model/provider selection (referenced, not mandated)
- Storage formats for domain payloads
- Billing or settlement

### 1.3 Conformance

An implementation is AIP-conformant if it:

1. Produces and verifies MessageEnvelopes per §4.
2. Resolves and presents an AgentDID per §5.
3. Completes the handshake in §6 before exchanging task envelopes.
4. Emits audit entries per §10 for every state-changing action.
5. Honors the routing precedence in §11 (personal → local-only).
6. Returns errors from the registry in §16 with stable codes.

### 1.4 Audience

This spec is written for implementors building agents, gateways, or
coordination layers that interoperate with other AIP-compliant systems.
It assumes familiarity with public-key cryptography, JSON, and
hash-chained logs.

[Above §1.4 was previously Ike-branded; rewritten 2026-06-30 as part of
the v1.0.1 brand-neutral pass; updated 2026-07-02 for v1.0.2 to add
FIPA-ACL and ACP rows to the section 1.4 comparison table.]

---

## 2. Protocol positioning

### 2.1 What AIP is not

AIP is not an LLM protocol, a model API, a tool-use format, or a
function-calling convention. It does not specify how agents reason —
only how they communicate.

### 2.2 Adjacent protocols

AIP composes with (does not replace):

- HTTP / HTTPS / WebSocket — transports
- JOSE / COSE — envelope cryptography
- W3C DID — identity (AIP uses DID syntax)
- OpenAPI / gRPC — payload schemas (AIP leaves these to the application)

### 2.3 Adoption model

AIP is designed for incremental adoption. A single-agent system
benefits from the audit chain and capability vector without needing to
handshake with peers. Multi-agent deployments add the handshake and
envelope routing.

### 2.4 Ecosystem positioning

AIP targets coordination between heterogeneous autonomous agents —
whether local-first, cloud-hybrid, or federated. It does not assume a
single vendor, runtime, or trust root. Implementations MAY be open
source, commercial, or proprietary.

[Above §2.4 was previously Ike-branded; rewritten 2026-06-30.]

---

## 3. Conventions and terminology

### 3.1 Normative keywords

The keywords **MUST**, **MUST NOT**, **REQUIRED**, **SHOULD**, **SHOULD
NOT**, **MAY**, and **OPTIONAL** are interpreted as in RFC 2119.

### 3.2 Terms

- **Agent** — an autonomous software entity implementing AIP.
- **Principal** — the human or organization an agent acts on behalf of.
- **Session** — a bounded period of cooperation between two or more agents.
- **Capability vector** — the ordered set of capability identifiers an
  agent claims to satisfy (§12).
- **Routing decision** — a determination of (provider, model, storage)
  for a given dispatch (§11).

### 3.3 Encoding

All payloads are UTF-8 JSON. Hashing uses SHA-256 over the canonicalized
JSON form (RFC 8785, JCS-style). Signatures use Ed25519 by default.

---

## 4. Message envelope

### 4.1 Structure

```
MessageEnvelope = {
  envelopeId:        string,  // UUIDv7
  aipVersion:        string,  // "1.1.0"
  messageType:       enum,    // see §4.2
  from:              AgentDID,
  to:                AgentDID | AgentDID[],
  sessionId:         string,
  issuedAt:          ISO-8601 UTC timestamp,
  expiresAt:         ISO-8601 UTC timestamp,
  body:              object,  // type-specific
  signature:         base64url,  // Ed25519 over canonicalize(envelope - signature)
  previousHash:      hex,    // chain link for sessions
}
```

### 4.2 Message types

| Type            | Direction        | Body schema       |
|-----------------|------------------|-------------------|
| `HANDSHAKE_OFFER` | initiator → peer  | §6.2 |
| `HANDSHAKE_REPLY` | peer → initiator  | §6.3 |
| `TASK`           | requester → responder | §7 |
| `RESULT`         | responder → requester | §8 |
| `ERROR`          | any → any          | §9 |
| `AUDIT`          | any → log sink     | §10 |
| `ROUTING_DECISION` | router → log sink | §11.4 |
| `KEY_ROTATION`   | agent → peers     | §14 |
| `REVOCATION`     | agent → peers     | §5.5 |
| `ACK`            | recipient → sender | §6.7 |

### 4.3 Signing [NORMATIVE]

The `signature` field MUST be computed over the canonicalized envelope
minus the signature field itself, using the agent's current signing key.
Receivers MUST verify the signature before processing the body.

### 4.4 Freshness [NORMATIVE]

Receivers MUST reject envelopes whose `issuedAt` is more than
`REJECT_PAST_MS` (default 5 minutes) in the past or `REJECT_FUTURE_MS`
(default 1 minute) in the future.

---

## 5. Identity and attestation

### 5.1 AgentDID

Every agent is identified by a W3C-style DID:

```
did:aip:<agent-type-code>:<base32(random-128bit)>
```

The `<agent-type-code>` is one of the registered codes in `AGENT_CAPABILITIES`
(see §12).

### 5.2 DID document

A DID document contains:

```
{
  "id": "did:aip:...",
  "verificationMethod": [{
    "id": "did:aip:...#key-1",
    "type": "Ed25519VerificationKey2020",
    "publicKeyMultibase": "..."
  }],
  "capabilityVector": ["research.deep", "build.code", ...],
  "created": "ISO-8601",
  "updated": "ISO-8601"
}
```

### 5.3 Zero-knowledge attestation (use-once principal attestation) [NORMATIVE]

This section was underspecified in v1.0.0 ("Pedersen commitment over
BN254" without naming a proving system). v1.1.0 pins the following
profile.

**5.3.1 Proving system.** AIP-compliant use-once principal attestations
MUST use **Halo2** with the IPA-style polynomial commitment scheme, over
the BN254 scalar field. The proving system is identified by the string
`halo2-bn254-ipav1`.

**5.3.2 Circuit family.** The attestation circuit MUST conform to the
`aip-attest-v1` family. Concretely:

- Public inputs:
  - `commitment_root` — Pedersen commitment to (principal_id_hash, nonce, expiry_epoch)
  - `issuer_did` — the issuer's AgentDID
  - `epoch` — the attestation epoch number
- Private inputs:
  - `principal_id_hash` — SHA-256 of the principal's identifier
  - `nonce` — 256-bit random nonce
  - `path` — Merkle path proving `principal_id_hash` is in the issuer's
    registered-principals tree
- Public outputs:
  - `nullifier` — deterministic per (principal_id_hash, epoch) but
    unlinkable across epochs

Circuits outside `aip-attest-v1` MUST NOT be accepted as AIP-conformant
attestations.

**5.3.3 Trusted setup.** All circuits in the `aip-attest-v1` family
participate in the **AIP Powers of Tau ceremony** identified by the
ceremony string `aip-pots-v1`. The ceremony is a single
phase-2-per-application setup:

- Phase 1 (Powers of Tau) — community contribution, ceremony transcript
  published at the AIP canonical URL.
- Phase 2 (per-application) — contributes are added for each
  `aip-attest-v1` circuit, transcript per-circuit.

A prover MUST reference the ceremony by its identifier string in the
attestation metadata. A verifier MUST reject any attestation whose
ceremony ID is not in the registered list.

**5.3.4 Verifier interface contract.** Verifiers expose the following
deterministic function:

```
verify_principal_attestation(
    proof: bytes,
    public_inputs: {commitment_root, issuer_did, epoch},
    nullifier: bytes
) -> {valid: bool, error_code?: AIP_ERROR_CODE}
```

`valid=true` iff:

1. The proof verifies under `halo2-bn254-ipav1`.
2. The ceremony ID in the attestation metadata matches a registered
   AIP ceremony.
3. `nullifier` has not been seen by this verifier for this `epoch`
   (use-once property).
4. `epoch` is within the freshness window (`REJECT_PAST_MS`,
   `REJECT_FUTURE_MS` from §4.4).

Implementations MUST return one of the structured error codes in §16
on failure.

**5.3.5 Single-use enforcement.** The use-once property is enforced by
the verifier recording the `nullifier`. Verifiers MUST persist nullifier
state across restarts. Nullifier retention period MUST be ≥ the
attestation epoch duration.

**5.3.6 Fallback for non-ZKP environments.** Implementations on
constrained transports MAY defer to a `LIGHTWEIGHT_HANDSHAKE` mode
(§6.5) that uses signed attestations instead of ZK proofs. This is an
interop fallback, not a privacy-equivalent alternative.

**5.3.7 Permitted proving system variants [NORMATIVE — v1.1.0 ADD].**
The normative proving system is Halo2 / BN254 / IPA
(`halo2-bn254-ipav1`). The following variants are permitted for
implementations where Halo2 tooling is not yet mature:

- `groth16-bn254-v1` — Groth16 over the BN254 scalar field
  (snarkjs-compatible). Used by the ike OS prototype pending
  production-grade Halo2 tooling. Audit trail and ceremony binding
  requirements (§5.3.4) are identical.

Permitted variants MUST be registered in a `PROVING_SYSTEMS`
registry analogous to the ceremonies registry. Implementations MUST
check the proving system on verify (§5.3.4 condition 1) and reject
attestations from unregistered systems. The wire envelope, public
inputs, and nullifier format are unchanged — only the proof object
and verification key shape differ.

### 5.4 Capability vector

The DID document carries an ordered array of capability identifiers.
This is the agent's *self-claim*. Trust in the claim comes from the
issuer's reputation, the handshake (§6), or a separate ZKP
attestation.

### 5.5 Revocation

Agents publish `REVOCATION` envelopes to mark a previous key as
compromised. Receivers MUST mark the prior key invalid for any new
session and SHOULD re-handshake.

---

## 6. Handshake and session lifecycle

### 6.1 States

```
INIT → OFFER_SENT → REPLY_SENT → ESTABLISHED → CLOSED
            ↘ OFFER_REJECTED
```

### 6.2 HANDSHAKE_OFFER [NORMATIVE]

The initiator sends:

```
{
  "initiatorDid":   "did:aip:...",
  "responderDid":   "did:aip:...",
  "purpose":        string,           // human-readable session intent
  "requestedCaps":  [string, ...],    // capabilities initiator needs from peer
  "offeredCaps":    [string, ...],    // capabilities initiator provides
  "principalAttestation": bytes,      // Halo2 proof per §5.3 (optional)
  "expiresAt":      ISO-8601,         // offer expiration (≤ 5 min)
}
```

### 6.3 HANDSHAKE_REPLY [NORMATIVE]

The responder sends either an `accept` or `reject` reply.

```
{
  "responderDid":   "did:aip:...",
  "decision":       "accept" | "reject",
  "rejectionReason"?: AIP_ERROR_CODE,
  "matchedCaps":    [string, ...],    // intersection of requested ∩ offered
  "sessionTtl":     seconds,          // proposed session lifetime
  "responderNonce":  bytes,           // for session key derivation
}
```

### 6.4 Session establishment

On accept:

1. Both sides derive a shared session key from (initiator nonce, responder
   nonce, initiator public, responder public).
2. Session ID = SHA-256(initiator DID || responder DID || both nonces).
3. The first envelope in the session carries `previousHash = null`
   (genesis); subsequent envelopes chain per §10.

### 6.5 Lightweight handshake (interop fallback)

For constrained transports or non-ZKP peers, an implementer MAY use the
`LIGHTWEIGHT_HANDSHAKE` mode that replaces the ZKP attestation with a
signed JWT-style claim. This MUST be explicitly flagged in the
HANDSHAKE_OFFER (`lightweight: true`). The privacy guarantee is reduced;
implementations SHOULD prefer the ZKP mode when both peers support it.

### 6.6 Session TTL

Sessions expire after `sessionTtl` seconds (default 24 hours). Agents
MUST re-handshake to extend.

### 6.7 Ack timing [NORMATIVE — v1.1.0 ADDITION]

When a peer receives a TASK, RESULT, or ERROR envelope, the recipient
**MUST** send a `RESPOND_TO_ACKNOWLEDGE` envelope within
`T_ms` milliseconds (default `T_ms = 1500`). The acknowledge:

- Is a separate envelope with `messageType: ACK`.
- References the original envelope by `envelopeId`.
- Contains `ackStatus: "received" | "rejected"`.
- On reject, contains `rejectionReason: AIP_ERROR_CODE`.

If the sender does not receive an ACK within `T_ms`, the sender MUST
retry with **exponential backoff** per the following schedule:

| Attempt | Delay before retry |
|---------|--------------------|
| 1       | `T_ms` (1500 ms)   |
| 2       | 2 × `T_ms` (3000 ms) |
| 3       | 4 × `T_ms` (6000 ms) |
| 4       | 8 × `T_ms` (12 s)  |
| 5       | 16 × `T_ms` (24 s) |

After 5 failed retries, the sender MUST emit `AIP_ERR_047
TRANSPORT_TIMEOUT` (or, if no session has been established yet,
`AIP_ERR_007 HANDSHAKE_TIMEOUT`) and terminate the session.

This timing is testable: a conformance harness MUST verify that a
compliant implementation ACKs within `T_ms` under nominal conditions,
and applies the backoff schedule under packet loss.

### 6.8 Session resumption

Sessions MAY be resumed across disconnects via a `RESUMPTION_TOKEN`
issued at session start. The token is bound to the session ID and the
agent's current key. On resume, both sides verify the token before
continuing. **AIP_ERR_024** covers invalid or expired resumption
tokens.

---

## 7. Task envelopes

### 7.1 Structure

```
buildTaskEnvelopeBody({
  taskId:           string,   // UUIDv7
  taskType:         enum,     // see §7.2
  capabilityNeeded: string,   // single cap from §12
  payload:          object,   // type-specific
  deadlineMs:       number?,
  idempotencyKey:   string?,  // optional
  delegationChain:  [DID, ...]?, // see §7.4
}) -> { ... }
```

### 7.2 Task types

`RESEARCH`, `BUILD`, `REVIEW`, `DEPLOY`, `EVALUATE` — type
registry is open; agents MUST reject unknown types with
`AIP_ERR_015 UNKNOWN_TASK_TYPE`.

### 7.3 Idempotency

If `idempotencyKey` is present, the responder MUST deduplicate retries
and return the same result for the same key.

### 7.4 Delegation chains

A task MAY be delegated through a chain of agents. Each link appends
its DID to `delegationChain`. The chain depth MUST NOT exceed
`MAX_DELEGATION_DEPTH_DEFAULT` (default 5). Exceeding this returns
**AIP_ERR_025 DELEGATION_CHAIN_DEPTH_EXCEEDED**.

---

## 8. Result envelopes

### 8.1 Structure

```
buildResultEnvelopeBody({
  taskId:    string,
  status:    "success" | "partial" | "failed",
  payload:   object,        // type-specific
  tokensUsed: number?,      // optional accounting
  confidence: 0.0..1.0?,    // optional self-assessed confidence
}) -> { ... }
```

### 8.2 Partial results

`partial` indicates the agent finished early (timeout, budget). The
payload SHOULD include enough state for the requester to resume.

---

## 9. Error envelopes

### 9.1 Structure

```
buildErrorBody({
  errorCode:    AIP_ERROR_CODE,   // see §16
  taskId?:      string,
  detail?:      string,           // human-readable
  retriable:    boolean,
  retryAfterMs?: number,
}) -> { ... }
```

### 9.2 Retriability

If `retriable: true`, the requester MAY retry with the original
`idempotencyKey`. Otherwise the failure is terminal.

---

## 10. Audit log

### 10.1 Structure

Each entry:

```
{
  entryId:      string,            // UUIDv7
  sessionId:    string,
  taskId:       string?,
  eventType:    AUDIT_EVENT_TYPES, // TASK_STARTED | PROGRESS | TASK_COMPLETE | ...
  actorAgentType: string,
  summary:      string,            // ≤ 200 chars
  payload:      object,
  aipVersion:   string,
  issuedAt:     ISO-8601,
  previousHash: hex | null,
  entryHash:    hex,               // SHA-256(canonicalize(entry - entryHash))
  signature:    base64url,
}
```

### 10.2 Hash chaining [NORMATIVE]

Every entry's `previousHash` MUST equal the previous entry's
`entryHash` for the same `sessionId`. The first entry of a session
MUST have `previousHash: null`.

### 10.3 Retention

Audit entries MUST be retained for at least `AUDIT_RETENTION_DAYS`
(default 365). Removal before the retention period is a conformance
violation (**AIP_ERR_027 AUDIT_LOG_RETENTION_VIOLATED**).

### 10.4 Verification

A verifier replays the chain and confirms:

1. Each entry's `previousHash` matches the prior entry.
2. Each entry's `entryHash` matches SHA-256 of its canonicalized body.
3. The entry's signature verifies against the actor's public key.

A failed verification emits **AIP_ERR_009 AUDIT_CHAIN_BROKEN**.

### 10.5 Event types

`TASK_STARTED`, `PROGRESS`, `TASK_COMPLETE`, `TASK_FAILED`,
`HANDLED`, `ROUTING_DECISION`, `KEY_ROTATION`, `REVOCATION`,
`CONSENT_SCOPE_CHANGE`.

---

## 11. Routing — NORMATIVE [NORMATIVE]

This section was marked "planned for AIP 1.2" in v1.0.0. It was
promoted to v1.0.2 normative and is the strongest differentiation
AIP offers against compliance frameworks (EU AI Act, state-level
US privacy laws, enterprise review). At v1.1.0 it is the
canonical routing rule.

### 11.1 Data classes

AIP recognizes three data classes:

- `personal` — identifies or re-identifies a specific natural person
- `mixed`   — contains some personal signals alongside non-personal context
- `public`  — no personal signals

Classification MAY come from the application, a classifier component,
or an explicit assertion from the dispatcher.

### 11.2 Routing precedence [NORMATIVE]

For every dispatch, the router MUST apply the following precedence in
order. The first rule that matches wins.

1. **`dataClass === 'personal'` → FORCE local.** No override, no global
   mode, no budget, no provider outage may lift a personal dispatch to
   cloud. This is structural, not a toggle.
2. **Per-topic override** (if set AND not personal) → applies.
   - `override.mode = 'local'` → route local.
   - `override.mode = 'hybrid'` → route per rule 4 (cloud if available,
     fallback to local) — this lets a specific topic escape global=local.
3. **Global mode === 'local'`** (and no hybrid override) → local everywhere.
4. **Global mode === 'hybrid'` AND `dataClass ∈ {public, mixed}`** →
   cloud if enabled AND budget allows.
5. **Cloud unreachable / budget exceeded** → fallback to local. The
   fallback MUST be logged as a `ROUTING_DECISION` audit entry with
   `fallback: true`.

Note: rule 2 (override) wins over rule 3 (global mode). A hybrid override
on a single topic can force cloud routing even when the global mode is
local. The reverse — a local override forcing local when global is hybrid
— also follows rule 2.

### 11.3 Per-topic override

A topic ID (stable, lowercase, ≤ 120 chars) MAY carry an override of
`local` or `hybrid`. Overrides:

- Apply only when rule 1 did not match (i.e. not personal).
- Are recorded as a `ROUTING_DECISION` audit entry on set/clear.
- Are stored with a `setAt` and an optional `note` for audit.

### 11.4 ROUTING_DECISION audit entry [NORMATIVE]

Every dispatch MUST emit a `ROUTING_DECISION` audit entry containing:

```
{
  sessionId:    string,
  agentId:      string,
  topic:        string,
  dataClass:    "personal" | "mixed" | "public",
  globalMode:   "local" | "hybrid",
  config:       { provider, model, endpoint, storage, contextLimit },
  reason:       string,          // e.g. "FORCED_LOCAL: ..."
  override?:    "local" | "hybrid" | null,
  fallback?:    boolean,
  topicId:      string,
}
```

This is the audit anchor for the privacy boundary. A privacy
guarantee that is not visible in the audit log is not a guarantee.

### 11.5 Storage binding

Each routing decision also pins a `storage` value:

- `local-disk`        — payloads remain on the same host as the agent.
- `cloud-encrypted`   — payloads sent to cloud provider under
  client-side encryption.
- `cloud-plaintext`   — payloads sent to cloud provider in clear.

The `storage` value MUST be recorded in the `ROUTING_DECISION` entry.

---

## 12. Trust levels and capability vectors

### 12.1 Capability identifiers

Capabilities are dot-namespaced strings:

```
<domain>.<verb>[.<modifier>]
```

Example: `research.deep`, `build.code`, `review.audit`,
`deploy.package`.

The full set of registered capabilities is enumerated in the AIP
capability registry (`AGENT_CAPABILITIES`).

### 12.2 Trust levels

| Level | Meaning |
|-------|---------|
| 0     | Self-declared, no attestation |
| 1     | Signed handshake, no ZKP |
| 2     | ZKP principal attestation per §5.3 |
| 3     | ZKP + multi-issuer (cross-corroborated) |

### 12.3 Capability match

A handshake offer succeeds on capability intersection iff the responder's
self-declared capabilities include at least one entry from the
initiator's `requestedCaps`. The intersection becomes the session's
effective capability surface.

If the intersection is empty, the responder returns
**AIP_ERR_021 CAPABILITY_VECTOR_MISMATCH**.

---

## 13. Workflow and OPAL

### 13.1 OPAL phases

OPAL (Open Protocol for Agent Loops) defines the canonical execution
phases:

`ORIENT → PLAN → ACT → LEARN`

Agents MAY add domain-specific phases. The canonical four MUST be
preserved for interop.

### 13.2 Workflow DAG

`createWorkflow({nodes, edges})` returns a workflow object with
`validateDAG()` for cycle detection.

### 13.3 State machine

`WorkflowStateMachine` provides transitions:

```
PENDING → RUNNING → COMPLETE | FAILED | CANCELLED
```

---

## 14. Key management

### 14.1 Key types

AIP uses Ed25519 by default. Implementations MAY also support ECDSA
P-256 or ECDSA secp256k1, identified in the verification method.

### 14.2 Rotation [NORMATIVE]

Keys MUST be rotated at least every `KEY_ROTATION_GRACE_SECONDS`
(default 30 days). During the grace period, both old and new keys are
valid for receiving envelopes; only the new key is valid for signing.

### 14.3 Grace expiry

After the grace period elapses, the old key MUST be considered invalid.
Attempting to use an expired key returns **AIP_ERR_026
KEY_ROTATION_GRACE_EXPIRED**.

### 14.4 Revocation

A compromised key MUST be revoked immediately via the `REVOCATION`
envelope (§5.5). Receivers MUST treat revoked keys as invalid
regardless of the grace period.

---

## 15. Conformance and interoperability

### 15.1 Levels

| Level | Requirements |
|-------|--------------|
| Core  | §4, §5, §6, §9, §10, §11, §16 |
| Extended | Core + §7, §8, §12 |
| Full    | Extended + §13, §14 |

### 15.2 Interop testing

A conformance suite ships at the canonical AIP URL. Implementors
submit a binary that the harness exercises against a reference
implementation. The suite tests envelope signing, handshake state
machine, audit chain verification, ack timing, and routing precedence.

---

## 16. Error code registry

The registry is the canonical source for stable, machine-readable
error codes. Implementations MUST use the codes as strings (e.g.
`AIP_ERR_021`).

### 16.1 Handshake and identity

| Code | Name | Retriable |
|------|------|-----------|
| 001  | HANDSHAKE_OFFER_EXPIRED                | true |
| 002  | HANDSHAKE_OFFER_REJECTED               | false |
| 003  | HANDSHAKE_REPLY_INVALID                | false |
| 004  | AGENT_DID_NOT_FOUND                    | false |
| 005  | AGENT_DID_REVOKED                      | false |
| 006  | AGENT_DID_DOCUMENT_INVALID             | false |
| 007  | HANDSHAKE_TIMEOUT                      | true |
| 008  | SIGNATURE_VERIFICATION_FAILED          | false |

### 16.2 Audit

| Code | Name | Retriable |
|------|------|-----------|
| 009  | AUDIT_CHAIN_BROKEN                    | false |
| 010  | AUDIT_ENTRY_HASH_MISMATCH              | false |
| 011  | AUDIT_WRITE_FAILED                    | true |
| 027  | AUDIT_LOG_RETENTION_VIOLATED           | false |

### 16.3 Task and result

| Code | Name | Retriable |
|------|------|-----------|
| 012  | TASK_PAYLOAD_INVALID                   | false |
| 013  | TASK_PAYLOAD_TOO_LARGE                 | false (use out-of-band) |
| 014  | TASK_DEADLINE_EXCEEDED                 | true |
| 015  | UNKNOWN_TASK_TYPE                      | false |
| 016  | TASK_RESULT_MISSING                    | true |
| 017  | IDEMPOTENCY_KEY_CONFLICT               | false |
| 023  | PAYLOAD_TOO_LARGE                      | false (use out-of-band) |

### 16.4 Capabilities and trust

| Code | Name | Retriable |
|------|------|-----------|
| 018  | CAPABILITY_NOT_REGISTERED              | false |
| 019  | CAPABILITY_REVOKED                     | false |
| 020  | CAPABILITY_EXPIRED                     | false |
| 021  | CAPABILITY_VECTOR_MISMATCH             | false |
| 022  | PRINCIPAL_RATE_LIMIT_EXCEEDED          | true |
| 048  | PRINCIPAL_SUSPENDED                    | false |

### 16.5 Sessions and resumption

| Code | Name | Retriable |
|------|------|-----------|
| 024  | SESSION_RESUMPTION_TOKEN_INVALID       | false |
| 025  | DELEGATION_CHAIN_DEPTH_EXCEEDED        | false |
| 040  | SESSION_NOT_FOUND                      | false |
| 041  | SESSION_CLOSED                         | false |
| 042  | SESSION_TTL_EXCEEDED                   | true |

### 16.6 Keys and attestation

| Code | Name | Retriable |
|------|------|-----------|
| 026  | KEY_ROTATION_GRACE_EXPIRED             | false |
| 029  | ATTESTATION_PROOF_INVALID              | false |
| 030  | ATTESTATION_NULLIFIER_REUSED           | false |
| 031  | ATTESTATION_EPOCH_EXPIRED              | false |
| 032  | ATTESTATION_CEREMONY_UNKNOWN           | false |
| 033  | ATTESTATION_PUBLIC_INPUT_MISMATCH      | false |
| 049  | KEY_REVOKED                            | false |
| 050  | KEY_NOT_FOUND                          | false |

### 16.7 Routing and data class

| Code | Name | Retriable |
|------|------|-----------|
| 034  | ROUTING_CLASSIFICATION_FAILED          | true |
| 035  | ROUTING_NO_PROVIDER_AVAILABLE          | true |
| 036  | ROUTING_BUDGET_EXCEEDED                | true |
| 037  | ROUTING_PRIVACY_GATE_VIOLATION         | false |
| 038  | ROUTING_OVERRIDE_REJECTED              | false |

### 16.8 Consent and scope

| Code | Name | Retriable |
|------|------|-----------|
| 028  | CONSENT_SCOPE_REVOKED                  | false |
| 043  | CONSENT_REQUIRED                       | false |
| 044  | CONSENT_GRANT_EXPIRED                  | false |

### 16.9 Storage and transport

| Code | Name | Retriable |
|------|------|-----------|
| 045  | STORAGE_BINDING_VIOLATION              | false |
| 046  | TRANSPORT_DISCONNECTED                 | true |
| 047  | TRANSPORT_TIMEOUT                      | true |

### 16.10 Envelope freshness and versioning

Allocated in v1.1.0 to replace the v1.1.0 reuse of `AIP_ERR_020`
(`CAPABILITY_EXPIRED`) for `aipVersion` mismatch and `AIP_ERR_013`
(`TASK_PAYLOAD_TOO_LARGE`) for `issuedAt` clock-skew. The legacy
codes retain their original semantics and are no longer reused for
envelope-freshness / version-failure conditions. See
`CHANGELOG.md` "v1.1.0 — Day-0 cleanup" for the migration note.

| Code | Name | Retriable |
|------|------|-----------|
| 051  | ENVELOPE_VERSION_NOT_SUPPORTED      | false |
| 052  | ENVELOPE_FRESHNESS_VIOLATION        | false |

### 16.11 Reserved ranges

Codes `053-099` are reserved for vendor-specific extensions. Vendors
MUST register their extension codes with the AIP maintainers to avoid
collision. Vendors MAY use their own error format inside the `detail`
field of an `AIP_ERR_*` envelope, but the top-level `errorCode` MUST
be from the registered registry.

---

## 17. Change log

### 17.1 v1.1.0 (2026-07-06)

This is the public release that aligns the spec, the whitepaper,
and the reference implementation on a single version. The
v1.0.x line remains the immediate ancestor; the changes below
are the delta from v1.0.2 → v1.1.0 plus the v1.0.2 fixes
that v1.1.0 inherits.

**Spec-level corrections.**

- §aipVersion field on the MessageEnvelope (see §4.1): bumped
  from `"1.0.2"` to `"1.1.0"`. Receivers MUST reject any
  envelope whose `aipVersion` is not in the supported set;
  v1.1.0 conformant implementations advertise `"1.1.0"` as the
  current value.
- §13.1 (OPAL phases): the canonical phases are
  `ORIENT → PLAN → ACT → LEARN`. The previous `EXECUTE` label
  was a vestige of the build/dispatch mental model bleeding
  into the phase name. The `OPAL_PHASES` constant is updated
  in lockstep. Domain-specific phase names MAY be added; the
  canonical four MUST be preserved for interop.
- §7.2 (Task types): `EXECUTE` removed from the registered
  task-type list. The work-verb registry is now
  `RESEARCH`, `BUILD`, `REVIEW`, `DEPLOY`, `EVALUATE`.
  `EXECUTE` is the orchestrator's verb, not a task type.
- §11 (Routing): the historical "promoted from §15.2 in
  v1.0.2" note is now framed as a changelog entry; the
  routing precedence is the canonical privacy rule at
  v1.1.0.

**Whitepaper and concise alignment.**

- §1.4 (Relationship to adjacent protocols): the comparison
  table and the carry-over-plus-everything-else paragraph
  are the same shape they took in v1.0.2; v1.1.0 inherits
  them.
- §1.4, §2.4: brand-neutral rewrite of introduction and
  ecosystem positioning, originally applied in v1.0.1 and
  carried into v1.1.0 unchanged.
- §10.1 of the concise whitepaper documents the
  AGPL-3.0-or-later → Apache License 2.0 transition for
  the reference implementation. The transition is a
  v1.1.0 property; see the concise whitepaper for the
  full reasoning.

**Error registry additions (from v1.0.2, unchanged at v1.1.0).**

- §16: registry expanded from 20 to 50+ codes. New codes
  021–038, 040–050 covering capabilities, sessions, keys,
  routing, consent, storage, and transport.
- §16.10: codes 051 (`ENVELOPE_VERSION_NOT_SUPPORTED`) and
  052 (`ENVELOPE_FRESHNESS_VIOLATION`) replace the v1.1.0
  reuse of `AIP_ERR_020` for `aipVersion` mismatch and
  `AIP_ERR_013` for `issuedAt` clock-skew. The legacy codes
  retain their original semantics and are no longer reused
  for envelope-freshness / version-failure conditions.

**Audit event registry additions (from v1.0.2, unchanged at v1.1.0).**

- §10.4: `CONVERSATION_MESSAGE` event type. Emitted by
  `agentBus.send` and `agentBus.receive`. The `payload`
  carries `direction`, `messageId`, `messageType`, peer
  DID, and `correlationId` (when present).
- §6.x of the reference implementation: the multi-agent
  message bus documented as a reference implementation of
  AIP §6 over a generic, in-process bus substrate.
- §7.2: `beginPhase` / `endPhase` hook API on
  `OPALRunner` for callers driving the cycle externally.

### 17.2 v1.0.2 (2026-07-02)

Historical. The fixes that landed in v1.0.2 are subsumed by
v1.1.0; the entries below are preserved for attribution.

- §1.4 (Relationship to adjacent protocols): added FIPA-ACL and ACP
  as separate rows in the comparison table; reframed the
  "A2A, MCP, ACP, OAuth" positioning paragraph to make the
  carry-over-plus-everything-else story explicit; updated the
  "Two clarifications" prose to name all four adjacent protocols
  and to describe a deployment in which ACP performatives are
  carried inside AIP envelopes.
- §aipVersion field on the MessageEnvelope (see §4.1): bumped from
  `"1.0.1"` to `"1.0.2"`.
- §4.2: added `ACK` message type to the registry (was referenced in
  §6.7 but missing from the message-type table).
- §5.3: zero-knowledge attestation profile pinned — Halo2 / BN254
  / `aip-attest-v1` family / `aip-pots-v1` ceremony / verifier
  interface contract.
- §5.3.7: Groth16 permitted-variant note — `groth16-bn254-v1`
  accepted as a permitted variant when Halo2 tooling is not
  mature. Wire envelope and nullifier format unchanged; only
  proof object and verification key shape differ. Registries
  for ceremonies and proving systems added.
- §6.7: ack timing made normative — `T_ms = 1500`, exponential
  backoff schedule, conformance-testable. Corrected the timeout
  error code from `AIP_ERR_024 SESSION_RESUMPTION_TOKEN_INVALID`
  (wrong context) to `AIP_ERR_047 TRANSPORT_TIMEOUT`.
- §11: routing promoted from §15.2 to normative v1.0.2.
  - §11.2: clarified that rule 2 (per-topic override) wins over
    rule 3 (global mode), including a hybrid override forcing
    cloud even when global mode is local.
- §16: error code registry expanded from 20 to 50+ codes.
- §16.6: wired attestation error codes 029–033 into the
  registry.
- v0.3 prototype: code 033 (`ATTESTATION_PUBLIC_INPUT_MISMATCH`)
  is no longer reachable from the canonical verify path because
  the Poseidon preimage binding is now enforced in-circuit.
  Code 033 remains in the registry for interop partners who
  may still implement an external cross-check, but the
  reference impl does not raise it.
- New informative appendix structure (`appendix-ike-implementation.md`,
  `appendix-history.md`).
- §6.x: documented the multi-agent message bus
  (`aip/agentBus.js`) as a reference implementation of AIP §6.
- §7.2: added the `beginPhase` / `endPhase` hook API on
  `OPALRunner`.
- §10.4: added `CONVERSATION_MESSAGE` to the audit event-type
  registry.
- §4.2: `OPAL_PHASES` constants (`ORIENT`, `PLAN`, `ACT`,
  `LEARN`) referenced as a normative ordering in §7.2 are now
  exposed as a typed constant from the OPALRunner primitive.
  (Note: the `EXECUTE` label in earlier drafts of this entry
  is superseded by the v1.1.0 correction to `ACT`.)
- §8.2: documented the canonical handshake envelope flow when
  driving the state machine from a product-specific workflow
  orchestrator.

### 17.3 v1.0.1 (2026-06-30)

- §1.4, §2.4: brand-neutral rewrite of introduction and ecosystem
  positioning (was Ike-branded in v1.0).

### 17.4 v1.0.0 (initial)

- Core envelope, handshake, audit, workflow.
- Routing marked §15.2 "future".
- ZKP profile specified as "Pedersen over BN254" without naming
  proving system, circuit, or ceremony.
- 20 error codes.
- 15 normative sections.

---

*End of normative specification.*