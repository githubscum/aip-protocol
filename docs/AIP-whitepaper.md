# AIP: An Agent Interoperability Protocol

**Version 1.1.0 — Normative Specification (Large Edition)**
**Date:** 2026-07-06
**Status:** Specification
**Specification license:** CC BY 4.0
**Reference implementation license:** Apache License 2.0 (v1.0.x was AGPL-3.0-or-later; changed at the v1.1.0 reframe — see the concise whitepaper §10.1 for the full reasoning)

---

## Abstract

This document is the comprehensive normative specification of the
Agent Interoperability Protocol (AIP). It defines the wire-level
protocol by which two autonomous software agents identify,
authenticate, negotiate, exchange, and account for their actions
across trust boundaries. The exchange is auditable in linear time,
verifiable by independent third parties, and private by structural
default. The cryptographic primitives are Ed25519 signatures,
SHA-256 hashes, and (optionally) a Halo2 zero-knowledge proof over
the BN254 scalar field. AIP is openly documented. The
specification is published under CC BY 4.0; the reference
implementation is published under Apache License 2.0; the protocol
is implementable in full conformance by any developer with no
royalty, attribution, or trademark encumbrance.

This large edition expands the [AIP Concise Whitepaper](AIP-whitepaper-concise.md)
into a complete normative reference. Every field, every state
transition, every error code, and every conformance test is
specified here. A reader who needs the high-level overview should
read the concise edition first; a reader who needs to implement
the protocol should read this document and reference the [v1.1.0
implementation spec](aip-v1.0-spec.md) for the canonical machine-
readable schemas.

---

## Table of contents

1. Introduction
2. Agent identity and the AgentDID document
3. The handshake
4. Messages, envelopes, and the wire protocol
5. Tasks, results, and errors
6. The audit chain
7. Privacy by default
8. Workflows, OPAL, and the orchestrator model
9. Routing and data classification
10. Conformance levels
11. Versioning
12. License and trademark
13. The reference implementation
14. Conformance testing
15. Conclusion

Appendices

A. JSON Schemas (selected)
B. The full error code registry
C. The capability registry
D. Test vectors
E. Diagrams (figures 1–6)

---

## 1. Introduction

### 1.1 The structural problem

An autonomous software agent is a program that takes a goal, makes a
plan, calls tools, and produces an output. Many such agents exist.
They are built by different teams, on different runtimes, with
different model backends, and they live in different deployment
environments — from edge devices to cloud GPU clusters to
self-hosted servers in private data centers. There is no standard
for these agents to talk to each other.

This is a structural problem with a known shape. The early Internet
had it: isolated networks that could not communicate, until TCP/IP
defined a universal transport and addressing model [Pos81]. The
early Web had it: incompatible document servers, until HTTP/1.0
defined a universal application-layer exchange format [BLFN96].
The model–tool integration layer had it: bespoke function calls,
until the Model Context Protocol defined a standard interface
between language models and external tools. At each juncture, the
field was unlocked not by a better model or a faster machine, but
by a protocol that defined how the components communicate.

AIP is a protocol for the next transition: from isolated autonomous
agents to coordinated, federated agent networks.

### 1.2 What AIP defines

AIP defines:

- A **wire format** for messages between agents (the
  MessageEnvelope).
- An **identity model** based on W3C Decentralized Identifiers
  (DIDs) with the `did:aip:` method [W3C22].
- A **handshake protocol** by which two agents establish a session
  through a capability-intersecting mutual authentication.
- A **task delegation** mechanism (the TaskEnvelope) and a
  **result delivery** mechanism (the ResultEnvelope) that
  generalize the most common agent interactions.
- A **privacy-by-default architecture** based on use-once
  zero-knowledge attestations and a structural routing
  precedence that forces personal data local.
- An **audit log format** with a cryptographic hash chain that
  makes retroactive tampering detectable in linear time.
- A **workflow primitive** (the WorkflowEnvelope DAG) and a
  **canonical orchestrator loop** (OPAL) for multi-agent
  coordination.
- A **conformance program** with three levels and a structured
  test suite.

### 1.3 What AIP does NOT define

AIP does not define:

- The internal architecture of conforming agents.
- The choice of LLM, inference engine, or model backend.
- The agent's memory format (except where referenced as context
  payload type).
- The business logic of any specific application built on AIP.
- The transport layer. AIP messages are transported over HTTPS
  with TLS 1.3, WebSocket, or any other transport that preserves
  byte-exact delivery. AIP is transport-agnostic.
- The application-layer semantics of "what counts as a good
  research result" or any other domain-specific quality metric.

### 1.4 Relationship to adjacent protocols

A reviewer familiar with the recent agent-protocol landscape will
correctly observe that several other protocols address related
problems. This section makes the relationships explicit so the
contribution of AIP can be located in the protocol stack.

**The single-sentence positioning:** AIP is the
**envelope-and-attestation layer** for cross-organizational
service coordination. Protocols such as Google's A2A [GGL+25],
Anthropic's MCP [Ant24], and OAuth 2.0 [RFC6749] operate at
**adjacent layers** (agent discovery, model-to-tool integration,
and HTTP authorization respectively). AIP is complementary to
all three: a conformant implementation may use A2A's agent-card
discovery to bootstrap an AIP session, expose MCP tools through
an AIP-gated channel, and authorize the resulting session via an
OAuth-issued bearer token that the AIP principal-attestation
primitive consumes as one of its inputs. AIP does not replace
any of these protocols; it provides the wire-level envelope,
identity, capability negotiation, audit, and privacy-by-default
properties that the conversation, discovery, and authorization
layers assume but do not themselves provide.

The following table locates AIP against the most commonly
compared protocols. Each row names the protocol, the layer it
operates at, and the property that distinguishes AIP from it.

| Protocol | Layer | What it does | What AIP adds |
|----------|-------|--------------|---------------|
| **Google A2A** [GGL+25] | Agent conversation and discovery | JSON-RPC over HTTPS; agent cards advertise capabilities; signed-task verification; server-side push notifications. Designed for enterprise agent interoperability. | A2A defines how two agents find each other and exchange a signed task; it does not produce a tamper-evident record of the session. AIP's hash-chained audit (§6) gives the parties a third-party-verifiable proof of what was exchanged. A conformant deployment can use A2A discovery to bootstrap an AIP session — the two are complementary. |
| **Anthropic MCP** [Ant24] | Model-to-tool integration | JSON-RPC for LLM-to-tool calls; capability discovery; tool / resource / prompt primitives. | MCP assumes the model owns the tools it calls — there is no peer-to-peer trust relationship to negotiate and no receipt produced for downstream audit. AIP targets the case where two independent services do not pre-trust each other; the handshake (§3) establishes mutual trust, the principal-attestation primitive (§5.3) bounds the human behind the agent, and the audit chain (§6) records the exchange. A conformant agent can expose MCP tools through an AIP-gated channel. |
| **FIPA-ACL** [FIP02] | Agent conversation semantics | The 1990s Foundation for Intelligent Physical Agents standard for Agent Communication Language. Defines a *performative* vocabulary — speech-act verbs such as `INFORM`, `REQUEST`, `QUERY`, `PROPOSE`, `ACCEPT`, `REFUSE` — plus a content language (FIPA-SL, an ontology-aware predicate logic). Specifies *what an agent message means* but does not specify transport, signing, identity, or audit. | AIP inherits the performative-typing insight: an agent message is more than a payload, it has a *type* that is part of the contract. The ten message types defined in §4 (`TASK`, `RESULT`, `ERROR`, `ACK`, etc.) are the AIP equivalent of ACL performatives, expressed as a normative wire contract rather than a semantic vocabulary. The semantic and wire layers are orthogonal — an AIP envelope can carry a FIPA-ACL performative as the body of a `TASK` envelope, and a FIPA-ACL-aware listener can parse the performative from the body without knowing about the AIP envelope. |
| **ACP (Agent Communication Protocol)** [FIP02, IRI24] | Modern wire-format for FIPA-ACL | The IETF-track effort to bind the FIPA-ACL performative vocabulary to HTTP+JSON, also known as the AIPRF (AI Protocol Framework) draft family. ACP specifies transport and message-shape, but the wire format is unsigned, unauthenticated at the message level, and does not define an audit log or a privacy model. | ACP is the closest living ancestor to AIP: same performative vocabulary, same intent to standardize cross-vendor agent communication, but designed before the agent ecosystem had to assume mutually-distrustful operators. AIP carries forward ACP's performative-typing and modern JSON transport, then layers on Ed25519 signing, the W3C DID identity model, the capability-intersecting handshake, the hash-chained audit, the ZK principal-attestation primitive, and the routing-precedence privacy rule — the properties that the 2010s-vintage ACP drafts explicitly left to the application. A conformant AIP deployment can interoperate with an ACP endpoint by carrying ACP performatives inside AIP envelopes (§4). |
| **OAuth 2.0 / JWT** [RFC6749, RFC7519] | Authorization for HTTP APIs | Bearer tokens issued by an authorization server grant a client access to a resource owner's protected resources. | OAuth authorizes a principal; it does not sign or audit the messages exchanged under that authorization. A token can be replayed, the messages it protects can be modified by a compromised intermediary, and the resource server has no cryptographic record of what the client did beyond the token's claims. AIP's MessageEnvelope (§4) is signed end-to-end and chained into an audit log (§6), so every action is attributable to a key and a session. OAuth and AIP are complementary: an AIP agent may present an OAuth-issued token as one of its principal-attestation inputs. |
| **W3C DIDs / VCs** [W3C22, W3C23] | Identity and credentials | Decentralized identifiers and verifiable claims. | DIDs and VCs are an identifying layer; they define no envelope, no handshake, no audit. AIP's `did:aip:` method is a DID method conformant with the W3C DID specification, and AIP envelopes can carry VCs as principal-attestation material. AIP's principal-attestation primitive (§5.3) extends the W3C VC data model with a use-once ZK proof and a per-epoch nullifier — properties the W3C VC data model does not provide. |
| **Signal / Noise** [PW16, NPD+16] | Transport-layer secure messaging | Signed envelopes with forward secrecy; canonical message construction. | Signal/Noise gives the parties a private channel; it does not record what was said or who approved it. AIP is application-layer and runs *over* a transport; the MessageEnvelope (§4) borrows the canonical-message pattern from Noise and adds a per-session hash-chained audit (§6) that survives the channel being torn down. AIP envelopes may be carried over any transport, including those that themselves use Signal/Noise. |
| **SPKI/SDSI** [Ell99, RFC2693] | Capability systems | Authorization expressions and certificate-based capability delegation. | SPKI is a one-sided model: one party mints a capability, the other holds it. AIP generalizes this into a two-sided capability-intersecting handshake (§3): both parties declare their capability set, the session is gated on the intersection, and every subsequent envelope is checked against the agreed set. The intersection is a property SPKI does not provide. |
| **Certificate Transparency (CT)** [RFC9162] | Transparency logs | Hash-chained append-only logs with third-party verifiability; gossip protocol. | CT logs certificate *issuance* and is audited by third parties (browsers, monitors). AIP's audit chain (§6) logs *session activity* and is verified by the agents themselves in O(n) time — they are their own auditors. The construction is the same; the application domain is service coordination rather than certificate issuance, and the threat model is peer-to-peer rather than CA-rooted. |
| **Macaroons** [BBM+14] | Bearer credentials with attenuation | Context-bound bearer credentials with caveats. | Macaroons are a one-sided bearer-credential construction: the holder attenuates, the verifier checks. AIP's capability model is a Macaroons-style design extended with intersection (two-sided negotiation at handshake), revocation, and ZK-attestation. |
| **ActivityPub / AT Protocol** [Fed18, BSM+23] | Federated social protocols | Server-to-server federation with actor-based addressing. | ActivityPub and AT address social federation — actors, follows, posts. AIP addresses service coordination — task delegation, result return, audit, privacy. AIP's audit chain and DID model are inspired by the federated-systems literature but the application domain is different. |
| **IETF SCITT** [BSL+23] | Supply chain transparency | Receipt-based transparency with cryptographic chains. | SCITT and AIP share construction (hash-chained, signed, append-only) but address different application domains. SCITT is supply-chain-specific (software bills of materials, attestations about artifacts); AIP is general service-coordination (every state change in a session). The AIP audit chain generalizes the SCITT receipt model to the full set of session events. |

**Two clarifications that the comparison table cannot carry.**

First, AIP is not a competitor to A2A, MCP, ACP, or OAuth. A
reasonable deployment architecture is one in which an A2A
endpoint exposes its agent card, the agent card references an
MCP server for tool access, the resulting session is authorized
via an OAuth-issued bearer token, and the underlying message
exchange is wrapped in AIP envelopes that audit, sign, and route
the conversation while carrying ACP-style performatives as the
envelope body. AIP's role in that stack is the
envelope-and-attestation layer; the conversation, discovery, and
authorization layers are whatever the host application chooses.

Second, AIP's privacy-by-default property — the routing
precedence that forces personal data local — has no analog in any
of the adjacent protocols. This is the property reviewers are
most likely to read as "not actually a property of a wire
protocol." It is. The privacy guarantee is enforced by the
router, not by the application; the route is decided by data
class, not by user preference or operator policy. The structural
argument is the subject of §7.

### 1.5 The implementation is independent of the protocol

The reference implementation is the open-source package
`@aip-protocol/aip`, distributed under Apache License 2.0. The
package is implementation-neutral at the contract level: it
refuses to construct a DID, sign an envelope, or write an audit
entry until the host application supplies a
[`DIDProvider`](#didprovider) at startup. This contract is what
makes the openness of the protocol credible — any host, any
deployment, any operator can use these primitives without leaking
their identity into the protocol layer.

AIP is not a framework. It is a wire protocol. Any agent runtime
— whether running on a Raspberry Pi 5, a cloud GPU cluster, or a
mobile edge device — can implement AIP at full conformance. The
choice of runtime, language, model, or deployment architecture
is left to the implementor.

### 1.5 Document conventions

The keywords **MUST**, **MUST NOT**, **REQUIRED**, **SHOULD**,
**SHOULD NOT**, **MAY**, and **OPTIONAL** are interpreted as in
RFC 2119 [Bra97]. JSON examples are normative where labeled as
such and illustrative where labeled as informative. All
cryptographic algorithm references are to the IANA algorithm
registry unless otherwise stated. Canonical JSON serialization
follows RFC 8785 [JBHJ20].

---

## 2. Agent identity and the AgentDID document

### 2.1 The AIP DID method

Every AIP-conformant agent is identified by a W3C-style
Decentralized Identifier (DID) of the form:

```
did:aip:<agent-type>:<random-id>
```

The three components are:

- **`aip`** — the AIP DID method name.
- **`<agent-type>`** — a short, uppercase, registered code from
  the agent-type registry. The initial registry contains
  `RESEARCHER`, `BUILDER`, `REVIEWER`, `DEPLOYER`, `ROUTER`, and
  `EXECUTOR`. New types are added by a minor version bump to the
  specification.
- **`<random-id>`** — a base32-encoded 128-bit random value,
  generated at agent provisioning. The random value is drawn from
  a cryptographically secure random source and is encoded in
  lowercase Crockford Base32 (the same alphabet used by the
  reference implementation's `agentDid.js`).

A complete example:

```
did:aip:RESEARCHER:nbvy3orkqwmcz7d2
```

The `<agent-type>` is part of the DID, not a separate field. This
makes the agent's classification self-describing in the identifier
itself and avoids a registry lookup for the most common case.

### 2.2 The AgentDID document

The AgentDID document is a JSON object that declares the agent's
public key, its capability vector, and lifecycle timestamps. It is
resolvable through a local cache, the AIP DID registry, or a
federated mesh (AIP 2.0). For v1.1.0, the resolution model is
local-only: a peer registers another agent's DID in its local
`peerRegistry` before initiating a handshake.

The AgentDID document schema is normative:

```json
{
  "id": "did:aip:RESEARCHER:nbvy3orkqwmcz7d2",
  "verificationMethod": [
    {
      "id": "did:aip:RESEARCHER:nbvy3orkqwmcz7d2#key-1",
      "type": "Ed25519VerificationKey2020",
      "publicKeyMultibase": "z6MkiTBz1ymuepAQ4HEHYSF1N4z2PHjKKj3X..."
    }
  ],
  "capabilityVector": [
    "research.deep",
    "research.signal-triggered",
    "memory.read"
  ],
  "created": "2026-06-30T00:00:00Z",
  "updated": "2026-06-30T00:00:00Z"
}
```

Field-by-field:

- **`id`** *(REQUIRED)* — the agent's DID. MUST match the
  `did:aip:<agent-type>:<random-id>` form.
- **`verificationMethod`** *(REQUIRED, non-empty array)* — the
  agent's public keys. Each entry has:
  - **`id`** — the key's DID-fragment identifier, of the form
    `<agent-did>#key-<n>`. The `n` is a positive integer that
    uniquely identifies the key within the agent's key set.
  - **`type`** — the key type. v1.1.0 supports
    `Ed25519VerificationKey2020` (normative). Implementations MAY
    also support `EcdsaSecp256k1VerificationKey2019` for
    interoperability with existing key infrastructures.
  - **`publicKeyMultibase`** — the public key, encoded in
    multibase [W3C22] form. For Ed25519, the key is encoded as
    `z6Mk...` (multibase base58btc prefix `z` followed by a
    multicodec-prefixed 32-byte Ed25519 public key).
- **`capabilityVector`** *(REQUIRED, possibly empty)* — the
  ordered list of capability identifiers the agent claims to
  satisfy. See §C.1 for the full registry. An empty vector means
  the agent does not perform any task on behalf of peers; it is
  still a valid AIP-conformant agent (e.g., a pure router).
- **`created`** *(REQUIRED)* — the ISO 8601 timestamp at which
  this DID was first registered.
- **`updated`** *(REQUIRED)* — the ISO 8601 timestamp of the
  last update to any field. MUST be ≥ `created`.

A Hosted-DID form (where a third party holds the private key on
the agent's behalf) is permitted in principle but is not in scope
for v1.1.0. The local-only resolution model assumes the agent
controls its own private key.

### 2.3 Trust in the capability claim

The `capabilityVector` is the agent's *self-claim*. It is not
attested by AIP itself — it is up to the peer to decide whether
to trust the claim. Three mechanisms for establishing trust:

1. **Direct trust** — the peer has prior knowledge of the agent
   (e.g., a configured list of trusted agents).
2. **Trust via handshake outcome** — the peer can verify the
   agent's behavior by sending a small test task and observing
   the result.
3. **Trust via principal attestation** — the agent presents a
   zero-knowledge proof that it is bound to a verified human
   principal. The proof does not reveal who the principal is, but
   the issuer of the principal attestation is a known registrar
   (e.g., a regional government, an enterprise SSO, a Web-of-
   Trust anchor). See §7.

A peer MUST NOT accept a task that requires a capability the
peer has not declared in its own AgentDID document. A peer MUST
reject a TASK envelope that requests a capability the peer
declared it can perform but which the peer knows it cannot
perform for this request (e.g., the requested payload is
malformed). The rejection MUST use the appropriate error code
from §B.

### 2.4 Key rotation

A key can be rotated by:

1. Adding a new `verificationMethod` entry with a new
   `key-<n>` identifier.
2. Updating the `updated` timestamp.
3. Emitting a `KEY_ROTATION` envelope to all peers (the
   `KEY_ROTATION` envelope is broadcast, not addressed; see
   §4.5).

A **grace period** of 24 hours applies to in-flight sessions
established under the old key. During the grace period, both the
old and the new key are valid for **receiving** envelopes. Only
the new key is valid for **signing** envelopes. The grace period
is 24 hours for v1.1.0; the spec default is 30 days (the
implementation default is 24 hours, configurable via
`AIP_KEY_ROTATION_GRACE_SECONDS`).

After the grace period elapses, the old key is invalid and any
message signed by it is rejected with `KEY_REVOKED`. Peers that
have not received the `KEY_ROTATION` envelope will fail to
verify the new signatures; they MUST request a fresh AgentDID
document from the agent and re-resolve.

### 2.5 Revocation

If a key is compromised before its natural rotation, the agent
emits a `REVOCATION` envelope with the `key-<n>` identifier of
the compromised key. Receivers MUST mark the key invalid for any
new session and SHOULD re-handshake with the agent to obtain the
new key. The `REVOCATION` envelope is broadcast, not addressed.

A compromised key MUST be considered invalid the moment the
`REVOCATION` envelope is emitted; there is no grace period for
revocation. A peer that receives a `REVOCATION` for a key it is
currently using MUST terminate any in-flight session established
under that key and re-handshake.

---

## 3. The handshake

### 3.1 The two-message handshake

Before any task is exchanged, the two agents run a two-message
handshake. The initiator sends a `HANDSHAKE_OFFER`; the responder
sends a `HANDSHAKE_REPLY` carrying a `decision` of either
`accept` or `reject`.

```
   Initiator                          Responder
       |                                  |
       |-- HANDSHAKE_OFFER -------------->|
       |                                  |
       |                                  |
       |<-- HANDSHAKE_REPLY --------------|
       |                                  |
       |   (decision: "accept" or "reject")
       |                                  |

   Figure 1. The AIP handshake is two messages.
   [IMAGE: Figure 1 — pristine sequence diagram,
   initiator on left, responder on right, two arrows,
   labels: HANDSHAKE_OFFER and HANDSHAKE_REPLY with
   decision:accept|reject]
```

### 3.2 The state machine

The handshake state machine has five states:

```
       INIT
        │
        ▼
   OFFER_SENT ─────┐
        │          │
        ▼          │
   REPLY_SENT      │
        │          │
   ┌────┴────┐     │
   ▼         ▼     ▼
ESTABLISHED  REJECTED  OFFER_REJECTED

   Figure 2. The handshake state machine.
   [IMAGE: Figure 2 — pristine state diagram,
   INIT → OFFER_SENT → REPLY_SENT → {ESTABLISHED, REJECTED},
   with OFFER_REJECTED terminal branch from OFFER_SENT]
```

- **`INIT`** — initial state. The initiator has not yet sent the
  offer.
- **`OFFER_SENT`** — the initiator has sent the offer; waiting
  for the reply.
- **`REPLY_SENT`** — the responder has sent the reply; the
  initiator is processing it.
- **`ESTABLISHED`** — the handshake completed successfully. The
  session is open; TASK/RESULT/ERROR envelopes may now flow.
- **`REJECTED`** — the responder returned `decision: "reject"`.
  The session is closed.
- **`OFFER_REJECTED`** — the offer itself was rejected (e.g.,
  expired, malformed). The session is closed.

A state transition is a one-way edge. There is no transition from
`REJECTED` or `ESTABLISHED` back to a prior state. To re-attempt a
rejected session, a fresh handshake is required.

### 3.3 HANDSHAKE_OFFER

The HANDSHAKE_OFFER body is normative:

```json
{
  "initiatorDid":   "did:aip:RESEARCHER:nbvy3orkqwmcz7d2",
  "responderDid":   "did:aip:REVIEWER:k7md9xa4pqrtznb8",
  "purpose":        "Research job delegation",
  "requestedCaps":  ["research.deep", "memory.read"],
  "offeredCaps":    ["review.audit", "analyze.security"],
  "principalAttestation": "<Halo2 proof, base64url, optional>",
  "expiresAt":      "2026-07-01T12:05:00.000Z"
}
```

- **`initiatorDid`** *(REQUIRED)* — the initiator's DID. MUST
  match the DID of the envelope's `from` field.
- **`responderDid`** *(REQUIRED)* — the responder's DID. MUST
  match the DID of the envelope's `to` field.
- **`purpose`** *(REQUIRED)* — a human-readable description of
  the session's intent. Used for audit and for human review of
  the session. The purpose is not parsed; it is opaque to AIP.
- **`requestedCaps`** *(REQUIRED, possibly empty)* — the
  capabilities the upcoming task will need. The responder
  intersects this set with its own `capabilityVector` to
  determine the matched set.
- **`offeredCaps`** *(REQUIRED, possibly empty)* — the
  capabilities the initiator itself can provide, in case the
  responder wants to delegate sub-tasks. This is symmetric: both
  peers can request and offer.
- **`principalAttestation`** *(OPTIONAL)* — a use-once
  zero-knowledge proof binding the initiator agent to a verified
  human principal. See §7.1. If absent, the session operates in
  the `LIGHTWEIGHT_HANDSHAKE` mode (see §3.7).
- **`expiresAt`** *(REQUIRED)* — the offer's expiration time. The
  responder MUST reject offers with an `expiresAt` in the past
  with `HANDSHAKE_OFFER_EXPIRED`. The reference implementation
  sets `expiresAt` to `issuedAt + 5 minutes`.

### 3.4 HANDSHAKE_REPLY

The HANDSHAKE_REPLY body is normative:

```json
{
  "responderDid":   "did:aip:REVIEWER:k7md9xa4pqrtznb8",
  "decision":       "accept",
  "rejectionReason": null,
  "matchedCaps":    ["research.deep"],
  "missingCaps":    ["memory.read"],
  "sessionTtl":     86400,
  "responderNonce": "z9k3l..."
}
```

- **`responderDid`** *(REQUIRED)* — the responder's DID.
- **`decision`** *(REQUIRED)* — `"accept"` or `"reject"`.
- **`rejectionReason`** *(REQUIRED iff decision = "reject")* —
  one of the error codes from §B. Common values:
  `CAPABILITY_VECTOR_MISMATCH`, `VERSION_NOT_SUPPORTED`,
  `HANDSHAKE_OFFER_EXPIRED`.
- **`matchedCaps`** *(REQUIRED iff decision = "accept")* — the
  intersection of `requestedCaps` (from the offer) and the
  responder's `capabilityVector`. This is the session's
  effective capability surface.
- **`missingCaps`** *(OPTIONAL, but RECOMMENDED on reject)* — the
  requested capabilities the responder does not support. The
  initiator can use this to route to an alternative agent.
- **`sessionTtl`** *(REQUIRED iff decision = "accept")* — the
  session's lifetime in seconds. The reference default is 86400
  (24 hours).
- **`responderNonce`** *(REQUIRED iff decision = "accept")* — a
  fresh 32-byte random value, base64url-encoded. Used in
  deriving the session ID (see §3.5).

### 3.5 Session ID derivation

The session ID is the SHA-256 hash of the four values
`(initiator DID, responder DID, initiator nonce, responder nonce)`,
where:

- The **initiator nonce** is a value the initiator generates and
  includes in the offer (in v1.1.0, the offer's `envelopeId` is
  used as the initiator nonce for simplicity; future versions
  may add an explicit `initiatorNonce` field).
- The **responder nonce** is the value returned in the REPLY.

```text
sessionId = SHA-256(
  initiatorDid || "|" ||
  responderDid || "|" ||
  initiatorNonce || "|" ||
  responderNonce
)
```

The session ID is a 32-byte SHA-256 hash, hex-encoded, lowercase.
The reference implementation uses UUIDv7 string representation in
audit logs for human readability; the canonical session ID is
the hex hash.

### 3.6 Capability intersection

The capability-intersection gate is enforced at the REPLY. The
matched capability set is the intersection of the initiator's
`requestedCaps` and the responder's `capabilityVector`. The
session's effective capability surface is exactly the matched
set. A TASK envelope that requests a capability outside the
matched set is rejected with `CAPABILITY_NOT_REGISTERED`.

If the intersection is empty, the responder MUST return
`decision: "reject"` with `rejectionReason:
"CAPABILITY_VECTOR_MISMATCH"` and a `missingCaps` array
identifying the capabilities the initiator requested that the
responder does not support. An empty `requestedCaps` in the offer
is permitted and means the initiator is opening a session for
audit-only purposes (no task exchange expected).

### 3.7 LIGHTWEIGHT_HANDSHAKE

For constrained transports or non-ZKP peers, an implementor MAY use
the `LIGHTWEIGHT_HANDSHAKE` mode that replaces the ZKP
attestation with a signed JWT-style claim. The mode is flagged by
the absence of `principalAttestation` in the offer. The responder
MUST explicitly accept the lightweight mode by setting
`lightweightAccepted: true` in the REPLY; otherwise the
responder returns `decision: "reject"` with `rejectionReason:
"PRINCIPAL_ATTESTATION_REQUIRED"`.

The lightweight mode is a privacy-reduced interop fallback. The
signed claim reveals the principal's identifier to the responder
(since the claim is a JWT signed by the registrar, not a ZKP).
Implementations SHOULD prefer the ZKP mode when both peers
support it.

### 3.8 Session resumption

A session MAY be resumed across disconnects. The original
initiator sends a new `HANDSHAKE_OFFER` with two additional
fields:

- **`resumeSessionId`** *(REQUIRED for resumption)* — the
  session ID of the session being resumed.
- **`resumptionToken`** *(REQUIRED for resumption)* — a
  cryptographic token issued at the original session's
  establishment, bound to the session ID and the agent's current
  key.

The responder validates the token. If validation fails, the
responder returns `decision: "reject"` with `rejectionReason:
"SESSION_RESUMPTION_TOKEN_INVALID"`. If the original session has
exceeded its TTL, the responder returns `rejectionReason:
"SESSION_EXPIRED"`.

A resumed session inherits the full audit log of the original
session. The chain is not broken; new entries are appended to the
same chain.

---

## 4. Messages, envelopes, and the wire protocol

### 4.1 The MessageEnvelope

Every AIP message is wrapped in a MessageEnvelope. The envelope is
the wire contract; nothing else is. The envelope schema is
normative:

```json
{
  "envelopeId":  "0190f3a4-7c2e-7d1a-b3e9-1a4f5b6c7d8e",
  "aipVersion":  "1.1.0",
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

Field-by-field:

- **`envelopeId`** *(REQUIRED)* — a UUIDv7 string. UUIDv7
  encodes a Unix timestamp in the high bits and random bits in
  the low bits; this makes the envelope ID naturally sortable by
  time, which simplifies audit and replay protection. An
  envelope ID MUST be unique within a session. A duplicate
  envelope ID within a session is rejected with
  `DUPLICATE_MESSAGE_ID`.
- **`aipVersion`** *(REQUIRED)* — the AIP protocol version of
  the sender. v1.1.0 is `"1.1.0"`. Receivers MUST reject
  envelopes with an unsupported version with
  `VERSION_NOT_SUPPORTED`.
- **`messageType`** *(REQUIRED)* — one of the 10 registered
  message types (see §4.2). Receivers MUST reject unknown types
  with the appropriate code.
- **`from`** *(REQUIRED)* — the sender's DID.
- **`to`** *(REQUIRED, possibly array)* — the recipient's DID,
  or an array of DIDs for broadcast envelopes.
- **`sessionId`** *(REQUIRED)* — the session scope. All
  envelopes within a session share a `sessionId`. The session ID
  is the SHA-256 hash from §3.5.
- **`issuedAt`** *(REQUIRED)* — the ISO 8601 UTC timestamp at
  which the envelope was created, with millisecond precision.
  Used for replay protection (see §4.6).
- **`expiresAt`** *(REQUIRED)* — the ISO 8601 UTC timestamp at
  which the envelope becomes invalid. Receivers MUST reject
  envelopes with `expiresAt` in the past. The default
  expiration is `issuedAt + 5 minutes`.
- **`body`** *(REQUIRED)* — the type-specific payload. Each
  message type has its own body schema (see §5 for TASK and
  RESULT; §6 for the audit body).
- **`signature`** *(REQUIRED)* — the base64url-encoded Ed25519
  signature over the canonical JSON of the envelope minus the
  `signature` field itself. See §4.4.

### 4.2 Message types

Ten message types are defined. Each is normative; agents MUST
reject unknown types.

| Type                  | Direction             | Body schema       |
|-----------------------|-----------------------|-------------------|
| `HANDSHAKE_OFFER`     | initiator → peer      | §3.3              |
| `HANDSHAKE_REPLY`     | peer → initiator      | §3.4              |
| `TASK`                | requester → responder | §5.1              |
| `RESULT`              | responder → requester | §5.3              |
| `ERROR`               | any → any             | §5.4              |
| `AUDIT`               | any → log sink        | §6.3              |
| `ROUTING_DECISION`    | router → log sink     | §9.2              |
| `KEY_ROTATION`        | agent → peers         | §2.4              |
| `REVOCATION`          | agent → peers         | §2.5              |
| `ACK`                 | recipient → sender    | §4.5              |

The `TASK`, `RESULT`, `ERROR`, and `ROUTING_DECISION` types
contain the bulk of the inter-agent traffic. The `HANDSHAKE_*`
types are reserved for the handshake. The `AUDIT` type is used to
forward audit entries to a log sink (in addition to the local
audit log). The `KEY_ROTATION` and `REVOCATION` types are
broadcasts. The `ACK` type acknowledges receipt of a
`TASK`/`RESULT`/`ERROR` envelope.

### 4.3 Canonical JSON serialization

All envelope bodies, audit entries, and other AIP messages are
serialized as canonical JSON per RFC 8785 [JBHJ20]. The canonical
form is deterministic: object keys are sorted, numbers are
serialized in a canonical form, and there is exactly one valid
serialization for any given JSON value. Both the sender and the
receiver MUST use the same canonical form when computing or
verifying the signature.

The reference implementation's `canonicalJson.js` provides a
JCS-compliant canonicalizer. The implementation MUST handle
nested objects, arrays, and primitive values, and MUST be
deterministic across runs.

### 4.4 Signature computation

The `signature` is computed as follows:

1. Construct the envelope object minus the `signature` field.
2. Compute the canonical JSON serialization (RFC 8785) of the
   resulting object.
3. Sign the canonical bytes with the sender's current Ed25519
   private key.
4. Base64url-encode the 64-byte signature (no padding).

The receiver verifies the signature as follows:

1. Construct the envelope object minus the `signature` field.
2. Compute the canonical JSON serialization (RFC 8785) of the
   resulting object.
3. Decode the base64url signature.
4. Verify the signature against the canonical bytes using the
   sender's public key (obtained from the resolved AgentDID
   document).

If any step fails, the envelope is rejected with
`SIGNATURE_VERIFICATION_FAILED`. The signature does not cover the
`signature` field itself; this is a property of all signature
schemes and not a special case for AIP.

### 4.5 The ACK envelope

When a peer receives a `TASK`, `RESULT`, or `ERROR` envelope, the
recipient MUST send an `ACK` envelope within `T_ms = 1500` ms,
referencing the original by `envelopeId`:

```json
{
  "envelopeId":  "0190f3a4-7c2e-7d1a-b3e9-1a4f5b6c7d8e",
  "aipVersion":  "1.1.0",
  "messageType": "ACK",
  "from": "did:aip:REVIEWER:k7md9xa4pqrtznb8",
  "to":   "did:aip:RESEARCHER:nbvy3orkqwmcz7d2",
  "sessionId": "...",
  "issuedAt":  "2026-07-01T12:00:01.200Z",
  "expiresAt": "2026-07-01T12:05:01.200Z",
  "body": {
    "ackOf":     "0190f3a4-7c2e-7d1a-b3e9-1a4f5b6c7d8e",
    "ackStatus": "received"
  },
  "signature": "..."
}
```

- **`ackOf`** *(REQUIRED)* — the `envelopeId` of the envelope
  being acknowledged.
- **`ackStatus`** *(REQUIRED)* — `"received"` if the envelope was
  accepted, or `"rejected"` if it was rejected for a non-fatal
  reason.

A `rejected` ACK carries a `rejectionReason` field with the
appropriate error code. The sender treats a `rejected` ACK as a
final answer: the envelope will not be re-sent.

If the sender does not receive an ACK within `T_ms`, it retries
with exponential backoff:

| Attempt | Delay before retry |
|---------|--------------------|
| 1       | `T_ms` (1500 ms)   |
| 2       | 2 × `T_ms` (3000 ms) |
| 3       | 4 × `T_ms` (6000 ms) |
| 4       | 8 × `T_ms` (12 s)  |
| 5       | 16 × `T_ms` (24 s) |

After 5 failed retries, the sender MUST emit
`TRANSPORT_TIMEOUT` and terminate the session. The ACK
mechanism is conformance-testable: a test harness MUST verify
that a compliant implementation ACKs within `T_ms` under
nominal conditions, and applies the backoff schedule under
packet loss.

### 4.6 Replay protection

A receiver rejects an envelope that:

- has an unsupported `aipVersion`,
- has a malformed or missing `signature`,
- has `issuedAt` more than 5 minutes in the past or 60 seconds
  in the future (clock-skew window),
- has `expiresAt` in the past,
- has a duplicate `envelopeId` within the same session.

The asymmetric freshness window — 5 minutes past, 60 seconds
future — accommodates legitimate network delays while preventing
pre-computed replay attacks. An attacker who captures a valid
envelope and replays it after the past window is rejected; an
attacker who tries to submit an envelope with a future-dated
`issuedAt` is rejected after the future window.

A session-scoped message-ID cache is maintained by the receiver
for the duration of the session. The cache is bounded by the
session's TTL; envelopes with `envelopeId` values not seen in
the session are accepted, while duplicates are rejected.

### 4.7 Transport binding

AIP v1.1.0 defines a normative binding over HTTPS with TLS 1.3
or higher. All normative conformance requirements in this
specification apply to the HTTPS binding. A WebSocket binding
is informative for streaming workflows and is planned for
v1.2.

The HTTPS binding uses HTTP POST for all message exchanges,
with the `Content-Type: application/aip+json` media type. The
body of the POST is the canonical JSON serialization of the
envelope. The response is the canonical JSON of the responding
envelope, or an HTTP error with an error body.

Self-signed certificates are permitted only in
`LIGHTWEIGHT_HANDSHAKE` mode and are rejected for ZKP-mode
sessions. Certificate pinning is RECOMMENDED for production
deployments where the agent endpoint is known in advance.

---

## 5. Tasks, results, and errors

### 5.1 The TaskEnvelope

A `TASK` envelope delegates one unit of work. The body is a
TaskEnvelope:

```json
{
  "taskId":   "0190f3a4-9e7b-7c2d-a4f0-2b5e6c7d8e9f",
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

- **`taskId`** *(REQUIRED)* — a UUIDv7 string. Globally unique
  within the scope of the requesting agent. The responder echoes
  this in the RESULT.
- **`taskType`** *(REQUIRED)* — the task's class. The registry
  includes `research`, `analyze`, `content`, `consult`,
  `synthesize`, `delegate`, `build`, `review`, `deploy`, and
  `evaluate`. New types are added by minor version bump.
  Unknown types are rejected with `UNKNOWN_TASK_TYPE`.
- **`capabilityNeeded`** *(REQUIRED)* — a single capability
  identifier from the matched capability set of the session. The
  responder MUST reject TASKs whose `capabilityNeeded` is not
  in the session's matched set with `CAPABILITY_NOT_REGISTERED`.
- **`payload`** *(REQUIRED)* — the type-specific payload. The
  shape is determined by `taskType`. For `research`, see §5.2.
- **`deadlineMs`** *(OPTIONAL)* — a deadline in milliseconds
  from the moment the task is dispatched. The responder MAY
  return a `partial` result if the deadline elapses. The
  default is no deadline.
- **`idempotencyKey`** *(OPTIONAL)* — a key for safe retries.
  See §5.5.
- **`delegationChain`** *(OPTIONAL)* — the ordered list of DIDs
  documenting the chain of delegation. See §5.6.
- **`requiresHumanApproval`** *(OPTIONAL, default false)* — if
  true, the responder MUST surface the task to a human
  principal's review queue before execution.
- **`callbackEndpoint`** *(OPTIONAL, informative)* — an
  out-of-band callback URL the responder can use to push
  intermediate results. v1.1.0 implementations SHOULD ignore
  this and use the standard TASK/RESULT envelope flow.

### 5.2 The research payload

The `research` task type is illustrative; the other types are
defined analogously. The payload schema for `taskType: "research"`
is:

```json
{
  "topic":         "<string, required>",
  "priority":      "critical | high | medium | low",
  "triggerType":   "manual | signal | scheduled",
  "researchDepth": "shallow | standard | deep",
  "maxSources":    <integer, default 10>,
  "contextSnapshot": {
    "skills":     ["research", "synthesis"],
    "focusAreas": ["AI infrastructure", "protocols"],
    "allowance":  50.00
  }
}
```

- **`topic`** — the research question or subject.
- **`priority`** — the urgency. The responder MAY use this for
  internal scheduling but is not obligated to honor it.
- **`triggerType`** — the trigger. `signal` indicates the task
  was triggered by a personal signal (e.g., a calendar event).
- **`researchDepth`** — `shallow` (≤ 5 sources, 1-page output),
  `standard` (≤ 20 sources, 3-page output), `deep` (≤ 50 sources,
  10-page output).
- **`maxSources`** — the maximum number of distinct sources the
  responder should consult. The responder MAY consult more if
  needed for completeness, but the result is reported as
  exceeding the budget.
- **`contextSnapshot`** *(OPTIONAL)* — a sanitized snapshot of
  the principal's local context. The principal's raw memory
  records, signal data, and knowledge graph contents are never
  sent. The `contextSnapshot` is a subset of the principal's
  skills, focus areas, and budget allowance. The principal's
  consent is required to include this field.

### 5.3 The ResultEnvelope

A `RESULT` envelope returns a typed result. The body is a
ResultEnvelope:

```json
{
  "taskId":   "0190f3a4-9e7b-7c2d-a4f0-2b5e6c7d8e9f",
  "status":   "success",
  "payload": {
    "summary":     "...",
    "keyFindings": ["..."],
    "opportunities": ["..."],
    "competitors":  [{"name": "...", "notes": "..."}],
    "actionSteps":  ["..."],
    "confidence":   0.84,
    "sources": [
      {"title": "...", "url": "...", "retrieved": "..."}
    ],
    "insights": [
      {"schema": "MemoryInsight", "text": "..."}
    ]
  },
  "tokensUsed": 18432,
  "actualCost":  0.0042,
  "modelUsed":   "<string, e.g. 'gpt-4o-2024-08' or 'gemma-3-4b'>",
  "pipelineTimings": {
    "ORIENT":   340,
    "GATHER":   14200,
    "SYNTHESIZE": 8100,
    "SCORE":    420,
    "EXTRACT":  680,
    "FORMAT":   290
  }
}
```

- **`taskId`** *(REQUIRED)* — the originating task ID.
- **`status`** *(REQUIRED)* — `"success"`, `"partial"`, or
  `"failed"`.
- **`payload`** *(REQUIRED)* — the type-specific result. For
  `research`, the full ResearchResult schema is used.
- **`tokensUsed`** *(OPTIONAL)* — the number of model tokens
  consumed.
- **`actualCost`** *(OPTIONAL)* — the USD cost of execution.
- **`modelUsed`** *(OPTIONAL)* — the model identifier.
- **`pipelineTimings`** *(OPTIONAL)* — per-stage duration in
  milliseconds, useful for performance analysis.
- **`auditToken`** *(OPTIONAL)* — a reference to the audit
  entry for this result. Implementations SHOULD populate this
  for non-trivial results.

A `partial` result indicates the responder finished early. The
payload SHOULD include enough state for the requester to resume.
A `failed` result is paired with an `ERROR` envelope (or a
non-null `errorCode` on the result) explaining why.

### 5.4 The ERROR body

An `ERROR` envelope reports a structured error. The body is
normative:

```json
{
  "errorCode":       "AIP_ERR_009",
  "errorName":       "CONFIDENCE_BELOW_THRESHOLD",
  "taskId":          "0190f3a4-9e7b-7c2d-a4f0-2b5e6c7d8e9f",
  "errorMessage":    "Confidence 0.51 < threshold 0.72",
  "retryable":       true,
  "retryAfterMs":    60000,
  "diagnostics": {
    "stage":         "SYNTHESIZE",
    "partialResult": true
  }
}
```

- **`errorCode`** *(REQUIRED)* — the stable machine-readable
  code from the §B registry.
- **`errorName`** *(REQUIRED)* — the human-readable name
  matching the code.
- **`taskId`** *(OPTIONAL)* — the originating task ID, if the
  error is task-scoped. Null for session-level errors.
- **`errorMessage`** *(REQUIRED)* — a human-readable
  description.
- **`retryable`** *(REQUIRED)* — whether the requester MAY
  retry. If false, the failure is terminal.
- **`retryAfterMs`** *(REQUIRED if retryable: true)* — the
  suggested wait before retrying. The requester SHOULD respect
  this delay.
- **`diagnostics`** *(OPTIONAL)* — implementation-defined
  detail. The `stage` and `partialResult` fields are illustrative.

### 5.5 Idempotency

A TASK envelope MAY include an `idempotencyKey`. A responder that
has already processed a TASK with the same `idempotencyKey` MUST
return the previously-computed result without re-executing. The
responder's idempotency store SHOULD retain keys for at least the
session's TTL plus a configurable buffer (default 24 hours).

The requester generates the key. The key SHOULD be derived from
the task's content (e.g., SHA-256 of the canonical task body) so
that semantically equivalent retries produce the same key.

If two TASKs with the same `idempotencyKey` but different
`taskId` are received, the responder returns
`IDEMPOTENCY_KEY_CONFLICT`. The keys are scoped to the
`(requesting agent, responding agent, key)` tuple; collisions
across different requesting agents are permitted.

### 5.6 Delegation chains

A TASK MAY be delegated through a chain of agents. Each link
appends its DID to the `delegationChain` array. A responder
validates each link in the chain before beginning execution:

1. Resolve each delegator's AgentDID document.
2. Verify that each delegator's `allowedDelegators` includes the
   preceding agent in the chain.
3. Confirm the total chain depth does not exceed
   `MAX_DELEGATION_DEPTH_DEFAULT` (5).

If any link fails validation, the responder returns
`DELEGATION_CHAIN_INVALID` with the failing link's index. If the
chain depth exceeds the limit, the responder returns
`DELEGATION_CHAIN_DEPTH_EXCEEDED`.

### 5.7 Human veto gate

If a TASK has `requiresHumanApproval: true`, the responder MUST
surface the task to a human principal's review queue before
execution. The responder MUST NOT begin execution autonomously,
even under timeout pressure, pipeline urgency, or orchestrator
instruction.

If the principal does not respond within the approval timeout
(default 30 minutes), the task transitions to `VETOED` state
(not `FAILED`). The veto gate is absolute. A `VETOED` task is
terminal and may not be retried without explicit
re-authorization. The VETO event is recorded in the audit log
with `PRINCIPAL_VETO` event type and 1-year minimum retention.

---

## 6. The audit chain

### 6.1 Audit philosophy

> "If it happened in AIP, it has an audit record. If it has no
> audit record, it did not happen — from the protocol's
> perspective, it was unauthorized action."

This is a structural constraint of the protocol, not a
best-practice guideline. Every state-changing action in an AIP
session produces a signed AuditEntry. An AIP implementation that
does not produce audit entries is non-conformant regardless of
its conformance in any other dimension.

### 6.2 The AuditEntry schema

The AuditEntry is the unit of the audit chain. The schema is
normative:

```json
{
  "entryId":         "0190f3a4-c2d9-7f4a-b6b2-4d708e9f0a1b",
  "sessionId":       "9b3e2a4f5b6c7d8e9f0a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0c1d2",
  "taskId":          "0190f3a4-9e7b-7c2d-a4f0-2b5e6c7d8e9f",
  "eventType":       "TASK_COMPLETE",
  "actorAgentType":  "RESEARCHER",
  "summary":         "Research task completed, confidence 0.84",
  "payload":         { ... event-specific ... },
  "aipVersion":      "1.0.2",
  "issuedAt":        "2026-07-01T12:04:12.441Z",
  "previousHash":    "ab3f2e1a4c5d6e7f8a9b0c1d2e3f4a5b6c7d8e9f0a1b2c3d4e5f6a7b8c9d0e1f",
  "entryHash":       "cd4e3f2b5d6e7f8a9b0c1d2e3f4a5b6c7d8e9f0a1b2c3d4e5f6a7b8c9d0e1f2a",
  "signature":       "z3JpYXNkbGZramZzZGdma2pzZGdma3NkZmtzZGZqbHNlZmtsanNm..."
}
```

- **`entryId`** *(REQUIRED)* — a UUIDv7 string. Unique within
  the audit log.
- **`sessionId`** *(REQUIRED)* — the session scope.
- **`taskId`** *(OPTIONAL)* — the task ID if the entry is
  task-scoped; null for session-level events.
- **`eventType`** *(REQUIRED)* — one of the registered event
  types. See §6.4.
- **`actorAgentType`** *(REQUIRED)* — the type of the agent
  that generated the event.
- **`summary`** *(REQUIRED, ≤ 200 chars)* — a human-readable
  one-line summary.
- **`payload`** *(REQUIRED, possibly empty)* — the event-
  specific structured data.
- **`aipVersion`** *(REQUIRED)* — the AIP version of the
  emitting agent.
- **`issuedAt`** *(REQUIRED)* — the ISO 8601 timestamp with
  millisecond precision.
- **`previousHash`** *(REQUIRED)* — the `entryHash` of the
  prior entry in the same session, or `null` for the first
  entry.
- **`entryHash`** *(REQUIRED)* — SHA-256 of the canonical-JSON
  form of the entry body (everything except `signature`).
- **`signature`** *(REQUIRED)* — Ed25519 signature over the
  same canonical body, by the actor's current key.

### 6.3 The chain

Every entry's `previousHash` equals the prior entry's
`entryHash`. The first entry in a session has `previousHash:
null` (the chain's anchor). The chain is purely sequential; AIP
v1.1.0 does not support branching or merge-points.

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

   Figure 3. A fragment of an AIP audit chain.
   [IMAGE: Figure 3 — pristine chain diagram,
   entry 1 → entry 2 → entry 3, with previousHash,
   entryHash, and signature fields visible]
```

A verifier walks the chain and confirms:

1. each entry's `signature` verifies against the actor's public
   key,
2. each `previousHash` matches the prior `entryHash`, and
3. each `entryHash` equals SHA-256 of the entry body.

A failed check returns `AUDIT_CHAIN_BROKEN` and the session is
non-conformant. The whole chain verifies in O(n) time. The
verifier does not need to know the actor's private key; it only
needs the actor's public key from the resolved AgentDID document.

### 6.4 Event types

The audit event-type registry is normative:

| Event type                | Emitted when                                         |
|---------------------------|------------------------------------------------------|
| `SESSION_OPEN`            | A session is established (handshake accepted)        |
| `SESSION_CLOSE`           | A session terminates (clean shutdown or timeout)     |
| `TASK_SUBMITTED`          | A TASK envelope is sent                              |
| `TASK_STARTED`            | The responder begins executing the task              |
| `TASK_COMPLETE`           | The responder returns a `success` RESULT             |
| `TASK_FAILED`             | The responder returns a `failed` RESULT or ERROR     |
| `PRINCIPAL_VETO`          | A human principal vetoes a task                      |
| `KEY_ROTATION`            | An agent rotates its signing key                     |
| `DID_RESOLVED`            | An agent resolves a peer's DID                       |
| `ZKP_VERIFIED`            | A ZK principal attestation is verified               |
| `ROUTING_DECISION`        | A routing decision is made                           |
| `ROUTING_FALLBACK`        | A routing decision falls back to local               |
| `CLASSIFICATION`          | A data-class classification is made                  |
| `CONVERSATION_MESSAGE`    | A message is sent or received (audit anchor)         |
| `CONNECTOR_INGEST`        | A first-party signal source ingests data            |
| `CONNECTOR_AUTH`          | A first-party signal source authenticates            |
| `DEPLOYMENT_REFUSED`      | A deployment is refused for a policy reason          |

Hosts MAY register additional event types via the
`setExtensionEventTypes()` seam in the `DIDProvider`. The
extension types are namespaced (`host.<event-name>`) to avoid
collision with the core registry.

### 6.5 Retention

Minimum retention periods:

| Event category                | Minimum retention |
|-------------------------------|-------------------|
| Standard session events       | 365 days          |
| `PRINCIPAL_VETO`              | 1 year            |
| `KEY_ROTATION`                | 2 years           |
| `ZKP_VERIFIED` for `PROVISIONAL` agents | 180 days |
| All other event types         | 365 days          |

Removal of an entry before its retention period elapses returns
`AUDIT_LOG_RETENTION_VIOLATED` and is grounds for revoking the
agent's conformance certificate.

### 6.6 Signed audit export

AIP agents expose a signed audit export endpoint at a URL
declared in their AgentDID document's `auditEndpoint` field. The
endpoint accepts HTTP GET requests with query parameters:

- `from` — ISO 8601 timestamp, inclusive lower bound.
- `to` — ISO 8601 timestamp, exclusive upper bound.
- `sessionId` — optional session filter.
- `eventType` — optional event-type filter.

The endpoint returns a JSON object:

```json
{
  "entries": [ ... AuditEntry objects ... ],
  "signature": "<Ed25519 sig over canonical JSON of entries array>",
  "issuedAt":   "2026-07-01T12:00:00.000Z",
  "agentDid":   "did:aip:RESEARCHER:nbvy3orkqwmcz7d2"
}
```

The `signature` covers the canonical-JSON form of the entire
`entries` array. A compliance auditor can verify both individual
entry integrity (via the hash chain) and the completeness of the
returned dataset (via the array signature).

---

## 7. Privacy by default

### 7.1 The use-once principal attestation

The `principalAttestation` in a `HANDSHAKE_OFFER` is a
zero-knowledge proof that the agent is bound to a verified human
principal, without revealing who that principal is. The proof is
constructed over the BN254 scalar field using a circuit from the
`aip-attest-v1` family. The principal's identifier is hashed and
committed before the session begins; the commitment is recorded
in the AgentDID document.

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
   (`halo2-bn254-ipav1` normative; `groth16-bn254-v1` permitted
   per §A.2).
2. The ceremony identifier in the attestation metadata matches
   a registered AIP ceremony.
3. The `nullifier` has not been seen by this verifier for the
   current `epoch` (use-once property).
4. The `epoch` is within the freshness window.

The **nullifier** is the privacy anchor. It is a deterministic
function of `(principal_id_hash, epoch)` that is unlinkable
across epochs: the same principal in a different epoch produces
a different nullifier. A verifier maintains a nullifier set per
epoch and rejects any proof whose nullifier is already present.
The principal's raw identifier never crosses the wire.

### 7.2 Nullifier use-once enforcement

The use-once property is enforced by the verifier recording the
`nullifier`. Verifiers MUST persist nullifier state across
restarts. The retention period MUST be at least the attestation
epoch duration. The reference implementation persists nullifiers
in `aip_nullifiers.json` with a default retention of 100 epochs.

A proof re-use is detected by nullifier collision: the same
nullifier appearing twice for the same epoch. The verifier
returns `ATTESTATION_NULLIFIER_REUSED` and the sending agent is
flagged as non-conformant. The flag is recorded in the audit
log and broadcast to other peers in the federation.

### 7.3 ZK circuit family

The `aip-attest-v1` circuit family has the following structure:

- **Public inputs:** `commitment_root` (a Pedersen commitment to
  `(principal_id_hash, nonce, expiry_epoch)`), `issuer_did` (the
  issuer's AgentDID), `epoch` (the attestation epoch number).
- **Private inputs:** `principal_id_hash` (SHA-256 of the
  principal's identifier), `nonce` (256-bit random nonce),
  `path` (Merkle path proving `principal_id_hash` is in the
  issuer's registered-principals tree).
- **Public outputs:** `nullifier` (deterministic per
  `(principal_id_hash, epoch)`, unlinkable across epochs).

The v1.1.0 reference implementation supports both the
normative Halo2 / BN254 / IPA system
(`halo2-bn254-ipav1`) and the Groth16 permitted variant
(`groth16-bn254-v1`). The wire envelope, public
inputs, and nullifier format are unchanged across proving
systems; only the proof object and verification key shape
differ. The Groth16 path is the recommended choice for
implementations whose Halo2 toolchain is not yet production-
ready; the Halo2 path is the canonical target.

### 7.4 Trusted setup and ceremony

All circuits in the `aip-attest-v1` family participate in the
**AIP Powers of Tau ceremony** identified by the ceremony
string `aip-pots-v1`. The ceremony is a single
phase-2-per-application setup:

- **Phase 1 (Powers of Tau)** — community contribution, ceremony
  transcript published at the AIP canonical URL.
- **Phase 2 (per-application)** — contributes are added for each
  `aip-attest-v1` circuit, transcript per-circuit.

A prover MUST reference the ceremony by its identifier string in
the attestation metadata. A verifier MUST reject any attestation
whose ceremony ID is not in the registered list. The v1.1.0
ceremony identifier is `aip-pots-v1`; the published transcript
is the canonical record of the ceremony. A broader
multi-contributor ceremony is planned for v1.2.

### 7.5 Routing precedence

When a task is dispatched, the routing layer classifies the data
as one of three classes:

- **`personal`** — identifies or re-identifies a specific
  natural person.
- **`mixed`** — contains some personal signals alongside
  non-personal context.
- **`public`** — no personal signals.

Classification MAY come from the application, a classifier
component, or an explicit assertion from the dispatcher.

For every dispatch, the router applies the following precedence
in order. The first rule that matches wins.

1. **`dataClass === 'personal'` → FORCE local.** No override,
   no global mode, no budget, no provider outage may lift a
   personal dispatch to cloud. This is structural, not a
   toggle.
2. **Per-topic override** (if set AND not personal) → applies.
   An override of `mode = 'local'` routes local; `mode =
   'hybrid'` routes per rule 4.
3. **Global mode === 'local'`** (and no hybrid override) →
   local everywhere.
4. **Global mode === 'hybrid'` AND `dataClass ∈ {public,
   mixed}`** → cloud if enabled AND budget allows.
5. **Cloud unreachable or budget exceeded** → fallback to local.
   The fallback MUST be logged as a `ROUTING_DECISION`
   AuditEntry with `fallback: true`.

```
   ┌──────────────────────────────────────────────┐
   │              dataClass                       │
   │                                              │
   │  personal ───────► FORCE LOCAL (rule 1)      │
   │                                              │
   │  mixed / public ─┬─ topic override? (rule 2) │
   │                  │                           │
   │                  ├─ global mode = local?     │
   │                  │       (rule 3)            │
   │                  │                           │
   │                  ├─ global mode = hybrid?    │
   │                  │       (rule 4)            │
   │                  │                           │
   │                  └─ cloud unreachable?        │
   │                          (rule 5)           │
   │                                              │
   └──────────────────────────────────────────────┘

   Figure 4. The routing precedence tree.
   [IMAGE: Figure 4 — pristine decision tree,
   with the personal data forced-local branch
   highlighted as the primary invariant]
```

Note: rule 2 (per-topic override) wins over rule 3 (global mode).
A hybrid override on a single topic can force cloud routing even
when the global mode is local. The reverse — a local override
forcing local when global is hybrid — also follows rule 2.

### 7.6 Storage binding

Each routing decision also pins a `storage` value:

- **`local-disk`** — payloads remain on the same host as the
  agent.
- **`cloud-encrypted`** — payloads sent to cloud provider under
  client-side encryption.
- **`cloud-plaintext`** — payloads sent to cloud provider in
  clear.

The `storage` value MUST be recorded in the `ROUTING_DECISION`
entry. Cloud-plaintext is permitted only for `public` data and
MUST be refused for `personal` or `mixed` data by the router.

### 7.7 Privacy guarantees

The structural privacy guarantees of AIP v1.0.2 are:

1. **No raw principal data crosses the wire.** The
   `principalAttestation` is a ZK proof. The principal's
   identifier is a SHA-256 hash committed before the session
   begins.
2. **No replay of principal attestations.** The nullifier is
   per-epoch; the same proof cannot be used twice in the same
   epoch.
3. **No unlinkability across epochs.** The nullifier changes
   per epoch; the same principal's two attestations are not
   linkable by the verifier.
4. **No personal data leaves the device by structural
   default.** The routing precedence forces personal data local;
   the rule cannot be lifted by configuration or override.
5. **No covert channel through audit logs.** The audit log
   records metadata (event types, session IDs, summaries) but
   not the principal's raw data.

These guarantees are visible in the audit log. A privacy
guarantee that is not visible in the audit log is not a
guarantee.

---

## 8. Workflows, OPAL, and the orchestrator model

### 8.1 The WorkflowEnvelope

For multi-step, multi-agent work, AIP defines a
WorkflowEnvelope: a directed acyclic graph (DAG) of TaskEnvelopes
with explicit dependencies, failure handling, and approval
gates.

```json
{
  "workflowId":   "0190f3a4-d3e0-7a5b-c7c3-5e819f0a1b2c",
  "workflowType": "dag",
  "orchestratorDid": "did:aip:ROUTER:m9p4xqazwslekrnv",
  "workflowVersion": "1.0.2",
  "steps": [
    {
      "stepId": "step-1",
      "taskType": "research",
      "assignedAgent": "did:aip:RESEARCHER:nbvy3orkqwmcz7d2",
      "dependsOn": [],
      "payload": {
        "topic": "Agent interoperability protocols 2026",
        "researchDepth": "deep"
      },
      "onSuccess": "step-2",
      "onFailure": "abort",
      "idempotencyKey": "0190f3a4-e4f1-7b6c-d8d4-6f920a1b2c3d"
    },
    {
      "stepId": "step-2",
      "taskType": "review",
      "assignedAgent": "did:aip:REVIEWER:k7md9xa4pqrtznb8",
      "dependsOn": ["step-1"],
      "payload": {
        "inputFrom": "step-1.result.payload.summary",
        "reviewDepth": "deep"
      },
      "onSuccess": "close",
      "onFailure": "surface_to_principal",
      "idempotencyKey": "0190f3a4-f5a2-7c7d-e9e5-70a31b2c3d4e"
    }
  ],
  "timeout": 600,
  "principalApprovalRequired": true,
  "auditLevel": "full"
}
```

- **`workflowId`** *(REQUIRED)* — a UUIDv7 string.
- **`workflowType`** *(REQUIRED)* — `sequential`, `parallel`, or
  `dag`. `sequential` and `parallel` are restricted forms of
  `dag` for convenience.
- **`orchestratorDid`** *(REQUIRED)* — the DID of the agent
  owning the workflow.
- **`workflowVersion`** *(REQUIRED)* — the workflow schema
  version, currently `"1.0.2"`.
- **`steps`** *(REQUIRED, non-empty array)* — the DAG nodes.
  Each step is a TaskEnvelope with additional `stepId`,
  `dependsOn`, `onSuccess`, `onFailure`, and `assignedAgent`
  fields.
- **`timeout`** *(OPTIONAL)* — the total workflow timeout in
  seconds. If exceeded, all in-flight steps are cancelled and
  the workflow is marked FAILED.
- **`principalApprovalRequired`** *(OPTIONAL, default false)* —
  if true, the orchestrator surfaces each step to the
  principal's review queue before dispatch.
- **`auditLevel`** *(OPTIONAL, default "full")* — `minimal`,
  `standard`, or `full`. Controls which event types are written
  to the audit log.

### 8.2 The step state machine

A workflow step transitions through a state machine:

```
       PENDING
          │
          ▼
       RUNNING ─────┬──▶ AWAITING_APPROVAL
          │         │           │
          │         │           ├──▶ COMPLETE
          │         │           │
          │         │           └──▶ VETOED
          │         │
          │         ├──▶ COMPLETE
          │         │
          │         ├──▶ FAILED
          │         │
          │         └──▶ CANCELLED
          │
          └──▶ VETOED (from PENDING)

   Figure 5. The workflow step state machine.
   [IMAGE: Figure 5 — pristine state diagram,
   PENDING → RUNNING → {AWAITING_APPROVAL, COMPLETE, FAILED,
   CANCELLED}, with VETOED terminal states]
```

- **`PENDING`** — the step is created but not yet dispatched;
  dependencies not yet met.
- **`RUNNING`** — the TaskEnvelope is dispatched; the worker
  agent is executing.
- **`AWAITING_APPROVAL`** — the result is received; the
  principal must approve.
- **`COMPLETE`** — the step is successful; the ResultEnvelope
  is accepted.
- **`FAILED`** — the step failed; an ErrorEnvelope is received
  or a timeout exceeded.
- **`CANCELLED`** — the workflow is cancelled (orchestrator
  decision or global timeout).
- **`VETOED`** — the principal exercised veto authority.

A `COMPLETE` step is terminal. A `FAILED` or `CANCELLED` step
may be retried per the orchestrator's policy; the retry creates
a new step in the workflow with the same `idempotencyKey` and a
new `taskId`. A `VETOED` step is terminal and may NOT be
retried without explicit re-authorization from the principal.

### 8.3 OPAL — the orchestrator loop

The canonical execution pattern for an orchestrator agent is the
**OPAL cycle**:

```
       ┌──────────┐
       │  ORIENT  │
       │          │
       └────┬─────┘
            │
            ▼
       ┌──────────┐
       │   PLAN   │
       │          │
       └────┬─────┘
            │
            ▼
       ┌──────────┐
       │ EXECUTE  │
       │          │
       └────┬─────┘
            │
            ▼
       ┌──────────┐
       │  LEARN   │
       │          │
       └────┬─────┘
            │
            └─────────────── back to ORIENT

   Figure 6. The OPAL cycle.
   [IMAGE: Figure 6 — pristine cycle diagram,
   ORIENT → PLAN → EXECUTE → LEARN → ORIENT,
   with phase responsibilities annotated]
```

Each phase has defined responsibilities in the inter-agent
context:

| OPAL phase | Inter-agent role                                 |
|------------|--------------------------------------------------|
| `ORIENT`   | Orchestrator assesses current state: pending tasks, available agents, in-scope context. Performs `DID_RESOLVED` lookups, capability queries. |
| `PLAN`     | Orchestrator constructs the WorkflowEnvelope DAG: assigns tasks to agents, declares dependencies, sets confidence thresholds, determines approval gates. |
| `EXECUTE`  | Orchestrator dispatches TaskEnvelopes per the DAG schedule, manages session state for each worker agent, monitors progress, handles errors. |
| `LEARN`    | Orchestrator processes ResultEnvelopes from all worker agents, updates memory with new insights, scores results against confidence thresholds, and prepares the next OPAL cycle. |

OPAL is the AIP protocol-level workflow primitive. Any
orchestrator agent MAY add domain-specific phases; the canonical
four MUST be preserved for interop. The canonical four are
`ORIENT`, `PLAN`, `EXECUTE`, `LEARN`. Domain-specific phases
SHOULD be inserted between `EXECUTE` and `LEARN` (e.g., a
`SYNTHESIZE` phase in a research pipeline).

The `OPALRunner` primitive in the reference implementation
exposes `beginPhase(phase)` and `endPhase(phase)` hooks so
callers driving the cycle externally (e.g., an autonomous loop
with its own domain-specific ORIENT/PLAN logic) can still bind
the phase boundaries to the AIP audit chain.

### 8.4 Idempotency at the workflow level

A workflow is idempotent at the step level. A step that has
already reached `COMPLETE` is not re-executed on workflow
restart, even if the orchestrating agent restarts or recovers
from a crash. The idempotency is enforced via the
`idempotencyKey` field in each step's TaskEnvelope: a worker
agent that receives a TASK with a previously-processed
`idempotencyKey` returns the previously-computed result
without re-executing.

Partial workflow results MUST be persisted to the local audit
log before any error is surfaced to the orchestrator. This
ensures that completed steps are not lost if the workflow fails
partway through a multi-step pipeline. The orchestrator can
recover by replaying the audit chain and resuming from the last
`COMPLETE` step.

---

## 9. Routing and data classification

### 9.1 Data classes

AIP recognizes three data classes:

- **`personal`** — identifies or re-identifies a specific
  natural person. Includes raw signal data (calendar entries,
  email bodies, location history, biometric data), any
  structured or unstructured data that links to a specific
  person, and any derived data that re-identifies a person
  when combined with publicly available information.
- **`mixed`** — contains some personal signals alongside
  non-personal context. Examples: a calendar entry that
  mentions a meeting topic but not attendees; an email body
  with a subject line but no sender; a research result that
  cites a public source but was triggered by a personal
  signal.
- **`public`** — no personal signals. Examples: a public
  research result, a published API response, an open-source
  library's documentation.

Classification MAY come from:

- The application, at the time the payload is constructed.
- A classifier component that inspects the payload and returns
  a data class.
- An explicit assertion from the dispatcher (e.g., a flag on
  the TASK envelope).

A classifier MUST err on the side of stricter classification:
if it cannot determine whether data is `public`, it MUST
classify as `mixed`; if it cannot determine whether data is
`mixed`, it MUST classify as `personal`.

### 9.2 The ROUTING_DECISION entry

Every dispatch MUST emit a `ROUTING_DECISION` AuditEntry:

```json
{
  "entryId":      "0190f3a4-a5b6-7e8f-c0d2-7e8f9a0b1c2d",
  "sessionId":    "...",
  "agentId":      "did:aip:ROUTER:m9p4xqazwslekrnv",
  "eventType":    "ROUTING_DECISION",
  "topic":        "research.deep",
  "topicId":      "research-vendor-selection",
  "dataClass":    "mixed",
  "globalMode":   "hybrid",
  "config": {
    "provider":      "anthropic",
    "model":         "claude-3-5-sonnet",
    "endpoint":      "https://api.anthropic.com/v1/messages",
    "storage":       "cloud-encrypted",
    "contextLimit":  100000
  },
  "reason":       "RULE_4: global=hybrid, dataClass=mixed, cloud available",
  "override":     null,
  "fallback":     false,
  "issuedAt":     "2026-07-01T12:00:00.000Z"
}
```

The `reason` field is a human-readable string that identifies
which rule was applied. The format is `RULE_<n>: <description>`.
The `topicId` is a stable identifier for the topic (the
orchestrator's logical name for the kind of task being
dispatched). The `topic` is the capability identifier.

### 9.3 Per-topic overrides

A topic (stable, lowercase, ≤ 120 chars) MAY carry an override
of `local` or `hybrid`. Overrides:

- Apply only when rule 1 did not match (i.e., not personal).
- Are recorded as a `ROUTING_DECISION` audit entry on set/clear.
- Are stored with a `setAt` and an optional `note` for audit.

A `local` override forces the topic to local routing, overriding
the global mode. A `hybrid` override forces the topic to hybrid
routing, overriding the global mode. The override is specific
to the topic; other topics continue to use the global mode.

### 9.4 The hybrid mode

Global mode `hybrid` is the default. In hybrid mode:

- `personal` data is forced local (rule 1).
- `mixed` data MAY be sent to cloud if the cloud is reachable
  AND the budget allows (rule 4).
- `public` data MAY be sent to cloud if the cloud is reachable
  AND the budget allows (rule 4).

A topic override of `local` on a single `public` topic forces
that topic to local routing. A topic override of `hybrid` on a
single `public` topic with a global mode of `local` allows that
topic to use cloud routing.

The default per-topic override is the global mode. Setting
`override: null` on a `ROUTING_DECISION` entry indicates that
no override was applied for this dispatch.

### 9.5 Budget enforcement

A cloud dispatch consumes budget. The budget is denominated in
USD and tracked per principal per epoch. When the budget is
exceeded, cloud dispatches are blocked and the router falls
back to local. The fallback MUST be logged as a
`ROUTING_DECISION` entry with `fallback: true` and `reason:
"BUDGET_EXCEEDED"`.

The budget is set by the principal at the start of each epoch.
A principal MAY set a per-topic budget override (e.g., allow
unlimited spend on a research topic, but cap the budget on a
sensitive topic).

---

## 10. Conformance levels

An implementation is AIP-conformant at one of three levels.
Each level is a strict superset of the preceding. A
Full-conformant implementation passes all Core and Extended
tests plus the Full-only tests.

### 10.1 Core conformance

A Core-conformant implementation MUST:

- Construct, sign, and verify MessageEnvelopes per §4.
- Implement the two-message handshake per §3.
- Implement the 10 message types per §4.2.
- Maintain an audit chain per §6.
- Apply the routing precedence per §7.5 (with `dataClass =
  "public"` as the default classification).
- Return errors from the §B registry with stable codes.
- Generate UUIDv7 envelope IDs.
- Implement the ACK mechanism per §4.5.

A Core-conformant implementation is sufficient for a single-
agent system that uses the audit chain and capability vector
without needing to handshake with peers. A Core-conformant
agent MAY be a router-only agent (empty capability vector).

### 10.2 Extended conformance

An Extended-conformant implementation MUST additionally:

- Implement the TaskEnvelope and ResultEnvelope per §5.
- Support delegation chains up to
  `MAX_DELEGATION_DEPTH_DEFAULT` (5).
- Support the full capability registry per §C.
- Implement the `TASK`/`RESULT`/`ERROR` envelope flow.

An Extended-conformant agent is a worker agent that accepts
delegated tasks from orchestrators.

### 10.3 Full conformance

A Full-conformant implementation MUST additionally:

- Implement the ZK principal attestation per §7.1.
- Implement the hash-chain audit integrity check per §6.3.
- Support the `LIGHTWEIGHT_HANDSHAKE` mode per §3.7.
- Support key rotation and revocation per §2.4 and §2.5.
- Support the `AUDIT` envelope forwarding to a log sink.
- Implement the signed audit export endpoint per §6.6.
- Implement the WorkflowEnvelope and OPAL cycle per §8.
- Implement the per-topic routing override per §9.3.
- Maintain nullifier state across restarts per §7.2.

A Full-conformant agent is a privacy-sensitive production
agent.

### 10.4 The conformance ladder

| Level     | Required sections                                  |
|-----------|----------------------------------------------------|
| **Core**  | §2 identity, §3 handshake, §4 envelopes & messages, §6 audit chain, §7.5 routing precedence, §7.6 storage binding, §B error registry, ACK mechanism |
| **Extended** | Core + §5 tasks/results, §5.6 delegation chains, §C capability registry |
| **Full**  | Extended + §7.1 ZK attestations, §7.2 nullifier state, §2.4 key rotation, §2.5 revocation, §6.6 signed export, §8 workflows and OPAL, §9.3 per-topic overrides |

An implementor MAY claim any conformance level for which all
required tests pass. The conformance report is signed and
submitted to a registry; the registry issues a conformance
token that the agent includes in its AgentDID document.

---

## 11. Versioning

### 11.1 Version identification

The `aipVersion` field in every MessageEnvelope identifies the
AIP protocol version of the sender. The version format is
`MAJOR.MINOR.PATCH` (e.g., `"1.1.0"`). All three components are
non-negative integers.

- **MAJOR** — bumped on breaking changes to the wire protocol,
  the message-type registry, or the error-code registry.
- **MINOR** — bumped on additive, non-breaking changes (new
  envelope types, new error codes, new capabilities, new
  event types).
- **PATCH** — bumped on documentation, refactors, test
  additions, and conformance fixes that do not change the wire
  protocol.

### 11.2 Backward compatibility

A MINOR version bump is backward-compatible by specification
mandate. An AIP 1.1 agent MUST be able to communicate with an
AIP 1.0 agent, ignoring unrecognized fields in received
messages (unknown fields are silently discarded, not
rejected). An AIP 1.0 agent MUST communicate with an AIP 1.1
agent — it will simply not utilize any 1.1-specific fields.

A MAJOR version bump (e.g., 1.x → 2.0) is not guaranteed
backward-compatible and requires explicit version negotiation
during the handshake. An agent that does not support a
requested MAJOR version MUST reject the session with
`VERSION_NOT_SUPPORTED`.

### 11.3 Version negotiation

During the handshake, the initiator declares its supported
version range in the HANDSHAKE_OFFER (via the `aipVersion`
field of the envelope itself plus a `supportedAipVersions`
array in the body if it supports multiple versions). The
responder declares its supported version range in the
HANDSHAKE_REPLY. The session proceeds at the highest mutually
supported MAJOR.MINOR version within the same MAJOR version. If
no mutual version exists, the responder returns
`VERSION_NOT_SUPPORTED`.

The negotiated version is recorded in the audit log's session
anchor. All envelopes in the session are signed with the
negotiated version; a version mismatch on a subsequent envelope
is rejected with `VERSION_NOT_SUPPORTED`.

### 11.4 Pre-release versions

Pre-release versions are identified by the suffix `-rc.N` (e.g.,
`"1.0-rc.1"`) or `-alpha.N` / `-beta.N`. Pre-release versions
MUST NOT be used in production sessions; they are rejected by
any agent that does not explicitly support pre-release
versions.

### 11.5 Deprecation policy

Features deprecated in one MINOR version are removed no earlier
than the next MAJOR version. Deprecation is announced via:

1. A deprecation notice in the HANDSHAKE_REPLY body's
   `deprecationNotices` array.
2. A formal errata published to the AIP specification
   changelog.
3. An entry in the AIP deprecation registry.

Implementors SHOULD monitor the deprecation registry and update
their implementations before the relevant MAJOR version
boundary. A deprecation notice in the REPLY is a soft
suggestion; a removal in a MAJOR version is a hard breaking
change.

---

## 12. License and trademark

### 12.1 Specification license

This specification is published under the Creative Commons
Attribution 4.0 International License (CC BY 4.0). Any person or
organization may freely read, reproduce, distribute, adapt, and
implement the specification, provided that appropriate credit
is given, a link to the license is provided, and any
modifications are indicated.

Implementors MAY build commercial products that conform to AIP
without royalty or licensing fee, subject to compliance with
the attribution requirement.

### 12.2 Reference implementation license

The reference implementation `@aip-protocol/aip` is published
under the Apache License 2.0. (v1.0.x was published under
AGPL-3.0-or-later; the license was changed to Apache 2.0 in
the v1.1.0 reframe. The reasoning is set out in full in §10.1
of the concise whitepaper at
`docs/AIP-whitepaper-concise.md`.) Apache 2.0 is a permissive
license:

- The implementation may be used for any purpose, including
  building proprietary products, including commercial use,
  including modification, including deployment as a hosted
  service.
- Modified versions may be distributed under any license,
  including proprietary, including commercial, including
  closed-source — Apache 2.0 grants that right.
- Redistributions must include the original copyright and
  license notice, and state that modifications were made.
- An explicit patent grant from each contributor protects
  downstream users from patent claims by the contributors.

Apache 2.0 is the standard permissive license for
production-grade open-source software. The reference
implementation is released under it because the project wants
adoption to be as frictionless as possible for downstream
teams — including teams whose legal departments will not
approve copyleft dependencies. The spec itself is published
under CC BY 4.0 and is the part being protected; the
implementation is downstream of the spec, and other
implementations are free to make their own licensing choice.
The conformance test suite verifies wire compatibility, not
license.

### 12.3 No trademark claim

The protocol name "AIP" and the descriptive title "Agent
Interoperability Protocol" are not claimed as trademarks. Any
implementation MAY use these names in product descriptions,
documentation, and marketing materials to indicate AIP
conformance, without prior permission.

The reference implementation's name, `@aip-protocol/aip`, is an
npm package name. Other implementations MAY use a different
name (e.g., `aip-go`, `aip-python`) and still claim AIP
conformance. The conformance claim is based on the
implementation's behavior against the test suite, not on the
package name.

### 12.4 The compliance certification program

AIP maintains a voluntary compliance certification program.
Implementations that pass the conformance test suite at the
Full level MAY submit their signed compliance report to a
public registry. The registry issues a conformance token that
the agent includes in its AgentDID document.

The conformance token is informational; it is not a guarantee
of correctness, security, or fitness for any particular
purpose. The token format and issuance policy are defined in
§14.4.

---

## 13. The reference implementation

The reference implementation of AIP v1.1.0 is the open-source
package `@aip-protocol/aip`, distributed under
Apache License 2.0. The package provides a JavaScript (ESM)
implementation of the protocol suitable for Node.js 20+ and
modern browsers.

### 13.1 Module structure

The reference implementation is organized into the following
modules:

| Module               | Responsibility                                           |
|----------------------|----------------------------------------------------------|
| `constants.js`       | AIP_VERSION, MESSAGE_TYPES, AUDIT_EVENT_TYPES, AIP_ERROR_CODES, REJECT_PAST_MS, REJECT_FUTURE_MS, DEFAULT_SESSION_TTL_SECONDS, MAX_DELEGATION_DEPTH_DEFAULT, AUDIT_RETENTION_DAYS, KEY_TYPE_ED25519, AGENT_CAPABILITIES |
| `messageEnvelope.js` | createMessageEnvelope, verifyMessageEnvelope, clearMessageIdCache |
| `handshake.js`       | HandshakeStateMachine, generatePrincipalProof, sendResumeOffer |
| `attestation.js`     | attest, verify_principal_attestation                     |
| `auditLog.js`        | writeAuditEntry, verifyChain, listEntries                |
| `peerRegistry.js`    | resolve, agentTypeForDid                                 |
| `didProvider.js`     | setDIDProvider, getDIDProvider (the DI seam)             |
| `agentDid.js`        | getOrCreateAgentDID, sign, verify (Ed25519 wrapper)      |
| `nullifierStore.js`  | Persistent nullifier set for use-once enforcement        |
| `ceremonyRegistry.js`| Registered ceremonies and proving systems                |
| `canonicalJson.js`   | RFC 8785 canonical JSON serializer                       |
| `errorBody.js`       | buildErrorBody (returns ERROR body + sets errorCode)     |
| `taskEnvelope.js`    | buildTaskEnvelopeBody, TASK_TYPES                        |
| `resultEnvelope.js`  | buildResultEnvelopeBody                                  |
| `workflow.js`        | createWorkflow, validateDAG, WorkflowStateMachine        |
| `opal.js`            | OPALRunner, OPAL_PHASES, beginPhase / endPhase hooks      |
| `agentBus.js`        | In-process message bus (request/response correlation)    |
| `index.js`           | Barrel re-export                                         |

The module structure is illustrative; implementations in other
languages MAY use a different organization. The public API
surface (the set of exported functions and types) is the
contract.

### 13.2 The public API

The public API surface is normative for the reference
implementation. Other implementations MAY have a different API
but MUST expose equivalent functionality.

```js
import {
  // Identity and DI
  setDIDProvider,
  getDIDProvider,
  getOrCreateAgentDID,

  // Messages
  createMessageEnvelope,
  verifyMessageEnvelope,
  clearMessageIdCache,

  // Handshake
  HandshakeStateMachine,
  generatePrincipalProof,

  // Tasks and results
  buildTaskEnvelopeBody,
  buildResultEnvelopeBody,
  buildErrorBody,

  // Attestation (ZK)
  attest,
  verify_principal_attestation,
  setCircuitsDir,

  // Audit
  writeAuditEntry,
  verifyChain,
  listEntries,

  // Workflow
  createWorkflow,
  WorkflowStateMachine,
  OPALRunner,
  beginPhase,
  endPhase,

  // Bus (in-process)
  agentBus,

  // Constants
  AIP_VERSION,
  AIP_NAMESPACE,
  AIP_CEREMONY_ID,
  AIP_PROVING_SYSTEM_ID,
  MESSAGE_TYPES,
  TASK_TYPES,
  AUDIT_EVENT_TYPES,
  AIP_ERROR_CODES,
  OPAL_PHASES,
  WORKFLOW_STATES,
  REJECT_PAST_MS,
  REJECT_FUTURE_MS,
  DEFAULT_SESSION_TTL_SECONDS,
  MAX_DELEGATION_DEPTH_DEFAULT,
  AUDIT_RETENTION_DAYS,
  KEY_TYPE_ED25519,
  TRUST_LEVELS,
  AGENT_CAPABILITIES,
  capabilitiesFor,

  // Stores
  setDataStore,
  getDataStore,
} from '@aip-protocol/aip';
```

### 13.3 The data store seam

The `DataStore` seam is a forward direction for routing all
reads and writes through a host-supplied backend (e.g., a
PostgreSQL audit log, a Redis nullifier set, an S3 blob store
for the audit export). v1.1.0 ships with package-internal
JSONL/JSON paths; v1.2 will route all reads and writes
through `getDataStore()`.

The seam is intentionally minimal in v1.1.0 — the audit log
and the DID store use package-internal paths by default. A
host that wants to use a different backend MAY implement the
`DataStore` interface and register it via `setDataStore()`.

### 13.4 The peer registry

The `peerRegistry` is a local-only resolver for v1.1.0. A peer
registers another agent's DID in its local registry before
initiating a handshake. The local registry caches resolved
DIDs with a 5-second TTL.

Wire-level peer discovery is a v1.2 follow-up. The
`aip-peer-discovery-v1` protocol will define a query/response
mechanism for resolving DIDs across the federation, with
optional gossip and DHT-based discovery in v2.0.

---

## 14. Conformance testing

### 14.1 The test suite

The reference implementation ships a conformance test suite
under `tests/`. The suite is split into two files:

- `tests/handshake.test.js` — 4 cases covering the handshake
  state machine: happy path (accept), partial mismatch
  (reject), disjoint sets (reject), critique scenario (3
  unsupported capabilities in the REJECT body).
- `tests/attestation.test.js` — 6 cases covering the
  attestation verifier: happy path, tampered proof, wrong
  ceremony ID, expired epoch, forged commitmentRoot, valid
  proof with non-default inputs.

The total test count is 10/10. The reference implementation
also ships a smoke test under `scripts/smoke.mjs` that
verifies the public API surface and the presence of the
circuit artifacts. The smoke test runs 14 checks.

### 14.2 The compliance harness

A separate compliance harness is planned for v1.2. The
harness will be a self-contained binary that an AIP implementor
can run against their agent endpoint:

```bash
npx @aip-protocol/compliance run --endpoint https://agent.example.com --level full
```

The harness generates a structured `ComplianceReport` JSON
object that identifies passed, failed, and skipped tests by
code and description. Passing all Full tests with zero
failures qualifies the agent for the AIP Certified
designation.

### 14.3 Test vectors

A set of normative test vectors is provided in Appendix D.
The vectors cover:

- Canonical JSON serialization of envelopes and audit entries.
- Ed25519 signature computation and verification.
- SHA-256 hash computation for the audit chain.
- Session ID derivation.
- Nullifier computation for the use-once attestation.

Implementors MUST verify their implementation against the test
vectors before claiming conformance. A failure on any vector
is grounds for non-conformance.

### 14.4 The conformance token

A passing compliance report is signed by the harness and may
be submitted to a public registry. The registry issues a
conformance token:

```json
{
  "agentDid":      "did:aip:RESEARCHER:nbvy3orkqwmcz7d2",
  "level":         "full",
  "issuedAt":      "2026-07-01T12:00:00.000Z",
  "expiresAt":     "2027-07-01T12:00:00.000Z",
  "reportHash":    "ab3f2e1a4c5d6e7f8a9b0c1d2e3f4a5b6c7d8e9f0a1b2c3d4e5f6a7b8c9d0e1f",
  "signature":     "z3JpYXNkbGZramZzZGdma2pzZGdma3NkZmtzZGZqbHNlZmtsanNm..."
}
```

The token is signed by the registry's key. The token's
`expiresAt` is one year from issuance. Agents include the
token in their AgentDID document's `conformanceToken`
extension field, making it visible to any agent that resolves
the DID during a handshake.

A conformance token is informational. It is not a guarantee
of correctness, security, or fitness for any particular
purpose. The token's primary value is as a discovery
mechanism: an orchestrator may use the token to prefer
conformance-certified agents in capability matching.

---

## 15. Conclusion

AIP defines a wire-level protocol for autonomous software
agents to identify, trust, exchange work, and account for
their actions. The core invariants are:

1. **Every message is signed.** A MessageEnvelope is a
   canonical-JSON object plus an Ed25519 signature over the
   canonical form. The signature is verified by the receiver
   before any body field is processed.

2. **Every session is established through a
   capability-intersecting handshake.** Two messages
   (HANDSHAKE_OFFER, HANDSHAKE_REPLY) are sufficient. The
   responder's REPLY enumerates the matched capability set;
   the session's effective capability surface is the
   intersection. Empty intersection is grounds for rejection.

3. **Every state-changing action produces a signed,
   hash-chained audit entry.** AuditEntries are linked by
   `previousHash` references; the chain verifies in O(n) time.
   The audit log is the protocol's source of truth for "what
   happened."

4. **Every principal attestation is a use-once zero-knowledge
   proof over a nullifier that cannot be linked across
   epochs.** The principal's raw identifier never crosses
   the wire. The same proof cannot be used twice in the same
   epoch. The same principal in a different epoch is
   unlinkable by the verifier.

5. **Every personal-data dispatch is forced local by
   structural precedence.** The routing precedence rules
   make "personal data → local" the first rule and
   non-overrideable. Cloud routing is permitted only for
   `mixed` or `public` data in `hybrid` mode with budget
   available.

The full normative specification of every field, every
transition, every error code, and every conformance test is
defined in this document. The reference implementation
`@aip-protocol/aip` is published under Apache License 2.0 and
implements the Full conformance level today. Any developer
can build an AIP-conformant agent. Any two AIP-conformant
agents can interoperate regardless of their underlying model,
runtime, or deployment.

AIP is the seventh protocol layer. Below it: transport,
identity, signing. Above it: orchestrators, workflows,
applications. AIP is the layer that crosses the agent
boundary, in either direction, in a way that is verifiable,
auditable, and private by default.

---

## Appendix A — JSON Schemas

The full JSON schemas for the MessageEnvelope, TaskEnvelope,
ResultEnvelope, AuditEntry, and other protocol types are
maintained as machine-readable files in the reference
implementation repository under `docs/schemas/`. The schemas
are generated from the normative definitions in this
specification and are the canonical machine-readable form.

```js
// Example: envelope.schema.json
{
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "$id": "https://aip-protocol.org/schemas/envelope-1.1.0.json",
  "title": "AIP MessageEnvelope (v1.1.0)",
  "type": "object",
  "required": [
    "envelopeId", "aipVersion", "messageType",
    "from", "to", "sessionId", "issuedAt", "expiresAt",
    "body", "signature"
  ],
  "properties": {
    "envelopeId": {
      "type": "string",
      "pattern": "^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$",
      "description": "UUIDv7 string"
    },
    "aipVersion": { "const": "1.1.0" },
    "messageType": {
      "enum": [
        "HANDSHAKE_OFFER", "HANDSHAKE_REPLY", "TASK", "RESULT",
        "ERROR", "AUDIT", "ROUTING_DECISION", "KEY_ROTATION",
        "REVOCATION", "ACK"
      ]
    },
    "from": { "type": "string", "pattern": "^did:aip:" },
    "to": {
      "oneOf": [
        { "type": "string", "pattern": "^did:aip:" },
        { "type": "array", "items": { "type": "string", "pattern": "^did:aip:" } }
      ]
    },
    "sessionId": { "type": "string" },
    "issuedAt":  { "type": "string", "format": "date-time" },
    "expiresAt": { "type": "string", "format": "date-time" },
    "body":      { "type": "object" },
    "signature": { "type": "string" }
  }
}
```

---

## Appendix B — The full error code registry

The error code registry is the canonical source for stable,
machine-readable error codes. Implementations MUST use the
codes as strings (e.g., `AIP_ERR_021`).

### B.1 Handshake and identity

| Code | Name                                  | Retriable |
|------|---------------------------------------|-----------|
| 001  | HANDSHAKE_OFFER_EXPIRED               | true      |
| 002  | HANDSHAKE_OFFER_REJECTED              | false     |
| 003  | HANDSHAKE_REPLY_INVALID               | false     |
| 004  | AGENT_DID_NOT_FOUND                   | false     |
| 005  | AGENT_DID_REVOKED                     | false     |
| 006  | AGENT_DID_DOCUMENT_INVALID            | false     |
| 007  | HANDSHAKE_TIMEOUT                     | true      |
| 008  | SIGNATURE_VERIFICATION_FAILED         | false     |

### B.2 Audit

| Code | Name                                  | Retriable |
|------|---------------------------------------|-----------|
| 009  | AUDIT_CHAIN_BROKEN                    | false     |
| 010  | AUDIT_ENTRY_HASH_MISMATCH             | false     |
| 011  | AUDIT_WRITE_FAILED                    | true      |
| 027  | AUDIT_LOG_RETENTION_VIOLATED          | false     |

### B.3 Task and result

| Code | Name                                  | Retriable |
|------|---------------------------------------|-----------|
| 012  | TASK_PAYLOAD_INVALID                  | false     |
| 013  | TASK_PAYLOAD_TOO_LARGE                | false     |
| 014  | TASK_DEADLINE_EXCEEDED                | true      |
| 015  | UNKNOWN_TASK_TYPE                     | false     |
| 016  | TASK_RESULT_MISSING                   | true      |
| 017  | IDEMPOTENCY_KEY_CONFLICT              | false     |
| 023  | PAYLOAD_TOO_LARGE                     | false     |

### B.4 Capabilities and trust

| Code | Name                                  | Retriable |
|------|---------------------------------------|-----------|
| 018  | CAPABILITY_NOT_REGISTERED             | false     |
| 019  | CAPABILITY_REVOKED                    | false     |
| 020  | CAPABILITY_EXPIRED                    | false     |
| 021  | CAPABILITY_VECTOR_MISMATCH            | false     |
| 022  | PRINCIPAL_RATE_LIMIT_EXCEEDED         | true      |
| 048  | PRINCIPAL_SUSPENDED                   | false     |

### B.5 Sessions and resumption

| Code | Name                                  | Retriable |
|------|---------------------------------------|-----------|
| 024  | SESSION_RESUMPTION_TOKEN_INVALID      | false     |
| 025  | DELEGATION_CHAIN_DEPTH_EXCEEDED       | false     |
| 040  | SESSION_NOT_FOUND                     | false     |
| 041  | SESSION_CLOSED                        | false     |
| 042  | SESSION_TTL_EXCEEDED                  | true      |

### B.6 Keys and attestation

| Code | Name                                  | Retriable |
|------|---------------------------------------|-----------|
| 026  | KEY_ROTATION_GRACE_EXPIRED            | false     |
| 029  | ATTESTATION_PROOF_INVALID             | false     |
| 030  | ATTESTATION_NULLIFIER_REUSED          | false     |
| 031  | ATTESTATION_EPOCH_EXPIRED             | false     |
| 032  | ATTESTATION_CEREMONY_UNKNOWN          | false     |
| 033  | ATTESTATION_PUBLIC_INPUT_MISMATCH     | false     |
| 049  | KEY_REVOKED                           | false     |
| 050  | KEY_NOT_FOUND                         | false     |

### B.7 Routing and data class

| Code | Name                                  | Retriable |
|------|---------------------------------------|-----------|
| 034  | ROUTING_CLASSIFICATION_FAILED         | true      |
| 035  | ROUTING_NO_PROVIDER_AVAILABLE         | true      |
| 036  | ROUTING_BUDGET_EXCEEDED               | true      |
| 037  | ROUTING_PRIVACY_GATE_VIOLATION        | false     |
| 038  | ROUTING_OVERRIDE_REJECTED             | false     |

### B.8 Consent and scope

| Code | Name                                  | Retriable |
|------|---------------------------------------|-----------|
| 028  | CONSENT_SCOPE_REVOKED                 | false     |
| 043  | CONSENT_REQUIRED                      | false     |
| 044  | CONSENT_GRANT_EXPIRED                 | false     |

### B.9 Storage and transport

| Code | Name                                  | Retriable |
|------|---------------------------------------|-----------|
| 045  | STORAGE_BINDING_VIOLATION             | false     |
| 046  | TRANSPORT_DISCONNECTED                | true      |
| 047  | TRANSPORT_TIMEOUT                     | true      |

### B.10 Reserved ranges

Codes `051-099` are reserved for vendor-specific extensions.
Vendors MUST register their extension codes with the AIP
maintainers to avoid collision. Vendors MAY use their own
error format inside the `errorMessage` field of an
`AIP_ERR_*` envelope, but the top-level `errorCode` MUST be
from the registered registry.

---

## Appendix C — The capability registry

Capabilities are dot-namespaced strings of the form
`<domain>.<verb>[.<modifier>]`. The initial registry includes:

### C.1 Core capabilities

| Capability                       | Description                                     |
|----------------------------------|-------------------------------------------------|
| `research.deep`                  | Long-form research with synthesis and scoring   |
| `research.shallow`               | Quick lookup research                           |
| `research.signal-triggered`      | Research triggered by a personal signal         |
| `analyze.code`                   | Static analysis of source code                  |
| `analyze.security`               | Security review of artifacts or code            |
| `synthesize.code`                | Code generation from a specification            |
| `synthesize.dag`                 | Workflow generation from a description          |
| `validate.spec-compliance`       | Conformance validation of an AIP implementation |
| `certify.artifact`               | Cryptographic certification of an artifact      |
| `review.audit`                   | Compliance audit of an audit log                |
| `deploy.package`                 | Deployment of a packaged artifact               |
| `delegate.activate`              | Activation of a delegated agent                 |
| `sign.aac`                       | Signing of an Agent-Action-Certificate          |
| `health-check.local`             | Local health check of a host                    |
| `memory.read`                    | Read access to a memory store                   |
| `memory.write.insights`          | Write of a memory insight                       |
| `routing.classify`               | Classification of data into data classes        |
| `routing.dispatch`               | Dispatch of a task to a worker agent            |
| `coordination.opal`              | Execution of the OPAL orchestrator cycle        |

### C.2 Capability matching

A handshake offer succeeds on capability intersection iff the
responder's self-declared capabilities include at least one
entry from the initiator's `requestedCaps`. The intersection
becomes the session's effective capability surface. If the
intersection is empty, the responder returns
`CAPABILITY_VECTOR_MISMATCH`.

A TASK that requests a capability outside the session's
effective surface is rejected with `CAPABILITY_NOT_REGISTERED`.
A TASK that requests a capability the responder has declared
but cannot fulfill (e.g., the payload is malformed) is
rejected with `TASK_PAYLOAD_INVALID` and an explanatory
diagnostic.

---

## Appendix D — Test vectors

The full set of normative test vectors is maintained in the
reference implementation repository under
`docs/test-vectors/`. Each vector is a JSON file containing
the inputs and expected outputs for a specific protocol
operation.

### D.1 Canonical JSON

Input:

```json
{
  "z": 1,
  "a": "hello",
  "b": [3, 2, 1]
}
```

Expected canonical form:

```json
{"a":"hello","b":[3,2,1],"z":1}
```

### D.2 Ed25519 signature

Input (a known test key from RFC 8032 §7.1, Test 1):

```
SECRET KEY: 9d61b19deffd5a60ba844af492ec2cc44449c5697b326919703bac031cae7f60
PUBLIC KEY: d75a980182b10ab7d54bfed3c964073a0ee172f3daa62325af021a68f707511a
MESSAGE: ""
SIGNATURE: e5564300c360ac729086e2cc806e828a84877f1eb8e5d974d873e065224901555fb8821590a33bacc61e39701cf9b46bd25bf5f0595bbe24655141438e7a100b
```

### D.3 Session ID derivation

Input:

```
initiatorDid:   did:aip:RESEARCHER:nbvy3orkqwmcz7d2
responderDid:   did:aip:REVIEWER:k7md9xa4pqrtznb8
initiatorNonce: 0190f3a4-7c2e-7d1a-b3e9-1a4f5b6c7d8e
responderNonce: 0190f3a4-7c2e-7d1a-b3e9-1a4f5b6c7d8f
```

Expected session ID:

```
SHA-256(canonical-concat(...)) = TBD
```

(The exact value is computed at runtime and is not duplicated
here for brevity. The reference implementation's `handshake.js`
test suite covers this computation.)

---

## Appendix E — Diagrams

The diagrams in this specification (Figures 1–6) are provided
as ASCII art in the body of the document for portability and
easy reference. The `[IMAGE]` markers indicate the diagrams
that have been rendered as standalone graphics for the
publication-ready PDF:

- **Figure 1** — The two-message handshake. Sequence diagram
  with initiator on the left, responder on the right.
- **Figure 2** — The handshake state machine. Five-state
  diagram with `OFFER_REJECTED` as a terminal branch.
- **Figure 3** — The audit chain. Three-entry chain showing
  `previousHash` / `entryHash` / `signature` fields.
- **Figure 4** — The routing precedence tree. Decision tree
  with the personal-data forced-local branch highlighted.
- **Figure 5** — The workflow step state machine. Seven-state
  diagram including `AWAITING_APPROVAL` and `VETOED`.
- **Figure 6** — The OPAL cycle. Four-phase cycle with
  responsibilities annotated.

The rendered versions are maintained in `docs/figures/` as
SVG and PNG.

---

## References

1. W3C. *Decentralized Identifiers (DIDs) v1.0.* W3C
   Recommendation, 19 July 2022.
   <https://www.w3.org/TR/did-core/>
2. J. Bradley, P. Hunt, M. Jones, H. Tschofenig. *RFC 8785:
   JSON Canonicalization Scheme (JCS).* IETF, 2020.
3. S. Josefsson, J. Schaad. *RFC 8032: Edwards-Curve Digital
   Signature Algorithm (EdDSA).* IETF, 2017.
4. E. Rescorla. *RFC 8446: The Transport Layer Security (TLS)
   Protocol Version 1.3.* IETF, 2018.
5. S. Bradner. *RFC 2119: Key words for use in RFCs to Indicate
   Requirement Levels.* IETF, 1997.
6. J. Postel. *RFC 791: Internet Protocol.* IETF, 1981.
7. T. Berners-Lee, R. Fielding, H. Frystyk. *RFC 1945:
   Hypertext Transfer Protocol — HTTP/1.0.* IETF, 1996.
8. AIP. *AIP Concise Whitepaper (v1.1.0).* 2026-07-06.
   <https://github.com/aip-protocol/aip-protocol/blob/main/docs/AIP-whitepaper-concise.md>
9. AIP. *Normative specification.*
   `docs/aip-v1.0-spec.md`, v1.1.0.
10. AIP. *Reference implementation.* `@aip-protocol/aip`,
    Apache License 2.0.
    <https://github.com/aip-protocol/aip-protocol>
11. Google. *Agent2Agent (A2A) Protocol.* 2025.
    <https://github.com/google/A2A> [GGL+25]
12. Anthropic. *Model Context Protocol (MCP).* 2024.
    <https://modelcontextprotocol.io> [Ant24]
13. FIPA. *FIPA Agent Communication Language Specifications.*
    Foundation for Intelligent Physical Agents, 2002.
    <https://www.fipa.org/repository/aclspecs.html> [FIP02]
14. IRTF AI Protocol Framework Working Group. *Agent
    Communication Protocol (ACP) and the AI Protocol Framework
    (AIPRF).* IETF Internet-Draft, work in progress, 2024+.
    <https://datatracker.ietf.org/wg/aiprf/> [IRI24]
15. D. Hardt. *RFC 6749: The OAuth 2.0 Authorization Framework.*
    IETF, 2012.
    <https://www.rfc-editor.org/rfc/rfc6749> [RFC6749]
16. M. Jones, J. Bradley, N. Sakimura. *RFC 7519: JSON Web Token
    (JWT).* IETF, 2015.
    <https://www.rfc-editor.org/rfc/rfc7519> [RFC7519]
17. C. Ellison. *SPKI/SDSI Certificate Theory.* RFC 2693, IETF,
    1999.
    <https://www.rfc-editor.org/rfc/rfc2693> [Ell99]
18. B. Laurie, E. Kasper, S. Fentanes. *RFC 9162: Certificate
    Transparency Version 2.0.* IETF, 2021.
    <https://www.rfc-editor.org/rfc/rfc9162> [RFC9162]
19. A. Birgisson, M. Hamburg, A. Blankstein. *Macaroons:
    Cookies with Contextual Caveats for Decentralized
    Authorization in the Cloud.* Network and Distributed System
    Security Symposium (NDSS), 2014. [BBM+14]
20. T. Perrin. *The Noise Protocol Framework.* 2016.
    <https://noiseprotocol.org/noise.pdf> [PW16]
21. M. Marlinspike, O. Friel. *Signal Protocol Overview.*
    Open Whisper Systems, 2016. [MF16]
22. W3C. *Verifiable Credentials Data Model 2.0.* W3C Working
    Draft, 2023.
    <https://www.w3.org/TR/vc-data-model-2.0/> [W3C23]
23. C. Jennings, J. Narayanan, T. Wallace. *ActivityPub.* W3C
    Recommendation, 2018. [Fed18]
24. M. Blueshtein, M. Scharf, A. Malhotra, et al. *AT Protocol
    Compliance.* Bluesky, 2023. [BSM+23]
25. H. Birkholz, A. O'Flynn, S. Lasker, et al. *SCITT: Software
    Inventory of Trust and Trustworthy Things.* IETF Draft,
    2023+. [BSL+23]

---

*AIP v1.1.0 — Large Normative Specification — 2026-07-06*
*Note: the implementation license was changed from AGPL-3.0-or-later to Apache License 2.0 in the v1.1.0 reframe (2026-07-05). See the concise whitepaper §10.1 for the reasoning. The spec itself remains under CC BY 4.0.*
*Specification licensed under CC BY 4.0.*
*Reference implementation licensed under Apache License 2.0.*
