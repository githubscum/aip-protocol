# Known v1.1.0 limits

This document enumerates what is and is not in scope for the
**v1.1.0** release of `@aip-protocol/aip`. Reading it is the fastest
way to set expectations for what the package can and cannot do
today.

## v1.1.0  -  what's new vs v1.0.1

v1.1.0 is a **wire-breaking** alignment pass that adopts the
canonical AIP whitepaper. See [`CHANGELOG.md`](CHANGELOG.md) for
the per-section migration list. The headline:

- **Envelope**: `envelopeId` (was `messageId`); `from` / `to`
  (was `sender.did` / `recipient.did`); `issuedAt` (was
  `timestamp`); new `expiresAt` and `previousHash` fields.
- **Audit entry**: `entryId` (was `auditId`); `actorAgentType`
  (was `actorDID`); `issuedAt` (was `timestamp`); new
  `aipVersion` field; `previousHash` (was `previousEntryHash`).
- **DID method**: `did:aip:<AGENT_TYPE>:<base32>` per whitepaper
  §2.1; v1.0.1's `did:aip:<namespace>:<uuid-prefix>` is gone.
  `AIP_NAMESPACE` env var removed.
- **DID document**: W3C `verificationMethod` (was v1.0.1
  `publicKey`); v1.0.1's `version`, `owner`, `controller`,
  `delegationScope.allowedDelegators`, `auditEndpoint` are
  dropped.
- **Handshake state machine**: `INIT → OFFER_SENT → REPLY_SENT →
  ESTABLISHED → CLOSED` (with `OFFER_REJECTED` branch). v1.0.1
  had no `REPLY_SENT` and no `CLOSED`.
- **Workflow state machine**: `AWAITING_APPROVAL` / `VETOED`
  dropped (not in the spec). New canonical enum: `PENDING →
  RUNNING → COMPLETE | FAILED | CANCELLED`.
- **Trust levels**: numeric `0..3` (was v1.0.1 string enum).
  `TRUST_LEVEL_NAMES` kept for one release.
- **Defaults**: `MAX_DELEGATION_DEPTH` 2 → 5;
  `DEFAULT_SESSION_TTL_SECONDS` 3600 → 86400; key-rotation
  grace 24h → 30d.
- **Capability vectors**: canonical `<domain>.<verb>[.<modifier>]`
  form (e.g. `build.code`, `review.code`, `deploy.activate`).
  v1.0.1's mixed forms are gone.
- **Error codes**: 50 codes per spec §16 (was 26 in v1.0.1).
  Names corrected: e.g. `AIP_ERR_001 HANDSHAKE_OFFER_EXPIRED`,
  `AIP_ERR_021 CAPABILITY_VECTOR_MISMATCH` (was
  `CAPABILITY_NOT_MET`).
- **Env vars**: `AIP_NAMESPACE` and `AIP_CALLBACK_ENDPOINT`
  removed from the AIP module. Hosts supply these values
  explicitly or via the `DIDProvider` seam.

> **Upgrade.** v1.1.0 is not wire-compatible with v1.0.1. v1.0.1
> audit logs can still be verified by `verifyChain` (it
> tolerates the legacy field names); v1.0.1 envelopes cannot be
> re-verified as v1.1.0. Hosts need to update their
> envelope/audit consumers to the new field names.

## In scope (working today)

- **§4 Message envelope**  -  construction, signing (Ed25519),
  verification, timestamp bounds (`REJECT_PAST_MS`,
  `REJECT_FUTURE_MS`), `expiresAt` enforcement, duplicate-
  envelopeId detection, `previousHash` chain validation.
- **§6 Handshake and session lifecycle**  -  HANDSHAKE_OFFER →
  HANDSHAKE_REPLY (decision = "accept" | "reject"), capability
  intersection gate, session resumption via `resumeSessionId`,
  explicit `CLOSED` state, `LIGHTWEIGHT` flag (the JWT-style
  fallback itself is a v1.2 follow-up; v1.1.0 only plumbs the
  flag).
- **§5 Identity and attestation**  -  `did:aip:<AGENT_TYPE>:<base32>`
  identifiers, Ed25519 verification keys
  (`Ed25519VerificationKey2020`), W3C `verificationMethod`,
  capability vectors, key-rotation envelopes with 30-day grace.
- **§7–§9 Task, result, error envelopes**  -  construction helpers
  for each, with the §16 error code registry in
  `AIP_ERROR_CODES`.
- **§10 Audit log**  -  hash-chained signed JSONL; verifiable via
  `verifyChain()` (tolerates v1.0.1 entries);
  per-event retention classes (`AUDIT_RETENTION_DAYS`).
- **§11 Routing**  -  interface contract defined; a `ROUTING_DECISION`
  envelope type exists. A production routing layer is a v1.2
  follow-up.
- **§12 Trust levels and capability vectors**  -  `TRUST_LEVELS`
  (numeric `0..3`), `TRUST_LEVEL_NAMES` (legacy), `AGENT_CAPABILITIES`,
  `capabilitiesFor(agentType)`, `AGENT_TYPE_REGISTRY`.
- **§13 Workflow and OPAL**  -  `OPALRunner`, `OPAL_PHASES` exported
  from `src/index.js`.
- **§14 Key management**  -  `KEY_ROTATION` envelope type
  registered; 30-day rotation grace per spec §14.2.
- **§15 Conformance**  -  24 unit tests + 14 smoke checks pass
  on every merge to `main`.
- **§16 Error code registry**  -  50 codes registered as named
  constants.

## Out of scope (v1.1.0)

### 1. Proving system: Groth16 (permitted variant)  -  circuit is real

The normative proving system per spec §5.3.1 is **Halo2 / BN254 /
IPA** (`halo2-bn254-ipav1`). The v1.1.0 implementation uses
**Groth16 / BN254** (`groth16-bn254-v1`) as a **permitted
variant** per §5.3.7. The bundled circuit is a real
`aip-attest-v1` Poseidon-Merkle-in-circuit:

- Public inputs (nPublic = 3): `commitmentRoot`, `nullifier`, `epoch`.
- Private inputs: `principalId`, `nonce`.
- In-circuit constraints:
  - `commitmentRoot === Poseidon(principalId, nonce, epoch)`
  - `nullifier      === Poseidon(principalId, epoch)`
- The verifier contract (§5.3.4  -  proving-system check, ceremony
  ID check, epoch freshness, nullifier single-use) is fully
  implemented and passes 6/6 conformance tests today.
- The vkey file's SHA-256 is pinned in `src/attestation.js` as
  `EXPECTED_VKEY_SHA256`. A host that swaps in a different
  circuit (e.g. a v1.2 community-ceremony build) MUST update
  the constant after regenerating the fingerprint.

The trusted-setup transcript is committed at
`circuits/aip-attest-v1.pots-transcript.txt`. See §2 below.

### 2. Ceremony: single-party / PENDING

The `aip-pots-v1` ceremony (§5.3.3) is a **single-party**
contribution at the time of the v1.1.0 release. The transcript is
published at `circuits/aip-attest-v1.pots-transcript.txt`. The
trust model is: "the AIP module contributor performed the
trusted setup, and you are trusting that contributor's good
faith." This is consistent with how the Groth16
`aip-attest-v1` zkey is produced, but it is not a community
ceremony.

A multi-party community Powers-of-Tau ceremony is the v1.2+
follow-up. The transcript is structured so the upgrade is
mechanical  -  re-run Phase 1 with N>=2 participants, re-run Phase
2 with the new PoT, update the pinned vkey hash.

### 3. Routing layer: interface only

§11 defines a `ROUTING_DECISION` envelope and the precedence
order (personal → local-only → federated). A production routing
layer (personal/local/cloud sensitivity classification,
provider-model selection) is **not** in v1.1.0. The interface
is exported; hosts wire their own classifiers.

### 4. Remote peer resolution: local-only

The `peerRegistry.js` resolver handles DIDs registered in the
**local** registry. A wire-level peer-discovery protocol
(`aip-peer-discovery-v1`) is a v1.2 follow-up. The
`HandshakeStateMachine.runLocal()` path is the v1.1.0
workhorse.

### 5. `LIGHTWEIGHT_HANDSHAKE` interop mode

§6.5's `LIGHTWEIGHT_HANDSHAKE` mode (signed-JWT principal claim
instead of ZKP) is **specified**. v1.1.0 plumbs the `lightweight`
flag through the handshake (the OFFER body carries it; the
`verifier` can read it) but the JWT issuance/verification is a
v1.2 follow-up.

### 6. Did-method resolution (`did:aip:*` ↔ DID document)

The DID syntax and verification key shape are implemented and
conformance-tested. A full DID resolver that handles the W3C
resolution protocol end-to-end is a v1.2 follow-up; v1.1.0's
`peerRegistry.js` is sufficient for local-only mode.

## Versioning

- **MAJOR**  -  breaking changes to the wire protocol or the
  `MESSAGE_TYPES` / `AIP_ERROR_CODES` registries.
- **MINOR**  -  additive non-breaking changes (new envelope types,
  new §16 codes).
- **PATCH**  -  documentation, refactors, test additions, and
  conformance fixes that do not change the wire protocol.

## How to read this if you are a host maintainer

If you are integrating `@aip-protocol/aip` into a host:

- You can trust the §6 handshake, §10 audit chain, and §5.3.4
  verifier today. They are real.
- You **cannot** treat the bundled circuits as production-grade.
  The Groth16 placeholder is fine for development, demos, and
  internal use; for a public release, pin to a host-supplied
  `circuits/` directory via `setCircuitsDir()` or
  `AIP_CIRCUITS_DIR`.
- The `aip-pots-v1` ceremony is single-party. If your threat
  model includes "the AIP module contributor is malicious,"
  you MUST participate in (or wait for) the v1.2 community
  ceremony and pin to its output.
