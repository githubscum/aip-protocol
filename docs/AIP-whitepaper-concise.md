# AIP: An Agent Interoperability Protocol

**Version 1.0.2 — 2026-07-02**
**Status:** Specification

## Abstract

This document specifies AIP, the Agent Interoperability Protocol. AIP is a
wire-level protocol for two autonomous software agents to discover each
other, establish mutual trust without prior knowledge, exchange a typed
unit of work, receive a typed result, and produce a tamper-evident audit
trail of every action. The exchange takes four to six messages and is
auditable in linear time. The cryptographic primitives are Ed25519
signatures, SHA-256 hashes, and (optionally) a Halo2 zero-knowledge proof
over the BN254 scalar field. AIP is openly documented; the specification
is published under CC BY 4.0 and the reference implementation under
AGPL-3.0-or-later. Any developer can build an AIP-conformant agent, and
any two AIP-conformant agents can interoperate regardless of their
underlying large language model, runtime, or deployment architecture.

---

## 1. Introduction

An autonomous software agent is a program that takes a goal, makes a
plan, calls tools, and produces an output. Many such agents exist. They
are built by different teams, on different runtimes, with different
model backends, and they live in different deployment environments.
There is no standard for them to talk to each other.

This is a structural problem with a known shape. The early Internet had
it (isolated networks that could not communicate, until TCP/IP). The
early Web had it (incompatible document servers, until HTTP). The
model–tool integration layer had it (bespoke function calls, until the
Model Context Protocol). Each was solved not by a better model or a
faster machine, but by a protocol that defined how the components
communicate.

AIP is a protocol for the next transition: from isolated autonomous
agents to coordinated, federated agent networks. It is the
agent-to-agent coordination layer that sits above transport (HTTPS,
WebSocket), identity (W3C DIDs), and signing (Ed25519, ZKP). It does
not specify how an agent reasons, only how it communicates.

AIP targets long-running, multi-step, privacy-sensitive autonomous
workflows where the following are non-negotiable: trust between peers
must be cryptographically verified before any work is exchanged; every
action must produce an auditable record; the principal's personal data
must not be exposed to remote agents without explicit consent; the
human principal retains absolute veto authority over any consequential
action. AIP does not target simple synchronous API calls, stateless
function invocations, or single-turn LLM completions. Those use cases
are well-served by existing protocols.

### 1.1 Relationship to adjacent protocols

AIP is the envelope-and-attestation layer; A2A, MCP, ACP, and OAuth
are adjacent layers (agent discovery, model-to-tool integration,
agent conversation semantics, and HTTP authorization respectively).
The two are complementary, not competing — a reasonable deployment
uses A2A discovery to bootstrap an AIP session, exposes MCP tools
through an AIP-gated channel, carries ACP-style performatives as
the envelope body, and authorizes the result via an OAuth-issued
bearer token. AIP's distinguishing property is *privacy by default*
— the structural rule that personal data is forced local with no
override — which has no analog in the adjacent protocols below.

| Protocol / work          | What it is                              | Why it's not enough on its own                                  |
|--------------------------|-----------------------------------------|-----------------------------------------------------------------|
| Google A2A               | Agent-to-agent task cards & discovery   | No tamper-evident audit; a session leaves no proof of what was exchanged |
| Anthropic MCP            | Model calling local tools over JSON-RPC | The model owns the tools — there is no peer-to-peer trust or receipt |
| FIPA-ACL                 | 1990s academic standard for agent message *meaning* (performative verbs like INFORM, REQUEST, REFUSE) | Defines what a message *means*; defines nothing about transport, signing, identity, or audit |
| ACP (Agent Communication Protocol) | IETF-track modern binding of FIPA-ACL to HTTP+JSON | The closest living ancestor to AIP — but its envelopes are unsigned, unauthenticated, and produce no audit trail |
| OAuth 2.0 / JWT          | Bearer-token authorization for HTTP APIs | Tokens authorize a principal; the messages themselves are not signed or auditable |
| W3C DIDs / VCs           | Decentralized identifiers & verifiable credentials | Identifying layer only; defines no envelope, no handshake, no audit |
| Signal / Noise pattern   | Authenticated key agreement for messaging | Gives you a private channel; says nothing about what was said or who approved it |
| SPKI / Macaroons         | Capability-based authorization tokens   | One party mints; the other holds — no two-sided negotiation or per-enforcement |
| Certificate Transparency | Hash-chained logs of TLS certificates    | Logs cert issuance, not session activity; the agents are not their own auditors |

**On ACP specifically.** ACP is the closest living ancestor to AIP,
and the honest way to describe the relationship is *carry-over plus
everything else*. Both AIP and ACP start from the same observation
that an agent message is not just a payload — it has a *type* (a
performative in the FIPA tradition, a `messageType` in AIP) that the
other side is expected to handle. The `TASK`, `RESULT`, `ERROR`, and
`ACK` types defined in §4 of this paper are the AIP equivalent of the
ACL performatives ACP inherited, expressed as a wire contract rather
than a vocabulary.

What ACP did not do is everything around the performative. ACP's
envelopes are unsigned: the message arrives as a JSON object with no
proof of who sent it, no proof of what it was when it was sent, and
no record that lets either side prove later what was exchanged. ACP
leaves identity, signing, handshaking, capability negotiation,
auditing, and privacy to whatever the application chooses to layer on
top. In a world where the two agents are run by the same team on the
same network, that is a reasonable design choice. In a world where
two independent services — possibly run by competitors, possibly
operating across regulatory boundaries — need to coordinate, the
"leave it to the application" choice becomes a permanent security gap.

AIP closes that gap by putting into the wire what ACP leaves to the
application. Every AIP envelope is signed (Ed25519 over canonical
JSON, §4). Every session begins with a two-message handshake that
intersects the two agents' capabilities (§3). Every state change
produces a signed, hash-chained audit entry (§6). Every principal
attestation is a use-once zero-knowledge proof over a nullifier that
cannot be linked across epochs (§7.1). Every personal-data dispatch
is forced local by structural routing precedence, with no override
(§7.2). The performative vocabulary ACP started with is preserved —
AIP envelopes can carry ACP performatives in their `body` field —
but the conversation now runs over a verifiable, auditable, private
channel rather than an unverified JSON request.

AIP is not a new cryptographic construction (the primitives are
audited standards); not a consensus or distributed-systems protocol;
not a cryptocurrency or blockchain paper; and not a new agent
framework. It is a normative wire specification with a reference
implementation.

---

## 2. Agent identity

Every AIP-conformant agent is identified by a W3C-style Decentralized
Identifier (DID) of the form:

```
did:aip:<agent-type>:<random-id>
```

The `<agent-type>` is one of a small set of registered codes —
`RESEARCHER`, `BUILDER`, `REVIEWER`, `DEPLOYER`, `ROUTER`, and others.
The `<random-id>` is a base32-encoded 128-bit random value generated at
agent provisioning. An example:

```
did:aip:RESEARCHER:nbvy3orkqwmcz7d2
```

The AgentDID document is a JSON object that declares the agent's public
key, its capability vector, and lifecycle timestamps:

```json
{
  "id": "did:aip:RESEARCHER:nbvy3orkqwmcz7d2",
  "verificationMethod": [{
    "id": "did:aip:RESEARCHER:nbvy3orkqwmcz7d2#key-1",
    "type": "Ed25519VerificationKey2020",
    "publicKeyMultibase": "z6MkiTBz1ymuepAQ4HEHYSF1N4z2PHjKKj3X..."
  }],
  "capabilityVector": [
    "research.deep",
    "research.signal-triggered",
    "memory.read"
  ],
  "created": "2026-06-30T00:00:00Z",
  "updated": "2026-06-30T00:00:00Z"
}
```

The **capability vector** is the agent's self-declared advertisement of
what kinds of tasks it can perform. It is a self-claim at this point;
trust in the claim is established during the handshake (§3).

A capability identifier is a dot-namespaced string of the form
`<domain>.<verb>[.<modifier>]` — for example `research.deep`,
`build.code`, `review.audit`, `deploy.package`. The full set of
registered capabilities is the capability registry.

Keys are Ed25519. They can be rotated by updating the `verificationMethod`
array; the DID itself does not change, so the agent's identifier is
stable across key rotations. A 24-hour grace period applies to
in-flight sessions established under an old key; after the grace
period the old key is invalid and any message signed by it is rejected
with `KEY_REVOKED`.

---

## 3. The handshake

Before any task is exchanged, the two agents run a two-message
handshake. The initiator sends a `HANDSHAKE_OFFER`; the responder sends
a `HANDSHAKE_REPLY` carrying a `decision` of either `accept` or
`reject`.

```
   Initiator                          Responder
       |                                  |
       |-- HANDSHAKE_OFFER -------------->|
       |   {                             |
       |     "initiatorDid": "did:aip:...",
       |     "responderDid": "did:aip:...",
       |     "purpose": "...",           |
       |     "requestedCaps": [...],     |
       |     "offeredCaps": [...],       |
       |     "principalAttestation":     |
       |       <Halo2 proof, optional>   |
       |   }                             |
       |                                 |
       |<-- HANDSHAKE_REPLY --------------|
       |   {                             |
       |     "decision": "accept",       |
       |     "matchedCaps": [...],       |
       |     "sessionTtl": 86400,        |
       |     "responderNonce": "..."     |
       |   }                             |
       |                                 |

   Figure 1. The AIP handshake. Two messages establish a session.
```

The **capability-intersection gate** is enforced at the REPLY. The
initiator's `requestedCaps` is the set of capabilities the upcoming
task needs. The responder declares the subset it actually supports.
The REPLY's `matchedCaps` is the intersection. If the intersection is
empty, the responder must REJECT with `rejectionReason:
"CAPABILITY_VECTOR_MISMATCH"` and a `missingCapabilities` list.

The **principal attestation** is an optional zero-knowledge proof that
binds the agent to a verified human principal without revealing who
that principal is. It is verified by the responder per the §7 verifier
contract; for the purposes of this document, the only properties we
need are that the proof is (a) session-scoped — replay across sessions
is detectable — and (b) use-once — each proof can be presented once
per epoch, enforced by a per-epoch nullifier set.

A **session** is identified by a SHA-256 hash of the four values
`(initiator DID, responder DID, initiator nonce, responder nonce)`.
All subsequent messages in the session carry this `sessionId`. The
session expires after `sessionTtl` seconds (default 24 hours); agents
must re-handshake to extend.

If the responder returns `decision: "reject"`, the session is closed
and no task exchange occurs. Common rejection reasons include
`CAPABILITY_VECTOR_MISMATCH`, `HANDSHAKE_OFFER_EXPIRED`,
`VERSION_NOT_SUPPORTED`, and `HANDSHAKE_TIMEOUT`.

---

## 4. Messages

Every AIP message is wrapped in a MessageEnvelope. The envelope is the
wire contract; nothing else is.

```json
{
  "envelopeId":  "0190f3a4-7c2e-7d1a-b3e9-1a4f5b6c7d8e",
  "aipVersion":  "1.0.2",
  "messageType": "TASK",
  "from": "did:aip:RESEARCHER:nbvy3orkqwmcz7d2",
  "to":   "did:aip:REVIEWER:k7md9xa4pqrtznb8",
  "sessionId": "9b3e2a4f5b6c7d8e9f0a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0c1d2",
  "issuedAt":  "2026-07-01T12:00:00.000Z",
  "expiresAt": "2026-07-01T12:05:00.000Z",
  "body": { ... type-specific ... },
  "signature": "z3JpYXNkbGZramZzZGdma2pzZGdma3NkZmtzZGZqbHNlZmtsanNm..."
}
```

The `signature` is computed over the **canonical JSON serialization**
(RFC 8785) of the envelope minus the `signature` field itself, using
the sender's current Ed25519 private key. The verifier computes the
same canonical form and checks the signature against the public key in
the resolved AgentDID document.

A receiver rejects an envelope that:

- has an unsupported `aipVersion`,
- has a malformed or missing `signature`,
- has `issuedAt` more than 5 minutes in the past or 60 seconds in the
  future (clock-skew window),
- has a duplicate `envelopeId` within the same session, or
- is missing any required field for its declared `messageType`.

Ten message types are defined. Each is normative; agents MUST reject
unknown types with `UNKNOWN_TASK_TYPE` (or the appropriate code from
the registry).

| Type                | Direction             | Purpose                                 |
|---------------------|-----------------------|-----------------------------------------|
| `HANDSHAKE_OFFER`   | initiator → peer      | Open a session                          |
| `HANDSHAKE_REPLY`   | peer → initiator      | Accept or reject the session            |
| `TASK`              | requester → responder | Delegate a unit of work                 |
| `RESULT`            | responder → requester | Return a typed result                   |
| `ERROR`             | any → any             | Report a structured error               |
| `AUDIT`             | any → log sink        | Forward an audit entry                  |
| `ROUTING_DECISION`  | router → log sink     | Record a routing decision (per §7)      |
| `KEY_ROTATION`      | agent → peers         | Announce a new signing key              |
| `REVOCATION`        | agent → peers         | Mark a previous key as compromised      |
| `ACK`               | recipient → sender    | Acknowledge receipt                     |

When a peer receives a `TASK`, `RESULT`, or `ERROR` envelope, the
recipient MUST send a `ACK` envelope within `T_ms = 1500` ms,
referencing the original by `envelopeId`. If the sender does not
receive an ACK within `T_ms`, it retries with exponential backoff
(1.5s, 3s, 6s, 12s, 24s). After 5 failed retries the sender emits
`TRANSPORT_TIMEOUT` and terminates the session.

---

## 5. Tasks and results

A `TASK` envelope delegates one unit of work. The body is a
TaskEnvelope:

```json
{
  "taskId": "0190f3a4-9e7b-7c2d-a4f0-2b5e6c7d8e9f",
  "taskType": "research",
  "capabilityNeeded": "research.deep",
  "payload": {
    "topic": "Sovereign agent protocols 2026",
    "researchDepth": "deep",
    "maxSources": 20
  },
  "deadlineMs": 300000,
  "idempotencyKey": "0190f3a4-b1c8-7e3f-b5a1-3c6f7d8e9f0a",
  "delegationChain": []
}
```

The responder runs the task and returns a `RESULT` envelope:

```json
{
  "taskId": "0190f3a4-9e7b-7c2d-a4f0-2b5e6c7d8e9f",
  "status": "success",
  "payload": {
    "summary": "...",
    "keyFindings": ["..."],
    "sources": [{"title": "...", "url": "...", "retrieved": "..."}],
    "confidence": 0.84
  },
  "tokensUsed": 18432,
  "confidence": 0.84
}
```

`status` is one of `success`, `partial`, or `failed`. A `partial`
result indicates the responder finished early (timeout, budget); the
payload SHOULD include enough state for the requester to resume. A
`failed` result is paired with an `ERROR` envelope (or a non-null
`errorCode` on the result) explaining why.

The `idempotencyKey` makes retries safe. A responder that has already
processed this key returns the previously-computed result without
re-executing. Keys are scoped per session.

The `delegationChain` is an ordered list of DIDs documenting the
chain of agent-to-agent delegation that produced this task. A
responder validates each link before beginning execution; a gap or
forgery is grounds for rejection with `DELEGATION_CHAIN_INVALID`. The
chain depth MUST NOT exceed `MAX_DELEGATION_DEPTH_DEFAULT` (5);
exceeding this returns `DELEGATION_CHAIN_DEPTH_EXCEEDED`.

If a task requires human approval, the `requiresHumanApproval` flag
is set and the orchestrator surfaces the task to the principal's
review queue before execution. If the principal does not respond
within the approval timeout, the task transitions to `VETOED` state
(not `FAILED`); the veto gate is absolute.

---

## 6. The audit chain

Every state-changing action in an AIP session — every handshake
message, every task, every result, every error, every key rotation,
every routing decision — produces a signed AuditEntry. The
AuditEntries form a cryptographic hash chain that makes retroactive
tampering detectable.

```json
{
  "entryId":   "0190f3a4-c2d9-7f4a-b6b2-4d708e9f0a1b",
  "sessionId": "9b3e2a4f5b6c7d8e9f0a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0c1d2",
  "taskId":    "0190f3a4-9e7b-7c2d-a4f0-2b5e6c7d8e9f",
  "eventType": "TASK_COMPLETE",
  "actorAgentType": "RESEARCHER",
  "summary":   "Research task completed, confidence 0.84",
  "payload":   { ... event-specific ... },
  "aipVersion": "1.0.2",
  "issuedAt":   "2026-07-01T12:04:12.441Z",
  "previousHash": "ab3f2e1a4c5d6e7f8a9b0c1d2e3f4a5b6c7d8e9f0a1b2c3d4e5f6a7b8c9d0e1f",
  "entryHash":    "cd4e3f2b5d6e7f8a9b0c1d2e3f4a5b6c7d8e9f0a1b2c3d4e5f6a7b8c9d0e1f2a",
  "signature":    "z3JpYXNkbGZramZzZGdma2pzZGdma3NkZmtzZGZqbHNlZmtsanNm..."
}
```

The first entry in a session has `previousHash: null` (the chain's
anchor). Every subsequent entry's `previousHash` equals the prior
entry's `entryHash`. The `entryHash` is SHA-256 of the canonical-JSON
form of the entry body (everything except `signature`). The
`signature` is Ed25519 over the same canonical form.

```
   ┌─────────────────────────────────────────────┐
   │ entry 1                                    │
   │   previousHash: null                       │
   │   entryHash:  cd4e3f...                     │
   │   signature:  z3Jp...                       │
   └─────────────────────────────────────────────┘
                       │
                       │  previousHash == prior entryHash
                       ▼
   ┌─────────────────────────────────────────────┐
   │ entry 2                                    │
   │   previousHash: cd4e3f...   ◀── matches     │
   │   entryHash:  ef2a4b...                     │
   │   signature:  k9mQ4...                      │
   └─────────────────────────────────────────────┘
                       │
                       ▼
                     ...

   Figure 2. A fragment of an AIP audit chain. Each entry's
   `previousHash` equals the prior entry's `entryHash`.
```

A verifier walks the chain and confirms:

1. each entry's `signature` verifies against the actor's public key,
2. each `previousHash` matches the prior `entryHash`, and
3. each `entryHash` equals SHA-256 of the entry body.

A failed check returns `AUDIT_CHAIN_BROKEN` and the session is
non-conformant. The whole chain verifies in O(n) time.

Minimum retention: 365 days for standard events. `PRINCIPAL_VETO`
events are retained for 1 year; `KEY_ROTATION` events for 2 years.
Removal of an entry before its retention period elapses returns
`AUDIT_LOG_RETENTION_VIOLATED`. Agents expose a signed audit export
endpoint that returns a session-filtered view of the chain for
compliance review.

---

## 7. Privacy by default

AIP is privacy-preserving by construction. Two mechanisms enforce
this.

### 7.1 Use-once principal attestations

The `principalAttestation` in a `HANDSHAKE_OFFER` is a zero-knowledge
proof that the agent is bound to a verified human principal, without
revealing who that principal is. The proof is constructed over the
BN254 scalar field, with the principal's identifier hashed and
committed before the session begins. The commitment is recorded in
the AgentDID document.

The proof is verified per the following interface:

```
verify_principal_attestation(
    proof:         bytes,
    public_inputs: { commitment_root, issuer_did, epoch },
    nullifier:     bytes
) -> { valid: bool, error_code?: AIP_ERROR_CODE }
```

`valid: true` if and only if:

1. The proof verifies under the registered proving system
   (`halo2-bn254-ipav1` normative; `groth16-bn254-v1` permitted per
   §A.2 of the full specification).
2. The ceremony identifier in the attestation metadata matches a
   registered AIP ceremony.
3. The `nullifier` has not been seen by this verifier for the current
   `epoch` (use-once property).
4. The `epoch` is within the freshness window.

The **nullifier** is the privacy anchor. It is a deterministic
function of `(principal_id_hash, epoch)` that is unlinkable across
epochs: the same principal in a different epoch produces a different
nullifier. A verifier maintains a nullifier set per epoch and rejects
any proof whose nullifier is already present. The principal's raw
identifier never crosses the wire.

A `LIGHTWEIGHT_HANDSHAKE` mode replaces the ZKP attestation with a
signed JWT-style claim, for constrained transports or non-ZKP peers.
The privacy guarantee is reduced; implementations SHOULD prefer the
ZKP mode when both peers support it.

### 7.2 Routing precedence

When a task is dispatched, the routing layer classifies the data as
one of three classes:

- `personal` — identifies or re-identifies a specific natural person,
- `mixed` — contains some personal signals alongside non-personal
  context, or
- `public` — no personal signals.

Classification MAY come from the application, a classifier component,
or an explicit assertion from the dispatcher.

For every dispatch, the router applies the following precedence in
order. The first rule that matches wins.

1. **`dataClass === 'personal'` → FORCE local.** No override, no
   global mode, no budget, no provider outage may lift a personal
   dispatch to cloud. This is structural, not a toggle.
2. **Per-topic override** (if set AND not personal) → applies. An
   override of `mode = 'local'` routes local; `mode = 'hybrid'`
   routes per rule 4.
3. **Global mode === 'local'`** (and no hybrid override) → local
   everywhere.
4. **Global mode === 'hybrid'` AND `dataClass ∈ {public, mixed}`**
   → cloud if enabled AND budget allows.
5. **Cloud unreachable or budget exceeded** → fallback to local. The
   fallback MUST be logged as a `ROUTING_DECISION` AuditEntry with
   `fallback: true`.

Every routing decision MUST emit a `ROUTING_DECISION` AuditEntry
containing the session, agent, topic, data class, global mode,
provider, model, endpoint, reason, and storage binding. A privacy
guarantee that is not visible in the audit log is not a guarantee.

---

## 8. Workflows and OPAL

For multi-step, multi-agent work, AIP defines a WorkflowEnvelope: a
directed acyclic graph (DAG) of TaskEnvelopes with explicit
dependencies, failure handling, and approval gates.

```json
{
  "workflowId": "0190f3a4-d3e0-7a5b-c7c3-5e819f0a1b2c",
  "workflowType": "dag",
  "orchestratorDid": "did:aip:ROUTER:m9p4xqazwslekrnv",
  "steps": [
    {
      "stepId": "step-1",
      "taskType": "research",
      "assignedAgent": "did:aip:RESEARCHER:nbvy3orkqwmcz7d2",
      "dependsOn": [],
      "onSuccess": "step-2",
      "onFailure": "abort"
    },
    {
      "stepId": "step-2",
      "taskType": "review",
      "assignedAgent": "did:aip:REVIEWER:k7md9xa4pqrtznb8",
      "dependsOn": ["step-1"],
      "onSuccess": "close",
      "onFailure": "surface_to_principal"
    }
  ],
  "timeout": 600,
  "principalApprovalRequired": true
}
```

A workflow step transitions through a state machine:

```
   PENDING ──▶ RUNNING ──┬──▶ COMPLETE
                          ├──▶ FAILED
                          └──▶ CANCELLED

   Figure 3. The workflow state machine. A step that requires human
   approval transitions to AWAITING_APPROVAL and is held there
   until the principal decides. A VETOED step is terminal.
```

A step that requires human approval transitions to `AWAITING_APPROVAL`
and is held there until the principal decides. A `VETOED` step is
terminal and may not be retried without explicit re-authorization. A
`COMPLETE` step that is re-presented (with the same `idempotencyKey`)
is not re-executed; the prior result is returned.

The canonical execution pattern for an orchestrator agent is the
**OPAL cycle**:

```
       ┌──────────┐
       │  ORIENT  │  Assess state: pending tasks, available
       │          │  agents, in-scope context.
       └────┬─────┘
            │
            ▼
       ┌──────────┐
       │   PLAN   │  Construct the WorkflowEnvelope DAG;
       │          │  assign tasks to agents; check approval gates.
       └────┬─────┘
            │
            ▼
       ┌──────────┐
       │ EXECUTE  │  Dispatch TaskEnvelopes per the DAG
       │          │  schedule; monitor progress; handle errors.
       └────┬─────┘
            │
            ▼
       ┌──────────┐
       │  LEARN   │  Process ResultEnvelopes; update memory;
       │          │  score results against confidence thresholds;
       └────┬─────┘  prepare the next iteration.
            │
            └─────────────── back to ORIENT

   Figure 4. The OPAL cycle. ORIENT → PLAN → EXECUTE → LEARN,
   iterated continuously by an orchestrator agent.
```

OPAL is the AIP protocol-level workflow primitive. Any orchestrator
agent MAY add domain-specific phases; the canonical four MUST be
preserved for interop.

---

## 9. Conformance

An implementation is AIP-conformant at one of three levels. Each level
is a strict superset of the preceding.

| Level     | Required sections                                        |
|-----------|----------------------------------------------------------|
| **Core**  | §2 identity, §3 handshake, §4 messages, §6 audit, §7 privacy (routing precedence + audit), error registry |
| **Extended** | Core + §5 tasks/results, delegation chains, capability registry |
| **Full**  | Extended + §7.1 ZK attestations, §7 routing overrides, §8 workflows and OPAL, key rotation/revocation, signed audit export |

A Core-conformant agent can participate in a session: handshake,
exchange TASK/RESULT/ERROR envelopes, and produce a verifiable audit
chain. An Extended agent also handles delegation chains and the
capability registry. A Full agent implements the complete
specification including ZK attestations, workflows, and key
management.

The reference implementation `@aip-protocol/aip` is published under
AGPL-3.0-or-later and ships the Full conformance level. Conformance
is self-tested: an implementor runs a test harness against their
agent endpoint and produces a structured compliance report.

---

## 10. Conclusion

AIP defines a wire-level protocol for autonomous software agents to
identify, trust, exchange work, and account for their actions. The
core invariants are: every message is signed; every session is
established through a capability-intersecting handshake; every
state-changing action produces a signed, hash-chained audit entry;
every principal attestation is a use-once zero-knowledge proof over a
nullifier that cannot be linked across epochs; every personal-data
dispatch is forced local by structural precedence. The full
specification defines every field, every transition, every error
code, every conformance test, and every example.

AIP is openly documented and freely implementable. The specification
is published under CC BY 4.0. The reference implementation
`@aip-protocol/aip` is published under AGPL-3.0-or-later. Any
developer can build an AIP-conformant agent. Any two AIP-conformant
agents can interoperate regardless of their underlying model,
runtime, or deployment.

This is the seventh protocol layer. Below it: transport, identity,
signing. Above it: orchestrators, workflows, applications. AIP is
the layer that crosses the agent boundary, in either direction, in a
way that is verifiable, auditable, and private by default.

---

## References

1. W3C. *Decentralized Identifiers (DIDs) v1.0.* W3C Recommendation,
   19 July 2022. <https://www.w3.org/TR/did-core/>
2. J. Bradley, P. Hunt, M. Jones, H. Tschofenig. *RFC 8785: JSON
   Canonicalization Scheme (JCS).* IETF, 2020.
3. S. Josefsson, J. Schaad. *RFC 8032: Edwards-Curve Digital Signature
   Algorithm (EdDSA).* IETF, 2017.
4. E. Rescorla. *RFC 8446: The Transport Layer Security (TLS) Protocol
   Version 1.3.* IETF, 2018.
5. S. Bradner. *RFC 2119: Key words for use in RFCs to Indicate
   Requirement Levels.* IETF, 1997.
6. AIP. *Full normative specification.* `docs/aip-v1.0-spec.md`, v1.0.2.
7. AIP. *Reference implementation.* `@aip-protocol/aip`, AGPL-3.0-or-later.

---

*AIP v1.0.2 — Specification — 2026-07-02*
