# Known v1.0.1 limits

This document enumerates what is and is not in scope for the
**v1.0.1** release of `@aip-protocol/aip`. Reading it is the fastest
way to set expectations for what the package can and cannot do
today.

## In scope (working today)

- **§4 Message envelope** — construction, signing (Ed25519),
  verification, timestamp bounds (`REJECT_PAST_MS`,
  `REJECT_FUTURE_MS`), and duplicate-message detection.
- **§6 Handshake and session lifecycle** — HANDSHAKE_OFFER →
  HANDSHAKE_REPLY (decision = "accept" | "reject"), capability
  intersection gate, session resumption via `resumeSessionId`.
- **§5 Identity and attestation** — `did:aip:*` identifiers, Ed25519
  verification keys (`Ed25519VerificationKey2020`), capability vectors,
  key revocation envelopes (typed but not yet wired into a peer-state
  tracker).
- **§7–§9 Task, result, error envelopes** — construction helpers for
  each, with the §16 error code registry in `AIP_ERROR_CODES`.
- **§10 Audit log** — hash-chained signed JSONL; verifyable via
  `verifyChain()`; per-event retention classes
  (`AUDIT_RETENTION_DAYS`).
- **§11 Routing** — interface contract defined; a `ROUTING_DECISION`
  envelope type exists. A production routing layer is a v1.1
  follow-up.
- **§12 Trust levels and capability vectors** — `TRUST_LEVELS`,
  `AGENT_CAPABILITIES`, `capabilitiesFor(agentType)`.
- **§13 Workflow and OPAL** — `OPALRunner`, `OPAL_PHASES` exported
  from `src/index.js`.
- **§14 Key management** — `KEY_ROTATION` envelope type registered;
  wire integration is host-driven.
- **§15 Conformance** — 10 unit tests + 14 smoke checks
  pass on every merge to `main`.
- **§16 Error code registry** — all 33 codes registered as named
  constants.

## Out of scope (v1.0.1)

### 1. Proving system: Groth16 placeholder, not full aip-attest-v1

The normative proving system per spec §5.3.1 is **Halo2 / BN254 /
IPA** (`halo2-bn254-ipav1`). The v1.0.1 implementation uses **Groth16
/ BN254** (`groth16-bn254-v1`) as a **permitted variant** per
§5.3.7. The bundled circuit is the `circom_runtime` polynomial-
iteration test circuit — not a custom `aip-attest-v1` circuit with
Poseidon Merkle inclusion in-circuit.

Concretely:
- The `commitment_root` and `nullifier` are computed **externally**
  using Poseidon from `circomlibjs` and bound to the proof by
  including the public input `commitment_root` in the witness.
- The verifier checks that the proven public input matches the
  externally computed `commitment_root` (this is the
  `ATTESTATION_PUBLIC_INPUT_MISMATCH` error code in §16).
- A full `aip-attest-v1` circuit (Poseidon Merkle inclusion +
  commitment preimage, all in-circuit) is the v1.1 follow-up.

The verifier contract (§5.3.4) — proving system check, ceremony ID
check, epoch freshness, nullifier single-use — is fully implemented
and passes 6/6 conformance tests today.

### 2. Ceremony: single-party / PENDING

The `aip-pots-v1` ceremony (§5.3.3) is a **single-party**
contribution at the time of the v1.0.1 release. The ceremony
transcript is not yet published.

A multi-party community Powers-of-Tau ceremony is the v1.1+
follow-up. Until then, the trust model is: "the AIP module
contributor performed the trusted setup, and you are trusting that
contributor's good faith." This is consistent with how the Groth16
`aip-attest-v1` zkey is produced, but it is not a community
ceremony.

### 3. Routing layer: interface only

§11 defines a `ROUTING_DECISION` envelope and the precedence order
(personal → local-only → federated). A production routing layer
(personal/local/cloud sensitivity classification, provider-model
selection) is **not** in v1.0.1. The interface is exported; hosts
wire their own classifiers.

### 4. Remote peer resolution: local-only

The `peerRegistry.js` resolver handles DIDs registered in the
**local** registry. A wire-level peer-discovery protocol
(`aip-peer-discovery-v1`) is a v1.1 follow-up. The
`HandshakeStateMachine.runLocal()` path is the v1.0.1
workhorse.

### 5. `LIGHTWEIGHT_HANDSHAKE` interop mode

§6.5's `LIGHTWEIGHT_HANDSHAKE` mode (signed-JWT principal claim
instead of ZKP) is **specified** but **not** implemented in v1.0.1.
It will be added in v1.1 as the privacy-reduced interop fallback.

### 6. Did-method resolution (`did:aip:*` ↔ DID document)

The DID syntax and verification key shape are implemented and
conformance-tested. A full DID resolver that handles the W3C
resolution protocol end-to-end is a v1.1 follow-up; v1.0.1's
`peerRegistry.js` is sufficient for local-only mode.

## Versioning

- **MAJOR** — breaking changes to the wire protocol or the
  `MESSAGE_TYPES` / `AIP_ERROR_CODES` registries.
- **MINOR** — additive non-breaking changes (new envelope types,
  new §16 codes).
- **PATCH** — documentation, refactors, test additions, and
  conformance fixes that do not change the wire protocol.

## How to read this if you are a host maintainer

If you are integrating `@aip-protocol/aip` into a host (ike OS,
PSP, or anything else):

- You can trust the §6 handshake, §10 audit chain, and §5.3.4
  verifier today. They are real.
- You **cannot** treat the bundled circuits as production-grade.
  The Groth16 placeholder is fine for development, demos, and
  internal use; for a public release, pin to a host-supplied
  `circuits/` directory via `setCircuitsDir()` or
  `AIP_CIRCUITS_DIR`.
- The `aip-pots-v1` ceremony is single-party. If your threat
  model includes "the AIP module contributor is malicious," you
  MUST participate in (or wait for) the v1.1 community ceremony
  and pin to its output.
