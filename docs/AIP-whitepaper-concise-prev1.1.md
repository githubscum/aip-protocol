# AIP: An Agent Interoperability Protocol

**Version 1.1.0 — 2026-07-05**
**Status:** Specification

## Abstract

This document specifies AIP, the Agent Interoperability
Protocol. AIP is a wire-level protocol for two autonomous
software agents to discover each other, establish mutual
trust, exchange a typed unit of work, receive a typed result,
and produce a **signed, hash-chained, locally-held audit log**
of every action. The audit log is the artifact the protocol
exists to produce. It is verifiable by a third party with
nothing more than the log file and the writing agent's public
key, in linear time, with no network access. The cryptographic
primitives are Ed25519 signatures and SHA-256 hashes. A
zero-knowledge attestation layer is available for high-stakes
sessions that need cross-epoch unlinkability, but is not
required for conformance and not part of the default path.
AIP is openly documented; the specification is published under
CC BY 4.0 and the reference implementation under the
Apache License 2.0. Any developer can build an AIP-conformant
agent, and any two AIP-conformant agents can interoperate
regardless of their underlying large language model, runtime,
or deployment architecture.

---

## 1. Introduction

An autonomous software agent is a program that takes a goal,
makes a plan, calls tools, and produces an output. Many such
agents exist. They are built by different teams, on different
runtimes, with different model backends, and they live in
different deployment environments. There is no standard for
them to talk to each other, and there is no standard for the
record of what they did.

AIP addresses the second gap before the first. The protocol's
centerpiece is the **audit chain**: a per-host JSONL file in
which every state-changing action an agent takes — every
handshake, every task, every result, every error, every
routing decision, every key rotation — is recorded as a signed
entry whose hash links to the prior entry in the same session.
A third party that obtains a copy of the file can verify the
chain, and only the chain, with no help from the agent that
wrote it. This is the property the rest of the protocol is
shaped to support.

AIP targets long-running, multi-step, privacy-sensitive
autonomous workflows where the following are non-negotiable:
trust between peers must be cryptographically verified before
any work is exchanged; every action must produce an auditable
record; the principal's personal data must not be exposed to
remote agents without explicit consent; the human principal
retains absolute veto authority over any consequential action.
AIP does not target simple synchronous API calls, stateless
function invocations, or single-turn LLM completions. Those
use cases are well-served by existing protocols.

The protocol sits above transport (HTTPS, WebSocket),
identity (W3C DIDs), and signing (Ed25519). It does not specify
how an agent reasons, only how it communicates, and only how
it accounts for what it communicated.

### 1.1 What AIP is, and is not

AIP is:

- a normative wire contract for the messages two agents
  exchange,
- a normative shape for the audit entries those messages
  produce, and
- a normative verification procedure for the chain those
  entries form.

AIP is **not**:

- a consensus or distributed-systems protocol. The audit
  chain is a local file, not a shared ledger.
- a cryptocurrency, blockchain, or token. There is no chain
  of blocks, no mining, no economic incentive, no global
  state. There is no on-chain anything.
- a new cryptographic construction. The primitives
  (Ed25519, SHA-256, canonical JSON) are audited standards.
- an agent framework. AIP does not specify how an agent
  reasons, plans, or learns; only how it talks to another
  agent and how it records what was said.
- a privacy silver bullet. The structural rules in §8
  (routing precedence, "personal forces local") do real work,
  but they constrain a single layer of the stack. The trust
  root for a personal agent is the user's local machine,
  hardware key, and session authorization — AIP is the
  receipts layer that sits between those roots and the rest
  of the world, producing a verifiable, portable trail of
  what happened.

### 1.2 Relationship to adjacent protocols

AIP is the envelope-and-attestation layer; A2A, MCP, ACP, and
OAuth are adjacent layers (agent discovery, model-to-tool
integration, agent conversation semantics, and HTTP
authorization respectively). The two are complementary, not
competing — a reasonable deployment uses A2A discovery to
bootstrap an AIP session, exposes MCP tools through an
AIP-gated channel, carries ACP-style performatives as the
envelope body, and authorizes the result via an OAuth-issued
bearer token.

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

**On ACP specifically.** ACP is the closest living ancestor to
AIP, and the honest way to describe the relationship is
*carry-over plus everything else*. Both AIP and ACP start from
the same observation that an agent message is not just a
payload — it has a *type* (a performative in the FIPA
tradition, a `messageType` in AIP) that the other side is
expected to handle. The `TASK`, `RESULT`, `ERROR`, and `ACK`
types defined in §6 of this paper are the AIP equivalent of
the ACL performatives ACP inherited, expressed as a wire
contract rather than a vocabulary.

What ACP did not do is everything around the performative.
ACP's envelopes are unsigned: the message arrives as a JSON
object with no proof of who sent it, no proof of what it was
when it was sent, and no record that lets either side prove
later what was exchanged. ACP leaves identity, signing,
handshaking, capability negotiation, auditing, and privacy to
whatever the application chooses to layer on top. In a world
where the two agents are run by the same team on the same
network, that is a reasonable design choice. In a world where
two independent services — possibly run by competitors,
possibly operating across regulatory boundaries — need to
coordinate, the "leave it to the application" choice becomes a
permanent security gap.

AIP closes that gap by putting into the wire what ACP leaves
to the application. Every AIP envelope is signed (Ed25519
over canonical JSON, §6). Every session begins with a
two-message handshake that intersects the two agents'
capabilities (§5). Every state change produces a signed,
hash-chained audit entry (§3). Every personal-data dispatch is
forced local by structural routing precedence, with no
override (§8). The performative vocabulary ACP started with
is preserved — AIP envelopes can carry ACP performatives in
their `body` field — but the conversation now runs over a
verifiable, auditable, private channel rather than an
unverified JSON request.

---

## 2. The receipts story

A family is texting about groceries. The messages are
inconsequential, the people are trusted, and the only agent in
the loop is a small assistant that watches the chat, picks out
"we need milk" and "add eggs to the list", and writes a shopping
list. There is no adversary in the story. There is no regulator.
There is no blockchain. There is no third-party witness.

What is there, on the assistant's host, is a local JSONL log.
For every message the assistant saw, five audit entries are
written, in order:

```
SESSION_OPEN
MESSAGE_OBSERVED      (msg-001, alice, family-kitchen, sha256="…")
KEYWORD_EXTRACTED     (msg-001, "milk", matchKind=substring)
ITEM_DEDUPLICATED     ("milk", action=kept)
CATEGORY_ASSIGNED     ("milk", dairy, confidence=1.0)
LIST_ENTRY_WRITTEN    ("milk", dairy)
SESSION_CLOSE
```

Each entry is signed (Ed25519) and linked by hash to the
previous one. A week later, somebody asks: *where did the milk
on the list come from?* The assistant's log answers in two
operations: find the `LIST_ENTRY_WRITTEN` entry, follow the
`itemId` back through `CATEGORY_ASSIGNED`, `ITEM_DEDUPLICATED`,
`KEYWORD_EXTRACTED`, to a `MESSAGE_OBSERVED` whose
`messageHash` recomputes from the original text. The assistant
did not have to be there. The log is the receipt. The math is
the witness.

A third party — a partner, a regulator, a future you — does
not have to run the assistant to verify the chain. The third
party imports `verifyChain(sessionId)`, points it at the JSONL
file, and the verification function walks the chain, checks
every signature, and confirms the hash links. That is the
whole contract. No network call. No trust in the writer. No
external timestamp authority. The log file and the writer's
public key are enough.

This is the property AIP exists to provide. The rest of this
document specifies how.

A complete, runnable version of the example above lives at
`examples/openclaw/shopping-list/` in the AIP repository. It
ships with 23 tests, one of which (`receipt.test.js`) replays
exactly this third-party verification procedure and asserts
that the chain verifies cleanly and that "where did the milk
come from?" can be answered from the log alone.

---

## 3. The audit chain

This is the section that earns the rest of the document its
keep. Read it first; the handshake, the routing rules, and
the conformance levels are all in service of producing the
artifact this section defines.

Every state-changing action in an AIP session — every
handshake message, every task, every result, every error, every
key rotation, every routing decision — produces a signed
AuditEntry. The AuditEntries form a cryptographic hash chain
that makes retroactive tampering detectable. A third party
with the log file and the writing agent's public key can
verify the chain in linear time, with no other inputs.

### 2.1 The shape of an entry

```json
{
  "entryId":   "0190f3a4-c2d9-7f4a-b6b2-4d708e9f0a1b",
  "sessionId": "9b3e2a4f5b6c7d8e9f0a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0c1d2",
  "taskId":    "0190f3a4-9e7b-7c2d-a4f0-2b5e6c7d8e9f",
  "eventType": "TASK_COMPLETE",
  "actorAgentType": "RESEARCHER",
  "actorDid":  "did:aip:RESEARCHER:nbvy3orkqwmcz7d2",
  "summary":   "Research task completed, confidence 0.84",
  "payload":   { ... event-specific ... },
  "aipVersion": "1.1.0",
  "issuedAt":   "2026-07-01T12:04:12.441Z",
  "previousHash": "ab3f2e1a4c5d6e7f8a9b0c1d2e3f4a5b6c7d8e9f0a1b2c3d4e5f6a7b8c9d0e1f",
  "entryHash":    "cd4e3f2b5d6e7f8a9b0c1d2e3f4a5b6c7d8e9f0a1b2c3d4e5f6a7b8c9d0e1f2a",
  "signature":    "z3JpYXNkbGZramZzZGdma2pzZGdma3NkZmtzZGZqbHNlZmtsanNm..."
}
```

The first entry in a session has `previousHash: null` (the
chain's anchor). Every subsequent entry's `previousHash`
equals the prior entry's `entryHash`. The `entryHash` is
SHA-256 of the canonical-JSON (RFC 8785) form of the entry
body (everything except `signature`). The `signature` is
Ed25519 over the same canonical form, under the writing
agent's current private key.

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

   Figure 1. A fragment of an AIP audit chain. Each entry's
   `previousHash` equals the prior entry's `entryHash`.
```

### 2.2 Who holds the log, and who verifies

The audit chain is a **local artifact of the agent that wrote
it**. Each agent maintains its own JSONL log on its own host
filesystem; the two logs of a two-party session are
independent files in independent locations. There is no
third party that hosts, aggregates, or witnesses the log.
There is no transparency log, no Merkle anchor, no
certificate-authority analog. **The math is the witness.**

A verifier is anyone who has obtained a copy of the log. That
can be the agent that wrote it, the other party in the
session, a regulator, an arbitrator, or a future reader years
later. The verifier needs three things, and only three things:

- the JSONL log file,
- the writing agent's public key (published in the
  `verificationMethod` array of the AgentDID document, per §4),
- the ability to call `verifyChain(sessionId)` — or,
  equivalently, to recompute each `entryHash`, walk the
  `previousHash` links, and verify each Ed25519 signature by
  hand.

The verifier does **not** need a network connection. The
verifier does **not** need access to the counterparty's log.
The verifier does **not** need to trust the agent that wrote
the log — the trust is in the signatures, not in the writer.
The verifier does **not** need a timestamp authority, a
notarization service, or a consensus mechanism. Verification
is a pure function of the log file and the agent's public
key.

What the verifier learns, after `verifyChain` returns success,
is narrow and precise: for every entry in the session, *who*
wrote it (the signature binds it to one specific Ed25519 key,
which is bound to one specific `AgentDID`); *what* the entry
claims happened (the entry body); and *that the chain has not
been altered* since each entry was written. The verifier does
**not** learn the substance of the messages that produced the
entries — the audit log records that a delegation happened,
not the data the delegation returned. The data itself is in
the signed envelopes, which the parties may or may not choose
to share depending on their privacy configuration.

### 2.3 The verification procedure

A verifier walks the log from the first entry of a session —
identified by `previousHash: null` and typically an event type
of `SESSION_OPEN` — to the last entry, and for each entry
confirms three things:

1. The Ed25519 `signature` is valid for the canonical-JSON
   (RFC 8785) form of the entry body, given the writing
   agent's public key.
2. The `entryHash` equals a fresh SHA-256 of the same
   canonical body.
3. The `previousHash` equals the previous entry's
   `entryHash`, or is `null` for the first entry of the
   session.

If any of the three checks fail, the chain is broken at that
entry. `verifyChain` returns the first inconsistent entry and
the corresponding error code (`SIGNATURE_VERIFICATION_FAILED`,
`AUDIT_HASH_MISMATCH`, or `AUDIT_CHAIN_BROKEN`). A broken chain
is unambiguous evidence of tampering or forgery: there is no
plausible way to break a check by accident, because the
canonical-JSON form is deterministic and the cryptography is
deterministic.

The walk is O(n) in the number of entries. For a typical
multi-step session of a few dozen entries, verification is
sub-millisecond on commodity hardware. Even at the
`AUDIT_RETENTION_DAYS` upper bound, a 365-day session log is
well within the time budget of an interactive compliance
review.

### 2.4 What verification does and does not protect against

The chain protects against retroactive tampering with a log
that has left the writer's possession, and against forgery of
entries (because the signature binds each entry to the
writing agent's key at the time of writing). It does **not**
protect against an agent whose private key is compromised at
the time of writing — that agent can sign fraudulent entries
and the chain will verify cleanly. Key compromise is a
separate problem handled by key rotation per §4, where the
DID stays stable across key rotations but the verification
key changes, with a 24-hour grace period for in-flight
sessions under the old key.

The chain also does **not** protect against an agent that
refuses to write an entry. The `MessageEnvelope` protocol
gives the counterparty an independent signed record of every
cross-boundary action, so a writer that omits an audit entry
cannot suppress the corresponding fact — the other party's
envelope collection still attests to the action. The
asymmetry is deliberate: agents cannot retroactively deny
what they sent, and they cannot retroactively deny what they
received.

The chain also does **not** enforce or check timestamp
monotonicity. The `issuedAt` field is the writing agent's
claim about wall-clock time, not a protocol assertion;
monotonicity is out of scope, and deployments that need it
layer it on top.

### 2.5 `issuedAt` is a writer claim — and that is a footgun

The technical position in §3.4 is correct: `issuedAt` is the
writer's claim, signed by the writer, and the protocol
vouches for the claim's integrity (the timestamp was not
modified after the entry was written) but not for its
truth (the wall-clock time at signing was, in fact, the
time the entry was written). This is the same epistemic
status as a self-signed photograph with a date burned in:
the date is part of the artifact, and you can verify the
artifact is intact, but the date is the photographer's
assertion.

The practical position is more dangerous. A non-technical
reader of a log — a regulator, a lawyer, a customer
support agent, a journalist — will treat the timestamps
as if the protocol vouched for them, because the
timestamps are *in the same place* as the things the
protocol does vouch for. A log full of `MESSAGE_OBSERVED`
at `2026-07-01T12:00:00.000Z` followed by
`KEYWORD_EXTRACTED` at `2026-07-01T12:00:00.044Z` looks
like a timeline. It is *a* timeline — the writer's
timeline — but a reader will not know that, and a
disputing party will use it as if the reader had no need
to know.

This paper will get burned by this. The honest
mitigations are:

1. **Optional signed timestamp binding.** A deployment
   that needs defensible timestamps can attach a
   detached RFC 3161 timestamp token (from a trusted
   TSA) or a transparency-log anchor to the entry, both
   outside the `issuedAt` field. The `issuedAt` field
   remains the writer's claim; the binding is the
   third-party assertion. v1.1 specifies a `tsaBinding`
   field on the entry that, when present, contains the
   detached token. Verifiers MUST treat the presence of
   `tsaBinding` as upgrading the timestamp's status
   from "writer claim" to "writer claim + third-party
   witness."
2. **Move `issuedAt` to a signed sidecar.** A more
   invasive option: keep the entry body unsigned-w.r.t.
   timestamps, sign the timestamps separately, and let
   the sidecar carry them. This is the cleaner
   architectural answer but it breaks the wire contract
   for v1.1 deployers.

v1.1 takes option (1) and explicitly does not take
option (2). The wire contract is preserved. Deployments
that care about defensible timestamps add the
`tsaBinding` field; deployments that do not care
continue to ship `issuedAt` as a writer claim. The
paper-level recommendation to implementers is: **if
your log will be read by anyone outside your team,
default to binding the timestamps.** A reader's first
mental model will assume the protocol vouched for
them, and you cannot afford that assumption to be
wrong.

### 2.6 Cross-party reconciliation

A two-party session produces two independent logs, one per
agent. The two logs share the `sessionId` (derived from the
handshake nonces, per §5) and the `taskId` (assigned by the
initiator and carried in every related envelope). A third
party that obtains both logs can reconstruct the full
collaboration by walking each chain independently,
confirming each is intact, and matching entries across logs
by `sessionId` and `taskId`. Reconciliation is a reproducible
procedure: it requires no trust in either writer and no shared
infrastructure.

The cryptographic checks (signatures plus hash links)
establish the **causal** timeline of each side — the order in
which entries were written relative to one another. They do
not establish a **wall-clock** timeline. The two are
different: a reader who wants to know which of two entries
from different logs came first in absolute time is reading
the `issuedAt` fields, which are the writing agents' claims
about wall-clock time, not protocol assertions (per §3.4).
The two timelines can disagree without any cryptographic
break — a clock skew, an NTP correction, or a deliberate
timestamp manipulation would show up as a wall-clock
discrepancy, while the chain on each side still verifies
cleanly. Reconciliation does not require a synchronized
clock; it does require a careful reader who treats the two
timelines as distinct properties.

This is the property that lets a regulator, an arbitrator,
or a future reader answer the question "what actually
happened" without having been present, without trusting
either agent, and without depending on a third party that
hosted the evidence. The two logs are sufficient; the math
is sufficient; the writer is not required to be trusted.

### 2.7 Retention

Minimum retention: 365 days for standard events.
`PRINCIPAL_VETO` events are retained for 1 year;
`KEY_ROTATION` events for 2 years. Removal of an entry before
its retention period elapses returns
`AUDIT_LOG_RETENTION_VIOLATED`. Agents expose a signed audit
export endpoint that returns a session-filtered view of the
chain for compliance review.

---

## 4. Agent identity

Every AIP-conformant agent is identified by a W3C-style
Decentralized Identifier (DID) of the form:

```
did:aip:<agent-type>:<random-id>
```

The `<agent-type>` is one of a small set of registered codes
— `RESEARCHER`, `BUILDER`, `REVIEWER`, `DEPLOYER`, `ROUTER`,
and `EXECUTOR`. The `<random-id>` is a base32-encoded 128-bit
random value generated at agent provisioning. An example:

```
did:aip:RESEARCHER:nbvy3orkqwmcz7d2
```

The AgentDID document is a JSON object that declares the
agent's public key, its capability vector, and lifecycle
timestamps:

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

The **capability vector** is the agent's self-declared
advertisement of what kinds of tasks it can perform. It is
a self-claim, and it remains a self-claim through the
handshake. The handshake (§5) verifies the agent's
*identity* and intersects the *requested* and *offered*
capabilities, but it does not, and cannot, verify that the
agent performs any capability well. The gap between "I
claim `research.deep`" and "I do `research.deep` well" is
real, and addressing it is the work of a capability-reputation
layer that is out of scope for v1.1. See §5.1 for the full
treatment.

A capability identifier is a dot-namespaced string of the
form `<domain>.<verb>[.<modifier>]` — for example
`research.deep`, `build.code`, `review.audit`,
`deploy.package`. The full set of registered capabilities is
the capability registry.

The verification key in the AgentDID is the same key that
signs every audit entry the agent writes. The chain of trust
is: AgentDID → verification key → every entry's `signature`.
A third party that has the log file and the AgentDID can
verify every entry. A third party that has only the log file
cannot, because the public key is not in the log — the
`actorDid` is, but resolving that DID to a key is an external
operation.

Keys are Ed25519. They can be rotated by updating the
`verificationMethod` array; the DID itself does not change, so
the agent's identifier is stable across key rotations. A
24-hour grace period applies to in-flight sessions
established under an old key; after the grace period the old
key is invalid and any message signed by it is rejected with
`KEY_REVOKED`. A key revocation is itself a `KEY_ROTATION`
audit entry, so the chain records the moment of trust
transfer.

---

## 5. The handshake

Before any task is exchanged, the two agents run a two-message
handshake. The handshake is the *cause*; the audit chain is
the *effect*. The handshake exists to (a) establish a
cryptographically identified session between the two agents,
(b) declare and intersect their capability vectors, and (c)
emit the `SESSION_OPEN` audit entry that anchors the chain.

The default handshake is the **lightweight** variant. The
optional **zero-knowledge** variant is for sessions that need
cross-epoch unlinkability of the principal — for example, a
regulated workflow where the verifier must not be able to
correlate two sessions as belonging to the same human. Most
deployments do not need this. AIP does not require it for
conformance at any level.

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
       |     "lightweight": true,        |
       |     "principalClaim":           |
       |       <signed JWT-style claim>  |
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

   Figure 2. The AIP lightweight handshake (default). Two
   messages establish a session and anchor an audit chain.
   The ZK variant replaces the principalClaim with a proof
   over a nullifier (§8.3) for sessions that need
   cross-epoch unlinkability.
```

The **capability-intersection gate** is enforced at the
REPLY. The initiator's `requestedCaps` is the set of
capabilities the upcoming task needs. The responder declares
the subset it actually supports. The REPLY's `matchedCaps` is
the intersection. If the intersection is empty, the responder
must REJECT with `rejectionReason:
"CAPABILITY_VECTOR_MISMATCH"` and a `missingCapabilities`
list.

The **lightweight principal claim** is a signed JWT-style
assertion: the principal's identifier (or a stable reference
to one) signed by the issuing identity provider, presented
inside the `HANDSHAKE_OFFER`. The responder verifies the
signature on the claim against the issuer's published key
and accepts the session. The privacy property is the
ordinary web-PKI property: a session is bound to an
authenticated principal, but the principal is linkable
across sessions. For most agent-to-agent workflows — and
especially for personal-assistant workflows where the
principal is the user themselves and linkability is
desirable — this is the right property to have. The
zero-knowledge variant (§8.3) exists for cases where it is
not.

A **session** is identified by a SHA-256 hash of the four
values `(initiator DID, responder DID, initiator nonce,
responder nonce)`. All subsequent messages in the session
carry this `sessionId`. The session expires after
`sessionTtl` seconds (default 24 hours); agents must
re-handshake to extend.

If the responder returns `decision: "reject"`, the session is
closed and no task exchange occurs. Common rejection reasons
include `CAPABILITY_VECTOR_MISMATCH`,
`HANDSHAKE_OFFER_EXPIRED`, `VERSION_NOT_SUPPORTED`, and
`HANDSHAKE_TIMEOUT`.

### 5.1 What the handshake establishes (and what it does not)

The honest way to read the handshake is as a *gate on
identity and surface*, not a *gate on adherence*. After a
successful handshake, the responder has established three
things and only three things:

- **Identity**: the agent at the other end of the
  connection is bound to the Ed25519 public key published
  in its AgentDID document, and that key is not on a
  revocation list.
- **Capability surface**: the agent has *declared* that it
  supports the matched capability set. The declaration is
  signed (the `HANDSHAKE_OFFER` and `HANDSHAKE_REPLY` are
  signed envelopes), so the agent cannot retroactively
  deny what it claimed.
- **Session anchor**: the `SESSION_OPEN` audit entry is
  written and a `sessionId` is bound to the handshake
  nonces.

The handshake does **not** establish that the agent will
perform the matched capabilities correctly, in a timely
fashion, or in good faith. A malicious or buggy agent can
pass the handshake, return a `RESULT` envelope that verifies
cleanly (because the chain only attests to *what the agent
said it did*, not whether the result was correct), and walk
away. The `RESEARCHER` in §1.2's table is in scope for AIP
v1.1; the *quality* of its research is not.

This is the gap the protocol does not close, and it is the
gap a real deployment will hit first. AIP v1.1 does not
solve it. Three design directions are visible, all
deferred to v1.2:

- **Capability reputation**: a signed, append-only record
  of past `RESULT` envelopes and peer ratings, queryable
  by DID. Closes the gap by making past behavior
  inspectable.
- **Third-party attestations of past work**: external
  issuers (other agents, regulator-supervised reviewers,
  certification bodies) sign attestations about specific
  agents' prior outputs, which become part of the
  AgentDID document.
- **Scoring against held-out benchmarks**: an agent
  shipping a `benchmark.signed` entry that proves it
  passed a published evaluation; a verifier can check
  the benchmark and the entry against each other.

A soft answer in a paper is better than silence on this
point. The protocol specifies how agents talk; the
ecosystem above the protocol is responsible for how agents
are *trusted to do what they said*. A reasonable deployment
will treat the capability vector as a hint and the audit
log as a history, and will make its adherence decision
*outside* the AIP wire — exactly the way a hiring decision
is made outside the resume format.

If you are evaluating AIP for a high-stakes workflow and
the absence of an adherence layer is a blocker, the
correct response is to wait for v1.2, or to layer a
reputation system on top now and not pretend that v1.1
solves the problem.

---

## 6. Messages

Every AIP message is wrapped in a MessageEnvelope. The
envelope is the wire contract; nothing else is.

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

The `signature` is computed over the **canonical JSON
serialization** (RFC 8785) of the envelope minus the
`signature` field itself, using the sender's current Ed25519
private key. The verifier computes the same canonical form
and checks the signature against the public key in the
resolved AgentDID document.

A receiver rejects an envelope that:

- has an unsupported `aipVersion`,
- has a malformed or missing `signature`,
- has `issuedAt` more than 5 minutes in the past or 60
  seconds in the future (clock-skew window),
- has a duplicate `envelopeId` within the same session, or
- is missing any required field for its declared
  `messageType`.

Ten message types are defined. Each is normative; agents
MUST reject unknown types with `UNKNOWN_TASK_TYPE` (or the
appropriate code from the registry).

| Type                | Direction             | Purpose                                 |
|---------------------|-----------------------|-----------------------------------------|
| `HANDSHAKE_OFFER`   | initiator → peer      | Open a session                          |
| `HANDSHAKE_REPLY`   | peer → initiator      | Accept or reject the session            |
| `TASK`              | requester → responder | Delegate a unit of work                 |
| `RESULT`            | responder → requester | Return a typed result                   |
| `ERROR`             | any → any             | Report a structured error               |
| `AUDIT`             | any → log sink        | Forward an audit entry                  |
| `ROUTING_DECISION`  | router → log sink     | Record a routing decision (per §8)      |
| `KEY_ROTATION`      | agent → peers         | Announce a new signing key              |
| `REVOCATION`        | agent → peers         | Mark a previous key as compromised      |
| `ACK`               | recipient → sender    | Acknowledge receipt                     |

When a peer receives a `TASK`, `RESULT`, or `ERROR` envelope,
the recipient MUST send a `ACK` envelope within `T_ms = 1500`
ms, referencing the original by `envelopeId`. If the sender
does not receive an ACK within `T_ms`, it retries with
exponential backoff (1.5s, 3s, 6s, 12s, 24s). After 5 failed
retries the sender emits `TRANSPORT_TIMEOUT` and terminates
the session.

---

## 7. Tasks and results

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

`status` is one of `success`, `partial`, or `failed`. A
`partial` result indicates the responder finished early
(timeout, budget); the payload SHOULD include enough state
for the requester to resume. A `failed` result is paired with
an `ERROR` envelope (or a non-null `errorCode` on the result)
explaining why.

The `idempotencyKey` makes retries safe. A responder that has
already processed this key returns the previously-computed
result without re-executing. Keys are scoped per session.

The `delegationChain` is an ordered list of DIDs documenting
the chain of agent-to-agent delegation that produced this
task. A responder validates each link before beginning
execution; a gap or forgery is grounds for rejection with
`DELEGATION_CHAIN_INVALID`. The chain depth MUST NOT exceed
`MAX_DELEGATION_DEPTH_DEFAULT` (5); exceeding this returns
`DELEGATION_CHAIN_DEPTH_EXCEEDED`.

If a task requires human approval, the `requiresHumanApproval`
flag is set and the orchestrator surfaces the task to the
principal's review queue before execution. If the principal
does not respond within the approval timeout, the task
transitions to `VETOED` state (not `FAILED`); the veto gate
is absolute.

---

## 8. Privacy by default

AIP is privacy-preserving by construction. The structural
rules in this section are what make the receipts story
defensible: an audit log is only as private as the data that
flowed in, and AIP's privacy story is that the *data* was
already constrained to stay local before any envelope was
signed.

### 8.1 Routing precedence

When a task is dispatched, the routing layer classifies the
data as one of three classes:

- `personal` — identifies or re-identifies a specific natural
  person,
- `mixed` — contains some personal signals alongside
  non-personal context, or
- `public` — no personal signals.

Classification MAY come from the application, a classifier
component, or an explicit assertion from the dispatcher.

For every dispatch, the router applies the following
precedence in order. The first rule that matches wins.

1. **`dataClass === 'personal'` → FORCE local.** No override,
   no global mode, no budget, no provider outage may lift a
   personal dispatch to cloud. This is structural, not a
   toggle. It is the rule that implements "your phone, your
   rules" at the protocol level.
2. **Per-topic override** (if set AND not personal) →
   applies. An override of `mode = 'local'` routes local;
   `mode = 'hybrid'` routes per rule 4.
3. **Global mode === 'local'`** (and no hybrid override) →
   local everywhere.
4. **Global mode === 'hybrid'` AND `dataClass ∈ {public,
   mixed}`** → cloud if enabled AND budget allows.
5. **Cloud unreachable or budget exceeded** → fallback to
   local. The fallback MUST be logged as a
   `ROUTING_DECISION` AuditEntry with `fallback: true`.

Every routing decision MUST emit a `ROUTING_DECISION`
AuditEntry containing the session, agent, topic, data class,
global mode, provider, model, endpoint, reason, and storage
binding. A privacy guarantee that is not visible in the
audit log is not a guarantee — the structural rule only
holds if its enforcement is in the chain.

### 8.2 Why routing precedence is the privacy layer

The other candidate for "the privacy mechanism" is the
principal attestation in the handshake (§5). That is
attestation, not privacy. It binds a session to a principal;
it does not keep the principal's data out of the cloud. The
data-flow rule — "personal forces local" — is the privacy
rule. A signature on a message does not keep the message
local. A routing precedence does.

This is why AIP does not lead with zero-knowledge proofs, and
why this section is shorter than the audit-chain section
above. The structural rule is small and absolute: a
`personal` classification cannot be routed to cloud under
any condition. The audit log records every routing decision,
including every fallback, so a verifier can confirm that the
rule was actually enforced. That is the whole privacy
mechanism. Everything else is layered on top.

### 8.3 Optional: zero-knowledge attestations

For sessions that need cross-epoch unlinkability — meaning
the verifier must not be able to correlate two sessions as
belonging to the same human principal — the `LIGHTWEIGHT`
principal claim in the `HANDSHAKE_OFFER` can be replaced
with a zero-knowledge proof. The proof is constructed over
the BN254 scalar field, with the principal's identifier
hashed and committed before the session begins. The
commitment is recorded in the AgentDID document.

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
   (`halo2-bn254-ipav1` normative; `groth16-bn254-v1`
   permitted per §A.2 of the full specification).
2. The ceremony identifier in the attestation metadata
   matches a registered AIP ceremony.
3. The `nullifier` has not been seen by this verifier for
   the current `epoch` (use-once property).
4. The `epoch` is within the freshness window.

The **nullifier** is the privacy anchor. It is a
deterministic function of `(principal_id_hash, epoch)` that
is unlinkable across epochs: the same principal in a
different epoch produces a different nullifier. A verifier
maintains a nullifier set per epoch and rejects any proof
whose nullifier is already present. The principal's raw
identifier never crosses the wire.

ZK attestations are **not** part of Core, Extended, or Full
conformance. They are a protocol-optional layer that a
deployment can adopt without changing the wire contract.
Implementations that need cross-epoch unlinkability turn
the `lightweight: true` flag in `HANDSHAKE_OFFER` to
`lightweight: false` and include a `principalProof` field
instead of `principalClaim`.

---

## 9. Workflows and OPAL

For multi-step, multi-agent work, AIP defines a
WorkflowEnvelope: a directed acyclic graph (DAG) of
TaskEnvelopes with explicit dependencies, failure handling,
and approval gates.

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

   Figure 3. The workflow state machine. A step that
   requires human approval transitions to
   AWAITING_APPROVAL and is held there until the principal
   decides. A VETOED step is terminal.
```

A step that requires human approval transitions to
`AWAITING_APPROVAL` and is held there until the principal
decides. A `VETOED` step is terminal and may not be retried
without explicit re-authorization. A `COMPLETE` step that is
re-presented (with the same `idempotencyKey`) is not
re-executed; the prior result is returned.

The canonical execution pattern for an orchestrator agent is
the **OPAL cycle**:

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

OPAL is the AIP protocol-level workflow primitive. Any
orchestrator agent MAY add domain-specific phases; the
canonical four MUST be preserved for interop.

---

## 10. Conformance

An implementation is AIP-conformant at one of three levels.
Each level is a strict superset of the preceding.

| Level     | Required sections                                        |
|-----------|----------------------------------------------------------|
| **Core**  | §3 audit chain, §4 identity, §5 lightweight handshake, §6 messages, §8 routing precedence, error registry |
| **Extended** | Core + §7 tasks/results, delegation chains, capability registry |
| **Full**  | Extended + §9 workflows and OPAL, key rotation/revocation, signed audit export |

The zero-knowledge attestation layer (§8.3) is **not** part
of any conformance level. It is a protocol-optional
mechanism for deployments that need cross-epoch
unlinkability, and adopting it does not change the
conformance level of an implementation.

A Core-conformant agent can participate in a session:
lightweight handshake, exchange TASK/RESULT/ERROR envelopes,
enforce routing precedence, and produce a verifiable audit
chain. An Extended agent also handles delegation chains and
the capability registry. A Full agent implements the complete
specification including workflows, OPAL, and key management.

The reference implementation `@aip-protocol/aip` is
published under the Apache License 2.0 and ships the Full
conformance level. Conformance is self-tested: an
implementor runs a test harness against their agent endpoint
and produces a structured compliance report.

A reference Core-conformant implementation, demonstrating
the receipts property with a small personal-assistant
workflow, ships at `examples/openclaw/shopping-list/`. It is
the recommended starting point for new implementors: small
enough to read in an evening, large enough to exercise every
section of this paper at Core level.

### 10.1 On the licensing stance (a note for dependency reviewers)

A CTO evaluating dependencies looks at the license before
the spec, which is the right order — the license is what
governs the integration. The licensing decision for AIP is
deliberate and is worth stating up front.

- **The specification is CC BY 4.0.** Anyone can read it,
  implement against it, fork it, or write a competing
  implementation. The wire contract is the moat; the
  specification's job is to be the public, citable
  reference for that wire contract. The reference
  implementation is downstream of the spec, not the
  other way around.
- **The reference implementation is Apache License 2.0.**
  This is a deliberate adoption choice, not an oversight.
  A protocol is only as useful as the stacks that ship it,
  and the stacks that ship it are the ones whose license
  reviews pass. Apache 2.0 is the most widely accepted
  permissive license in the dependency-review ecosystem:
  no copyleft, an explicit patent grant, and the
  compatibility surface that enterprise procurement and
  most CNCF-style governance programs already accept. The
  goal is to make the path from "AIP looks interesting"
  to "AIP is in our stack" as short as possible. The
  reference implementation is one implementation; making
  it the easiest one to adopt is the point.
- **The implementation is downstream; the spec is the
  moat.** If a competing implementation — under any
  license, including a commercial one — is wire-compatible
  with the spec, the protocol is still AIP and the spec
  is still the canonical reference. The reference
  implementation's value to the project is its clarity
  and its fitness as a teaching artifact (the
  `examples/openclaw/shopping-list/` build exercises every
  Core invariant in under 1,000 lines), not its lock-in
  value. The spec is what is being protected, and the
  spec is CC BY 4.0.
- **The choice is reversible in either direction.** The
  reference implementation is one implementation. Other
  implementations — and there will be others — can ship
  under any license their authors choose, including
  AGPL, BSL, MIT, or commercial. The conformance test
  suite (§10) verifies wire compatibility, not license.
  A team that wants to adopt AIP in a stack that bans
  permissive licensing can do so by writing or
  commissioning a copyleft implementation; the protocol
  is unchanged.

A reasonable heuristic for a dependency reviewer: the
spec is free for you to implement against, in any
language, under any source license you prefer. The
reference implementation is Apache 2.0 and can be vendored
into a closed-source hosted service without republishing
modifications. If Apache 2.0 is a problem for your
stack, the answer is "ship a different implementation
under your preferred license," not "don't ship AIP."

---

## 11. Conclusion

AIP defines a wire-level protocol for autonomous software
agents to identify, trust, exchange work, and account for
their actions. The core invariants are: every message is
signed; every session is established through a
capability-intersecting handshake; every state-changing
action produces a signed, hash-chained audit entry; every
routing decision is itself an audit entry; every personal
data dispatch is forced local by structural routing
precedence. The audit chain is held locally by the agent
that wrote it and is verified locally by anyone who has a
copy. No third party is in the loop, because the math is the
witness and the log is the receipt.

AIP is openly documented and freely implementable. The
specification is published under CC BY 4.0. The reference
implementation `@aip-protocol/aip` is published under
the Apache License 2.0. Any developer can build an AIP-conformant
agent. Any two AIP-conformant agents can interoperate
regardless of their underlying model, runtime, or
deployment.

The trust model is layered. The root of trust for a personal
agent is the user's local machine, hardware key, and session
authorization. AIP is the receipts layer that sits between
those roots and the rest of the world, producing a
verifiable, portable trail of what happened. The handshake
brings the session into being; the log records it; the math
lets a future reader trust it. The protocol is not trying to
replace the operating system. It is trying to give the
operating system a way to keep its promises.

This is the seventh protocol layer. Below it: transport,
identity, signing. Above it: orchestrators, workflows,
applications. AIP is the layer that crosses the agent
boundary, in either direction, in a way that is verifiable,
auditable, and private by default.

---

## References

1. W3C. *Decentralized Identifiers (DIDs) v1.0.* W3C
   Recommendation, 19 July 2022.
   <https://www.w3.org/TR/did-core/>
2. J. Bradley, P. Hunt, M. Jones, H. Tschofenig. *RFC 8785:
   JSON Canonicalization Scheme (JCS).* IETF, 2020.
3. S. Josefsson, J. Schaad. *RFC 8032: Edwards-Curve
   Digital Signature Algorithm (EdDSA).* IETF, 2017.
4. E. Rescorla. *RFC 8446: The Transport Layer Security
   (TLS) Protocol Version 1.0.* IETF, 2018.
5. S. Bradner. *RFC 2119: Key words for use in RFCs to
   Indicate Requirement Levels.* IETF, 1997.
6. AIP. *Full normative specification.*
   `docs/aip-v1.0-spec.md`, v1.0.2.
7. AIP. *Reference implementation.* `@aip-protocol/aip`,
   Apache License 2.0.
8. AIP. *OpenClaw shopping-list example (Core-conformant
   reference).* `examples/openclaw/shopping-list/`,
   Apache License 2.0.

---

*AIP v1.1.0 — Specification — 2026-07-05*
