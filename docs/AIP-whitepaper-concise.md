# AIP: An Agent Interoperability Protocol

**Version 1.1.0  -  2026-07-06**
**Status:** Public Specification

## Abstract

AIP is a wire-level protocol for two autonomous software
agents to discover each other, establish mutual trust, exchange
a typed unit of work, receive a typed result, and produce a
**signed, hash-chained, locally-held audit log** of every
action. The audit log is the artifact the protocol exists to
produce. It is verifiable by a third party with nothing more
than the log file and the writing agent's public key, in
linear time, with no network access. The cryptographic
primitives are Ed25519 signatures and SHA-256 hashes. A
zero-knowledge attestation layer is available for high-stakes
sessions that need cross-epoch unlinkability, but is not
required for conformance and not part of the default path.
AIP is openly documented; the specification is published
under CC BY 4.0 and the reference implementation under
Apache License 2.0. Any developer can build an AIP-conformant
agent, and any two AIP-conformant agents can interoperate
regardless of their underlying large language model, runtime,
or deployment architecture.

---

## 1. The idea

An autonomous software agent is a program that takes a goal,
makes a plan, calls tools, and produces an output. Many such
agents exist. They are built by different teams, on different
runtimes, with different model backends, and they live in
different deployment environments. There is no standard for
them to talk to each other, and there is no standard for the
record of what they did.

AIP addresses the second gap before the first. The protocol's
centerpiece is the **audit chain**: a per-host JSONL file in
which every state-changing action an agent takes  -  every
handshake, every task, every result, every error, every
routing decision, every key rotation  -  is recorded as a signed
entry whose hash links to the prior entry in the same session.
A third party that obtains a copy of the file can verify the
chain, and only the chain, with no help from the agent that
wrote it. **The math is the witness.**

AIP targets long-running, multi-step, privacy-sensitive
autonomous workflows where trust between peers must be
cryptographically verified before any work is exchanged, every
action must produce an auditable record, the principal's
personal data must not be exposed to remote agents without
explicit consent, and the human principal retains absolute
veto authority over any consequential action. AIP does not
target simple synchronous API calls, stateless function
invocations, or single-turn LLM completions. Those use cases
are well-served by existing protocols.

The protocol sits above transport (HTTPS, WebSocket),
identity (W3C DIDs), and signing (Ed25519). It does not
specify how an agent reasons, only how it communicates, and
only how it accounts for what it communicated.

---

## 2. An example: the family shopping list

A family is texting about groceries. The messages are
inconsequential, the people are trusted, and the only agent in
the loop is a small assistant that watches the chat, picks out
"we need milk" and "add eggs to the list", and writes a
shopping list. There is no adversary in the story. There is no
regulator. There is no blockchain. There is no third-party
witness.

What there is on the assistant's host? A local JSONL log.
For every message the assistant saw, several audit entries are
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
did not have to be there. **The log is the receipt. The math
is the witness.**

A third party  -  a partner, a regulator, a future you  -  does
not have to run the assistant to verify the chain. The third
party imports `verifyChain(sessionId)`, points it at the JSONL
file, and the verification function walks the chain, checks
every signature, and confirms the hash links. That is the
whole contract. No network call. No trust in the writer. No
external timestamp authority. The log file and the writer's
public key are enough.

A complete, runnable version of this example lives at
`examples/openclaw/shopping-list/` in the AIP repository. It
ships with 23 tests, one of which (`receipt.test.js`) replays
exactly this third-party verification procedure and asserts
that the chain verifies cleanly and that "where did the milk
come from?" can be answered from the log alone.

---

## 3. What AIP is, and is not

AIP is:

- a **normative wire contract** for the messages two agents
  exchange,
- a **normative shape** for the audit entries those messages
  produce, and
- a **normative verification procedure** for the chain those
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
- a privacy silver bullet. The structural rules in §6
  (routing precedence, "personal forces local") do real work,
  but they constrain a single layer of the stack. The trust
  root for a personal agent is the user's local machine,
  hardware key, and session authorization  -  AIP is the
  receipts layer that sits between those roots and the rest
  of the world, producing a verifiable, portable trail of
  what happened.

---

## 4. Competitive positioning

AIP is the envelope-and-attestation layer. A2A, MCP, ACP, and
OAuth are adjacent layers (agent discovery, model-to-tool
integration, agent conversation semantics, and HTTP
authorization respectively). The two are complementary, not
competing  -  a reasonable deployment uses A2A discovery to
bootstrap an AIP session, exposes MCP tools through an
AIP-gated channel, carries ACP-style performatives as the
envelope body, and authorizes the result via an OAuth-issued
bearer token.

| Protocol / work          | What it is                              | What AIP adds                                                       |
|--------------------------|-----------------------------------------|---------------------------------------------------------------------|
| Google A2A               | Agent-to-agent task cards & discovery   | A tamper-evident audit; a session leaves verifiable proof of what was exchanged |
| Anthropic MCP            | Model calling local tools over JSON-RPC | Peer-to-peer trust, capability negotiation, and a signed receipt for every action |
| FIPA-ACL                 | 1990s academic standard for agent message *meaning* (performatives like INFORM, REQUEST, REFUSE) | A modern wire binding with signing, identity, and audit |
| ACP (Agent Communication Protocol) | IETF-track modern binding of FIPA-ACL to HTTP+JSON | Signed envelopes, capability-intersecting handshake, hash-chained audit, and "personal forces local" routing |
| OAuth 2.0 / JWT          | Bearer-token authorization for HTTP APIs | Messages that are end-to-end signed and auditable, not just authorized |
| W3C DIDs / VCs           | Decentralized identifiers & verifiable credentials | A working envelope, handshake, and audit layer built on top of DIDs |
| Signal / Noise pattern   | Authenticated key agreement for messaging | A private channel *and* a record of what was said, who approved it, and when |
| SPKI / Macaroons         | Capability-based authorization tokens   | Two-sided capability negotiation with per-envelope enforcement |
| Certificate Transparency | Hash-chained logs of TLS certificates    | The same construction, applied to session activity rather than certificate issuance |

**On ACP specifically.** ACP is the closest living ancestor to
AIP, and the honest way to describe the relationship is
*carry-over plus everything else*. Both AIP and ACP start from
the same observation that an agent message is not just a
payload  -  it has a *type* (a performative in the FIPA
tradition, a `messageType` in AIP) that the other side is
expected to handle. AIP carries forward that performative
vocabulary and adds what ACP left to the application: Ed25519
signing, the W3C DID identity model, the capability-
intersecting handshake, the hash-chained audit, the ZK
principal-attestation primitive, and the routing-precedence
privacy rule. A conformant AIP deployment can interoperate
with an ACP endpoint by carrying ACP performatives in the
`body` of AIP envelopes. The performative vocabulary
survives; the conversation now runs over a verifiable,
auditable, private channel rather than an unsigned JSON
request.

---

## 5. Architecture overview

A conformant AIP deployment has five layers. From the bottom
up: transport, identity, the lightweight handshake, the
envelope exchange, and the audit chain that records it all.
A sixth layer  -  the routing precedence rule  -  sits across the
envelope exchange and decides where the envelope physically
goes.

### 5.1 Identity  -  every agent has a DID

Every AIP-conformant agent is identified by a W3C-style
Decentralized Identifier of the form
`did:aip:<agent-type>:<random-id>`. The `<agent-type>` is a
short, uppercase, registered code (`RESEARCHER`, `BUILDER`,
`REVIEWER`, `DEPLOYER`, `ROUTER`, `EXECUTOR`). The
`<random-id>` is a base32-encoded 128-bit random value. A
complete example:

```
did:aip:RESEARCHER:nbvy3orkqwmcz7d2
```

The AgentDID document is a JSON object that declares the
agent's public key, its **capability vector** (the list of
task classes the agent claims to be able to perform), and
lifecycle timestamps. The capability vector is the agent's
self-claim  -  a declaration, not an attestation. AIP does not
verify the claim beyond checking that the agent signed for
it; whether the agent performs the capability *well* is
outside the protocol's scope.

### 5.2 The lightweight handshake  -  the default path

Before any task is exchanged, the two agents run a two-
message handshake. The default is the **lightweight** variant,
which works over an Apache 2.0-friendly signature surface
(Ed25519 over canonical JSON) and a signed JWT-style
principal claim. The ZK variant is for sessions that need
cross-epoch unlinkability of the principal and is described in
§5.5.

```
   Initiator                          Responder
       |                                  |
       |-- HANDSHAKE_OFFER -------------->|
       |   {                             |
       |     "initiatorDid":  "did:aip:...",
       |     "responderDid":  "did:aip:...",
       |     "purpose":       "...",
       |     "requestedCaps": [...],
       |     "offeredCaps":   [...],
       |     "lightweight":   true,
       |     "principalClaim": <signed JWT>
       |   }                             |
       |                                 |
       |<-- HANDSHAKE_REPLY --------------|
       |   {                             |
       |     "decision":     "accept",
       |     "matchedCaps":  [...],
       |     "sessionTtl":   86400,
       |     "responderNonce": "..."
       |   }                             |
       |                                 |

   Figure 1. The AIP lightweight handshake (default). Two
   messages establish a session and anchor an audit chain.
```

The handshake does three things and only three things:

- It **proves the responder's identity**  -  the responder
  signed the offer with the Ed25519 key in its AgentDID
  document, and that key is not on a revocation list.
- It **establishes the capability surface**  -  the responder's
  REPLY enumerates the intersection of the initiator's
  `requestedCaps` and the responder's self-declared
  `capabilityVector`. That intersection is the session's
  effective capability surface; any TASK outside the surface
  is rejected.
- It **anchors the audit chain**  -  a `SESSION_OPEN` entry is
  written, and a `sessionId` is bound to the handshake
  nonces.

A session is identified by `SHA-256(initiatorDid || responderDid
|| initiatorNonce || responderNonce)`. Sessions expire after
`sessionTtl` seconds (default 24 hours); agents must
re-handshake to extend.

The lightweight variant is the right default for most agent-
to-agent workflows, and especially for personal-assistant
workflows where the principal is the user themselves and
cross-session linkability is *desirable* (you want the
assistant to remember that the user who messaged today is
the same user who messaged yesterday). The ZK variant (§5.5)
exists for cases where linkability is the problem to be
solved.

### 5.3 Messages, envelopes, and the audit chain

Every AIP message is wrapped in a MessageEnvelope. The
envelope is the wire contract; nothing else is. Each envelope
carries an `aipVersion` field (currently `"1.1.0"`), a
`messageType` (one of ten registered types  -  see §7), a
`from` and `to`, a `sessionId`, an `issuedAt` and `expiresAt`,
a `body` (type-specific), and a `signature` field that is
Ed25519 over the canonical JSON of the envelope minus the
signature itself.

When an envelope flows over the wire, the receiving agent
writes an audit entry for it. The audit entry is a JSON
object with the same shape as a normal envelope payload plus
three chain fields: `previousHash` (the prior entry's hash,
or `null` for the first entry), `entryHash` (SHA-256 of the
entry body), and `signature` (Ed25519 over the entry body).
Every entry's `previousHash` equals the prior entry's
`entryHash`. The chain verifies in O(n) time with nothing
more than the log file and the writing agent's public key.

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

   Figure 2. A fragment of an AIP audit chain. Each entry's
   `previousHash` equals the prior entry's `entryHash`.
```

The chain is a **local artifact of the agent that wrote
it**. Each agent maintains its own JSONL log on its own
filesystem; the two logs of a two-party session are
independent files in independent locations. There is no
third party that hosts, aggregates, or witnesses the log.
There is no transparency log, no Merkle anchor, no
certificate-authority analog. The math is the witness.

### 5.4 The routing precedence rule

AIP is privacy-preserving by construction. The rule is small
and absolute: a `personal` classification cannot be routed to
cloud under any condition. The rule is enforced by the
router, not by the application; the route is decided by data
class, not by user preference or operator policy.

For every dispatch, the router applies the following
precedence in order. The first rule that matches wins.

1. **`dataClass === 'personal'` → FORCE local.** No
   override, no global mode, no budget, no provider outage
   may lift a personal dispatch to cloud. This is
   structural, not a toggle. It is the rule that implements
   "your phone, your rules" at the protocol level.
2. **Per-topic override** (if set AND not personal) →
   applies.
3. **Global mode === 'local'`** (and no hybrid override) →
   local everywhere.
4. **Global mode === 'hybrid'` AND `dataClass ∈ {public,
   mixed}`** → cloud if enabled AND budget allows.
5. **Cloud unreachable or budget exceeded** → fallback to
   local. The fallback MUST be logged as a
   `ROUTING_DECISION` audit entry with `fallback: true`.

Every routing decision MUST emit a `ROUTING_DECISION` audit
entry. A privacy guarantee that is not visible in the audit
log is not a guarantee  -  the structural rule only holds if
its enforcement is in the chain.

### 5.5 The ZK variant  -  optional, for cross-epoch unlinkability

For sessions that need **cross-epoch unlinkability**  - 
meaning the verifier must not be able to correlate two
sessions as belonging to the same human principal  -  the
lightweight `principalClaim` in the `HANDSHAKE_OFFER` can
be replaced with a zero-knowledge proof. The proof is
constructed over the BN254 scalar field, with the
principal's identifier hashed and committed before the
session begins. The commitment is recorded in the AgentDID
document.

The proof is verified per the following interface:

```
verify_principal_attestation(
    proof:         bytes,
    public_inputs: { commitment_root, issuer_did, epoch },
    nullifier:     bytes
) -> { valid: bool, error_code?: AIP_ERROR_CODE }
```

`valid: true` if and only if: (1) the proof verifies under
the registered proving system (`halo2-bn254-ipav1` normative;
`groth16-bn254-v1` permitted); (2) the ceremony identifier
matches a registered AIP ceremony; (3) the `nullifier` has
not been seen by this verifier for the current `epoch`
(use-once property); (4) the `epoch` is within the freshness
window.

The **nullifier** is the privacy anchor. It is a
deterministic function of `(principal_id_hash, epoch)` that
is unlinkable across epochs: the same principal in a
different epoch produces a different nullifier. A verifier
maintains a nullifier set per epoch and rejects any proof
whose nullifier is already present. The principal's raw
identifier never crosses the wire.

The ZK variant is **not** required for conformance at any
level. Implementations turn the `lightweight: true` flag in
`HANDSHAKE_OFFER` to `lightweight: false` and include a
`principalProof` field instead of `principalClaim`. The wire
contract is otherwise unchanged. Most deployments do not
need the ZK variant; the lightweight variant is the default
and is sufficient for personal-assistant workflows where
the principal is the user themselves and cross-session
linkability is desirable.

### 5.6 OPAL  -  the canonical orchestrator loop

For multi-step, multi-agent work, AIP defines a
WorkflowEnvelope: a directed acyclic graph of TaskEnvelopes
with explicit dependencies, failure handling, and approval
gates. The canonical execution pattern for an orchestrator
agent is the **OPAL cycle**:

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
       │   ACT    │  Dispatch TaskEnvelopes per the DAG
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

   Figure 3. The OPAL cycle. ORIENT  PLAN  ACT  LEARN,
   iterated continuously by an orchestrator agent.
```

OPAL is the AIP protocol-level workflow primitive. Any
orchestrator agent MAY add domain-specific phases; the
canonical four MUST be preserved in order for interop.

---

## 6. Conformance

An implementation is AIP-conformant at one of three levels.
Each level is a strict superset of the preceding.

| Level     | What it covers                                                |
|-----------|---------------------------------------------------------------|
| **Core**  | Audit chain, identity, lightweight handshake, messages, routing precedence, error registry |
| **Extended** | Core + tasks/results, delegation chains, capability registry |
| **Full**  | Extended + workflows and OPAL, key rotation/revocation, signed audit export |

The zero-knowledge attestation layer is **not** part of any
conformance level. It is a protocol-optional mechanism for
deployments that need cross-epoch unlinkability, and adopting
it does not change the conformance level of an
implementation.

The reference implementation `@aip-protocol/aip` is published
under Apache License 2.0 and ships the Full conformance
level. A reference Core-conformant implementation, the
shopping-list example from §2, ships at
`examples/openclaw/shopping-list/`. It is the recommended
starting point for new implementors: small enough to read in
an evening, large enough to exercise every section of this
paper at Core level.

### 6.1 On the licensing stance

- **The specification is CC BY 4.0.** Anyone can read it,
  implement against it, fork it, or write a competing
  implementation. The wire contract is the moat; the
  specification's job is to be the public, citable reference
  for that wire contract. The reference implementation is
  downstream of the spec, not the other way around.
- **The reference implementation is Apache License 2.0.**
  This is a deliberate adoption choice, not an oversight.
  Apache 2.0 is the most widely accepted permissive license
  in the dependency-review ecosystem: no copyleft, an
  explicit patent grant, and the compatibility surface that
  enterprise procurement and most CNCF-style governance
  programs already accept. The goal is to make the path
  from "AIP looks interesting" to "AIP is in our stack" as
  short as possible. v1.0.x shipped the reference
  implementation under AGPL-3.0-or-later; v1.1.0
  re-licensed to Apache 2.0 on the grounds that a protocol
  is only as useful as the stacks that ship it, and the
  stacks that ship it are the ones whose license reviews
  pass.
- **The implementation is downstream; the spec is the
  moat.** If a competing implementation  -  under any license,
  including a commercial one  -  is wire-compatible with the
  spec, the protocol is still AIP and the spec is still the
  canonical reference. Other implementations can ship under
  any license their authors choose, including AGPL, BSL,
  MIT, or commercial. A team that wants to adopt AIP in a
  stack that bans permissive licensing can do so by writing
  or commissioning a copyleft implementation; the protocol
  is unchanged.

A reasonable heuristic for a dependency reviewer: the spec
is free for you to implement against, in any language,
under any source license you prefer. The reference
implementation is Apache 2.0 and can be vendored into a
closed-source hosted service without republishing
modifications. If Apache 2.0 is a problem for your stack,
the answer is "ship a different implementation under your
preferred license," not "don't ship AIP."

---

## 7. Message types and acks

Ten message types are defined. Each is normative; agents MUST
reject unknown types.

| Type                | Direction             | Purpose                                 |
|---------------------|-----------------------|-----------------------------------------|
| `HANDSHAKE_OFFER`   | initiator → peer      | Open a session                          |
| `HANDSHAKE_REPLY`   | peer → initiator      | Accept or reject the session            |
| `TASK`              | requester → responder | Delegate a unit of work                 |
| `RESULT`            | responder → requester | Return a typed result                   |
| `ERROR`             | any → any             | Report a structured error               |
| `AUDIT`             | any → log sink        | Forward an audit entry                  |
| `ROUTING_DECISION`  | router → log sink     | Record a routing decision               |
| `KEY_ROTATION`      | agent → peers         | Announce a new signing key              |
| `REVOCATION`        | agent → peers         | Mark a previous key as compromised      |
| `ACK`               | recipient → sender    | Acknowledge receipt                     |

When a peer receives a `TASK`, `RESULT`, or `ERROR` envelope,
the recipient MUST send an `ACK` envelope within
`T_ms = 1500` ms, referencing the original by `envelopeId`.
If the sender does not receive an ACK within `T_ms`, it
retries with exponential backoff (1.5s, 3s, 6s, 12s, 24s).
After 5 failed retries the sender emits `TRANSPORT_TIMEOUT`
and terminates the session.

A `TASK` envelope delegates one unit of work. The responder
runs the task and returns a `RESULT` envelope with `status` of
`success`, `partial`, or `failed`. The `idempotencyKey` field
makes retries safe: a responder that has already processed
the same key returns the previously-computed result without
re-executing. The `delegationChain` is an ordered list of
DIDs documenting the chain of agent-to-agent delegation; the
chain depth MUST NOT exceed `MAX_DELEGATION_DEPTH_DEFAULT` (5).
A `requiresHumanApproval` flag puts the task on the
principal's review queue before execution; if the principal
does not respond within the approval timeout, the task
transitions to `VETOED` state (not `FAILED`), and the veto
gate is absolute.

---

## 8. Conclusion

AIP defines a wire-level protocol for autonomous software
agents to identify, trust, exchange work, and account for
their actions. The core invariants are: every message is
signed; every session is established through a capability-
intersecting handshake; every state-changing action produces
a signed, hash-chained audit entry; every routing decision
is itself an audit entry; every personal data dispatch is
forced local by structural routing precedence. The audit
chain is held locally by the agent that wrote it and is
verified locally by anyone who has a copy. No third party
is in the loop, because the math is the witness and the log
is the receipt.

The trust model is layered. The root of trust for a personal
agent is the user's local machine, hardware key, and session
authorization. AIP is the receipts layer that sits between
those roots and the rest of the world, producing a
verifiable, portable trail of what happened. The handshake
brings the session into being; the log records it; the math
lets a future reader trust it. The protocol is not trying
to replace the operating system. It is trying to give the
operating system a way to keep its promises.

This is the seventh protocol layer. Below it: transport,
identity, signing. Above it: orchestrators, workflows,
applications. AIP is the layer that crosses the agent
boundary, in either direction, in a way that is verifiable,
auditable, and private by default.

AIP is openly documented and freely implementable. The
specification is published under CC BY 4.0. The reference
implementation `@aip-protocol/aip` is published under Apache
License 2.0. Any developer can build an AIP-conformant
agent. Any two AIP-conformant agents can interoperate
regardless of their underlying model, runtime, or
deployment.
---

## Further reading

- **Full normative specification.** `docs/aip-v1.0-spec.md`,
  v1.1.0. The canonical machine-readable reference.
- **Large normative whitepaper.** `docs/AIP-whitepaper.md`,
  v1.1.0. The dev-integrator deep reference, including the
  full JSON schemas, error code registry, and capability
  registry.
- **Reference implementation.** `@aip-protocol/aip`, Apache
  License 2.0. The recommended starting point for new
  implementors.
- **Core-conformant example.**
  `examples/openclaw/shopping-list/`, Apache License 2.0.
  The shopping-list example from §2, runnable and tested.
- **Cryptographic primitives.** RFC 8785 (canonical JSON),
  RFC 8032 (Ed25519), W3C DID Core v1.0.

---

*AIP v1.1.0  -  Public Specification  -  2026-07-06*
