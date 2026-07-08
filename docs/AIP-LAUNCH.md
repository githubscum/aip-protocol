<!--
  SPDX-License-Identifier: CC BY 4.0
  Copyright (c) 2026 AIP Protocol contributors

  AIP launch document  -  v1.1.0

  This is the public-facing launch artifact for the Agent Interoperability
  Protocol. It is shorter than the whitepaper (which is the dev reference)
  and longer than the concise (which is the one-page overview). It is
  designed to be the document a new reader reads to understand whether
  AIP is the right thing for them to invest in.

  Status: v1.1.0, drafted 2026-07-06; status pass 2026-07-08.
-->

# AIP  -  the launch document

**Version 1.1.0 · drafted 2026-07-06 · status pass 2026-07-08**

## The thesis

A handshake is what an agent does at session open. The audit log is what
the agent *leaves behind*  -  the signed, hash-chained diary of every action
it took. The diary is the product. The handshake is the warm-up.

Most agent infrastructure today builds toward the handshake  -  identity
negotiation, capability matching, secure task delegation. Those are real
and necessary. But the thing that survives the conversation is the log.
The log is what an auditor reads three years from now. The log is what a
regulator asks for when something goes wrong. The log is what a user
hands to a partner to prove that the list the partner is looking at is
the same list the user's bot wrote.

AIP is a protocol for that log. It defines the shape of an audit entry,
the canonical form of the chain, the signature scheme that binds each
entry to a specific Ed25519 key, and the verifier that any third party
can run on their own machine without trusting the agent that wrote the
log.

The headline property: **a third party can verify the chain on their own
machine, without trusting the platform that wrote it, without a network
connection, and without revealing the log's contents to anyone they
don't already share them with.**

## What AIP is, and is not

**AIP is:**

- A wire-level protocol for the audit log of state-changing actions an
  agent takes.
- A signed, hash-chained, locally-held record format. Each entry is
  signed by the agent that wrote it. Each entry references the prior
  entry's hash. The chain is self-contained.
- A verifier that walks the chain, recomputes each entry's hash, and
  verifies each signature against the writer's public key. The
  verifier is a pure function of the log file and the writer's public
  key.
- Brand-neutral. It does not name a host product, agent runtime, or
  orchestrator. It is the envelope around state changes, not the
  runtime that produces them.

**AIP is not:**

- A blockchain, a token, or a consensus mechanism. There is no mining,
  no staking, no global state.
- A tracing system in the OpenTelemetry sense. Tracing is a read of
  the system; AIP's audit chain is a write that's tamper-evident by
  itself.
- An agent framework or runtime. AIP defines the shape of the entries,
  not the agent that produces them.
- A trust authority. AIP does not issue keys, host logs, or attest to
  the identities of agents. Keys are held by the agents; logs are held
  by the agents; the math is the witness.
- A replacement for application-level access control. AIP records what
  happened. It does not decide whether what happened was allowed.

## The threat model

Consider two personal-AI instances on the same LAN, owned by two
different people (or two contexts of the same person). Instance A
needs to read a calendar; instance B holds the calendar's OAuth token.
A cannot use B's OAuth directly. A has no trust relationship with B's
user. B will not execute arbitrary requests from arbitrary peers.

AIP makes four properties possible in that scenario, none of which
depend on a central infrastructure:

1. **A's request is provably from A.** B verifies A's signature on a
   `TaskEnvelope` before doing any work. A cannot later deny sending
   the request.
2. **B's response is provably from B.** A verifies B's signature on a
   `ResultEnvelope` before acting on the data. B cannot later deny
   executing the task.
3. **A and B are not impersonable.** Each holds a long-lived Ed25519
   key bound to an `AgentDID` of the form `did:aip:<type>:<base32>`
   per spec §5.1. The handshake exchanges and verifies both DIDs.
4. **Both sides can prove what happened after the fact.** Each side
   appends to its own local hash-chained JSONL audit log. Either side
   can hand its log to anyone  -  the other user, a regulator, a future
   auditor  -  and that person can re-verify the chain locally. No third
   party hosts, aggregates, or witnesses the log. The math is the
   witness.

## How verification works

This is the step-by-step path a verifier walks after the collaboration
is over. It is intentionally explicit so the property claim in the
threat model is reproducible, not aspirational.

1. **Each agent writes to its own local log file.** The example uses
   one log file per agent, with paths set via environment variable so
   A and B never share a log file. The logs are JSONL (one JSON object
   per line). They live on the host filesystem. There is no remote
   server, no aggregator, no shared database, no consensus mechanism.

2. **Each entry in the log is signed and chained.** Per AIP spec §10,
   every entry contains:
   - `signature`: an Ed25519 signature over the canonical-JSON (RFC
     8785) form of the entry body, made by the writer's private key.
   - `previousHash`: the SHA-256 hex digest of the previous entry's
     canonical body, or `null` for the first entry in a session.
   - `entryHash`: the SHA-256 hex digest of *this* entry's canonical
     body (computed before signing).
   The chain is doubly-anchored: every link points back, and every link
   is signed by whoever wrote it.

3. **The log is self-contained.** No external state is needed to verify
   it. There is no sidecar database, no Merkle root anchored in a
   transparency log, no blockchain, no witness server. Everything
   required to verify any entry is in the entry itself plus the prior
   entries in the same log file.

4. **A verifier is anyone who has a copy of the log.** That can be
   the agent's owner, the other user in the collaboration, a regulator,
   an arbitrator, or a future auditor reading the file years later. The
   verifier needs:
   - the JSONL log file (or both log files, if verifying a cross-agent
     interaction),
   - the agent's public key (to verify the Ed25519 signatures on each
     entry  -  this is published in the agent's `AgentDID` document per
     spec §5.1),
   - the ability to call `verifyChain(sessionId)` from the reference
     implementation (or the equivalent checks manually: recompute each
     `entryHash` from the canonical body, walk the `previousHash` chain,
     and verify each `signature` against the writer's public key).

5. **What the verifier checks.** The verifier walks the log from the
   first entry of a session (where `previousHash` is `null`, event
   type `SESSION_OPEN`) to the last entry, and for each entry confirms:
   - the `signature` is valid for the entry body, given the writer's
     public key,
   - the `entryHash` matches a fresh SHA-256 of the canonical entry
     body,
   - the `previousHash` matches the previous entry's `entryHash` (or
     is `null` for the first entry).
   If any check fails, the chain is broken at that entry. `verifyChain`
   returns `false` and reports the first inconsistent entry. A broken
   chain is unambiguous evidence of tampering or forgery.

6. **What the verifier learns.** After `verifyChain` returns `true`,
   the verifier knows, for every entry in the session:
   - *who* wrote it (the signature ties it to a specific agent's
     Ed25519 key, which is bound to a specific `AgentDID`),
   - *what* the entry claims happened (the entry's `body` describes
     the event in plain JSON),
   - *that the chain has not been altered* since the entry was
     written.
   The verifier does **not** learn the data the agent acted on. The
   audit log records that a delegation happened, not the data the
   delegation returned.

7. **What the verifier does *not* need.** They do not need access to
   the other agent's log to verify their own agent's log. They do not
   need a network connection. They do not need to trust the agent that
   wrote the log. They do not need a timestamp authority. The
   verification is a pure function of the log file and the writer's
   public key.

8. **What this does and does not protect against.** This protects
   against retroactive tampering with a log someone has a copy of,
   and against forgery of entries (because the signature binds each
   entry to the writer's key). It does *not* protect against an agent
   whose private key is compromised at the time of writing  -  that
   agent can sign fraudulent entries and the chain will verify fine.
   Key compromise is a separate problem handled by key rotation per
   spec §3.4 (the DID stays stable across rotations, but the
   verification key changes, and there is a 30-day grace period per
   §14.2). It also does not protect against an agent that *refuses
   to write* an entry  -  but the `MessageEnvelope` protocol means every
   cross-boundary action has a signed envelope that the counterparty
   can keep as an independent record.

## The integration boundary

AIP is a wire-level protocol. It defines the shape of envelopes and
audit entries, not the runtime that produces them. An existing agent  - 
OpenClaw, a custom harness, a managed orchestrator  -  runs as it always
has. AIP sits alongside, observing the state-changing actions the agent
takes, and writes them to its own log in the canonical shape.

The integration does not require modifying the host agent. It does not
require a fork, a patch, or an upstream contribution. It uses the host's
documented public surface as a stimulus and writes the receipts
externally.

This is a load-bearing property. The integration boundary means:

- A team can adopt AIP without re-platforming.
- An existing audit log can be retrofitted with signatures and chain
  links without changing the runtime.
- A reference implementation can be evaluated by integration, not by
  adoption.
- The protocol is testable end-to-end against a real host without the
  host's cooperation.

## Architecture overview

AIP has five pieces, each independent:

- **Identity** (§5 of the spec). A long-lived Ed25519 key bound to an
  `AgentDID`. The DID is the stable name; the key can rotate. The DID
  method is `did:aip`, with a type tag and a base32-encoded random
  suffix.
- **Handshake** (§6). A mutual exchange of signed `MessageEnvelope`s
  carrying each agent's manifest. The handshake is "mutual" because
  both sides independently verify the other's signature; neither side
  proceeds without verification.
- **Envelopes** (§7). The three envelope types: `MessageEnvelope` (any
  cross-boundary signal), `TaskEnvelope` (a delegation request), and
  `ResultEnvelope` (the response). All three are signed, all three
  are canonical JSON, all three are verifiable independently.
- **Audit chain** (§10). The append-only log of every state-changing
  action. Each entry is signed, chained, and self-contained. The
  verifier walks the chain linearly.
- **Routing precedence** (§8). A normative rule for how envelopes are
  routed through intermediaries: agents decide what crosses their
  boundary; intermediaries see only what they're explicitly given
  permission to see; privacy is the default, not a feature.

A sixth piece, **workflows and OPAL** (§9), is the orchestration cycle
an agent may use to *produce* audit entries. OPAL is the orient →
plan → act → learn loop. It is normative for the *shape* of the
entries it produces; it is not normative for how an agent decides to
act. An agent may use any internal reasoning model and still produce
conforming audit entries.

## The audit log is the receipt

This is the soul of the protocol. Every other piece exists to support
this one. The audit log is what the protocol is for.

A receipt, in the everyday sense, is a piece of paper that proves you
bought something. It is signed by the seller. It has a timestamp. If
you and the seller ever disagree about whether the purchase happened,
the receipt is the artifact that resolves the disagreement. The seller
cannot retroactively deny the purchase without forging a receipt.

The AIP audit entry is a receipt in this sense. The signature is the
seller's signature. The timestamp is `issuedAt`. The chain is the
audit trail that proves the receipt is part of a coherent sequence of
events, not an isolated forgery. The hash link to the prior entry is
what makes the receipt a *receipt of a receipt of a receipt*  -  the
chain that proves the receipts are an honest diary, not a curated
narrative.

A week from now, when someone asks "where did the milk come from?",
the answer is in the chain. A year from now, when a regulator asks
"what did this agent do between sessions 1 and 47?", the answer is in
the chain. A decade from now, when an archaeologist asks "what was
this agent system actually doing in 2026?", the answer is in the
chain. The chain is the artifact that outlives every other piece of
the system. The chain is what AIP is for.

## What ships in v1.1.0

- **Spec**  -  `docs/aip-v1.0-spec.md`. Normative. The filename is
  historical; the content is v1.1.0. Renaming the file would break
  external links; the version lives in the header.
- **Whitepaper (full / dev reference)**  -  `docs/AIP-whitepaper.md`.
  14,400 words. The reference for implementors.
- **Whitepaper (concise / public-facing)**  -  `docs/AIP-whitepaper-concise.md`.
  4,289 words. The five-job structure: idea, examples, is/isn't,
  competitive advantage, architecture overview.
- **Launch document (this file)**  -  `docs/AIP-LAUNCH.md`. The
  public-facing artifact for the v1.1.0 release.
- **Reference implementation**  -  `src/`. Apache 2.0. 19 source files,
  24 test cases.
- **Reference example**  -  `examples/openclaw/`. Two personal-AI
  instances on a LAN, mutual handshake, signed task delegation,
  signed result, two hash-chained audit logs. Five test suites, all
  passing.
- **Everyday example**  -  `examples/openclaw/shopping-list/`. The
  single-user case: a bot watching a family chat for shopping items,
  writing a hash-chained diary of what it saw, what it extracted, what
  it deduplicated, what it categorized, and what it wrote to the list.
  Five test suites, all passing. The "where did the milk come from?"
  walkthrough.
- **Day-0 cleanup (2026-07-04)**  -  folded into the v1.1.0 release
  before public announcement. No wire-format change. Two corrections:
  (1) the bundled `aip-attest-v1` circuit is a real
  Poseidon-Merkle-in-circuit (`circuits/aip-attest-v1.circom` source
  committed, vkey SHA-256 pinned in `src/attestation.js`), not the
  earlier `circom_runtime` placeholder; (2) `AIP_ERR_051
  ENVELOPE_VERSION_NOT_SUPPORTED` and `AIP_ERR_052
  ENVELOPE_FRESHNESS_VIOLATION` are allocated, fixing the
  semantically-wrong reuse of `AIP_ERR_020` (capability expired) and
  `AIP_ERR_013` (payload too large) for envelope-version and
  envelope-freshness failures. Legacy codes retain their original
  semantics; the new codes are the only ones used for those failures
  going forward.
- **License: Apache 2.0 (2026-07-05)**  -  the reference implementation
  is now Apache License 2.0 (was AGPL-3.0-or-later). The spec remains
  CC BY 4.0. Rationale in §10.1 of the concise whitepaper: maximum
  adoption, explicit patent grant. The conformance test suite
  verifies wire compatibility, not license. All SPDX headers updated.
  Hosts that were on AGPL-3.0-or-later do not need a license change on
  their end  -  Apache 2.0 is a permissive license they can take
  output under without obligation.

## v1.2 roadmap (status as of 2026-07-08)

Honest accounting of the gap list, drawn from `KNOWN-LIMITS.md` and
`CHANGELOG.md`. Items crossed off landed before or alongside v1.1.0.

**✅ Landed:**

- ~~Groth16 placeholder circuit.~~ The bundled `circuits/aip-attest-v1`
  artifact is now a real Poseidon-Merkle-in-circuit. Day-0 cleanup
  (2026-07-04) replaced the `circom_runtime` placeholder; the
  `KNOWN-LIMITS.md` §1 Groth16-placeholder note is removed.
- ~~Semantically-wrong error code reuse.~~ `AIP_ERR_020` /
  `AIP_ERR_013` are no longer used for envelope version and
  envelope freshness. `AIP_ERR_051` and `AIP_ERR_052` carry the
  correct semantics. Spec §16.10 added.
- ~~Spec section reference drift.~~ Spec TOC and JSDoc references
  reconciled with the whitepaper.
- ~~v1.0.1 field-name drift.~~ v1.1.0 is the canonical name set;
  `verifyChain` tolerates v1.0.1 entries for backwards-compatible
  verification.

**🚧 v1.2 follow-up (specified, not shipped):**

- **Halo2 / BN254 / IPA normative proving system.** v1.1.0 ships
  Groth16 / BN254 as a permitted variant per §5.3.7; Halo2 / BN254 /
  IPA (`halo2-bn254-ipav1`) is the v1.2 normative migration. The
  verifier contract is proving-system-agnostic; the swap is in the
  circuit binding.
- **Community Powers-of-Tau ceremony.** The `aip-pots-v1` trusted
  setup is single-party with a published transcript at
  `circuits/aip-attest-v1.pots-transcript.txt`. v1.2 will run a
  multi-party ceremony; the upgrade is mechanical (re-run Phase 1
  with N≥2, re-run Phase 2 with the new PoT, update the pinned vkey
  hash).
- **`LIGHTWEIGHT_HANDSHAKE` interop mode body.** §6.5's
  `lightweight` flag is plumbed through the OFFER body in v1.1.0.
  The JWT issuance / verification is a v1.2 follow-up.
- **Production routing layer (§11).** `ROUTING_DECISION` envelope
  type and the §8 routing-precedence rule are normative. A
  production routing layer (personal/local/cloud sensitivity
  classification, provider-model selection) is a v1.2 follow-up.
  Hosts wire their own classifiers today.
- **Remote peer resolution (wire-level).** v1.1.0's `peerRegistry.js`
  is local-only; `HandshakeStateMachine.runLocal()` is the v1.1.0
  workhorse. A wire-level peer-discovery protocol
  (`aip-peer-discovery-v1`)  -  mDNS / Bonjour on the LAN or a
  federation-shaped resolver for cross-LAN peers  -  is a v1.2
  follow-up.
- **Full W3C DID resolver.** v1.1.0 implements the DID syntax,
  verification key shape, and `peerRegistry.js` lookup. A full DID
  resolver that handles the W3C resolution protocol end-to-end
  (resolution metadata, DID URL dereferencing) is a v1.2 follow-up.

**📋 v1.2+ housekeeping:**

- **Public npm publish.** `@aip-protocol/aip` is installable today
  via `github:githubscum/aip-protocol#v1.1.0`. Public npm publish is
  pending.
- **Spec filename cleanup.** `docs/aip-v1.0-spec.md` is the v1.1.0
  spec. The filename is historical and will be renamed when external
  link breakage is no longer a concern.
- **Public arXiv announcement.** Drafted; the launch doc is the
  reference of record.

## How to read these documents

If you are new to AIP, read in this order:

1. **This document** (the launch doc). The thesis, the threat model,
   the verification story, the architecture overview.
2. **The concise whitepaper** (`docs/AIP-whitepaper-concise.md`). The
   five-job structure: idea, examples, is/isn't, competitive
   advantage, architecture overview. Reads in 15 minutes.
3. **The everyday example** (`examples/openclaw/shopping-list/`). A
   runnable demonstration of the receipts property. Clone, install,
   run the demo, read the diary it produces.
4. **The multi-agent example** (`examples/openclaw/`). The calendar
   delegation scenario. Two agents, mutual handshake, signed task
   delegation, signed result, two hash-chained logs. The threat model
   made runnable.
5. **The spec** (`docs/aip-v1.0-spec.md`). Normative. The source of
   truth for the wire format. Read this when you are implementing.
6. **The full whitepaper** (`docs/AIP-whitepaper.md`). The dev
   reference. 14,400 words. Read this when you need to understand a
   specific design decision in depth.

## License and contribution

- **Spec:** CC BY 4.0. Free to read, free to implement, free to
  extend. Attribution to the AIP Protocol contributors.
- **Reference implementation:** Apache 2.0. Free to use, modify, and
  distribute. Patent grant included.
- **Author:** Isaac Liem
  ([ORCID 0009-0006-2476-1615](https://orcid.org/0009-0006-2476-1615)).
- **v1.1.0 reference implementation (archived):** DOI
  [10.5281/zenodo.21267380](https://zenodo.org/records/21267380).
- **Contributions:** See `CONTRIBUTING.md`. The protocol is the
  artifact; the reference implementation is the canonical expression
  of the protocol's intent. Disagreements about intent get resolved
  in the spec; disagreements about the implementation get resolved in
  the code.

## Acknowledgments

The shape of the audit log owes a debt to Certificate Transparency's
append-only Merkle-tree-of-hashes structure, to the Bitcoin block
header's chaining-by-hash-of-prior-header, and to the W3C Verifiable
Credentials Data Model's separation of issuer, holder, and verifier.
AIP's contribution is the specific shape of an *agent's* signed diary
of *state-changing actions*  -  a narrower and more specific artifact
than any of these, but one that sits inside the same family of
"tamper-evident record" protocols.

The verification property  -  that the chain can be checked by a third
party without trusting the writer, without a network, and without
revealing the contents  -  is the property that makes the protocol
useful. Everything else is implementation detail.
