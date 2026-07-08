# Changelog

All notable changes to `@aip-protocol/aip` are recorded here. The
format follows [Keep a Changelog](https://keepachangelog.com/),
and this project adheres to [Semantic Versioning](https://semver.org/).

## [Unreleased]  -  License change to Apache 2.0

- **License changed from AGPL-3.0-or-later to Apache License 2.0**
  (2026-07-05). The reasoning is set out in §10.1 of the concise
  whitepaper (`docs/AIP-whitepaper-concise.md`). The spec
  remains under CC BY 4.0; the reference implementation is
  permissively licensed to maximize stack adoption. The
  conformance test suite verifies wire compatibility, not license.
  All SPDX headers in `src/`, `tests/`, `circuits/`, `scripts/`,
  and `examples/` have been updated.

## [1.1.0]  -  2026-07-02  -  Wire-breaking whitepaper alignment

v1.1.0 aligns the code to the canonical AIP whitepaper. The
whitepaper is now the authority of record; the code, the spec, and
this changelog are aligned to it. v1.1.0 is **wire-breaking**:
v1.0.1 envelopes cannot be re-verified as v1.1.0 (v1.0.1 audit
logs are still verifiable by `verifyChain`, which tolerates the
legacy field names).

### Added

- **`tests/envelope.test.js`** (8 cases)  -  wire-format conformance
  for the v1.1.0 envelope: shape, `envelopeId` uniqueness,
  `previousHash` chain break, `expiresAt` enforcement, future-dated
  `issuedAt`, tampered body, `aipVersion` mismatch.
- **`tests/auditLog.test.js`** (5 cases)  -  wire-format conformance
  for the v1.1.0 audit entry: `previousHash = null` on the first
  entry per §10.2, chain linking, `verifyChain` happy path,
  on-disk tamper detection, `listEntries` newest-first.
- **`expiresAt` field on `MessageEnvelope`**  -  default
  `issuedAt + 5 min`. Envelopes past their `expiresAt` are
  rejected with `AIP_ERR_001 HANDSHAKE_OFFER_EXPIRED` (the
  rejection error name is reused for envelope-level expiry per
  spec; an envelope-specific `AIP_ERR_046` may be added in v1.2).
- **`previousHash` field on `MessageEnvelope`**  -  SHA-256 chain
  anchor for the prior envelope's canonical body, or `null` on the
  first envelope of a session. Tampered chain → `AIP_ERR_009
  AUDIT_CHAIN_BROKEN` (reused for envelope chain).
- **`REPLY_SENT` state in the handshake** state machine
  (`src/handshake.js`)  -  observable between `OFFER_SENT` and the
  terminal `ESTABLISHED` / `OFFER_REJECTED`. v1.0.1 collapsed
  these; v1.1.0 exposes the gap for §6.7 ACK handling.
- **`CLOSED` state + `close()` method** on `HandshakeStateMachine`
   -  explicit session termination (v1.0.1 silently dropped
  sessions). Writes a `SESSION_CLOSE` audit entry.
- **`lightweight` flag in `HandshakeOfferBody`**  -  plumbed
  through to the OFFER body for the v1.2 `LIGHTWEIGHT_HANDSHAKE`
  interop mode (§6.5).
- **W3C `verificationMethod` array** on the DID document  -  was
  v1.0.1's `publicKey` field. The W3C `id`, `type`, and
  `publicKeyMultibase` (multibase `z...` Ed25519) are the
  canonical key representation.
- **Crockford Base32 random-id** in the DID method
  (`did:aip:<AGENT_TYPE>:<base32>`)  -  per whitepaper §2.1.
  128-bit CSPRNG, lowercase Crockford (no `i`, `l`, `o`, `u`).
- **50 error codes** per spec §16 (was 26 in v1.0.1). v1.0.1
  code-name drift corrected (e.g. `AIP_ERR_001` is now
  `HANDSHAKE_OFFER_EXPIRED`, not the v1.0.1 name).
- **`AGENT_TYPE_REGISTRY` + `isRegisteredAgentType()`**  -  canonical
  list of agent-type codes that go in the DID's
  `<AGENT_TYPE>` slot. Includes the new `ROUTER` and `EXECUTOR`
  types from whitepaper §2.1.
- **Capability vector canonical form**  -  `<domain>.<verb>[.<modifier>]`
  (e.g. `build.code`, `review.code`, `deploy.activate`). v1.0.1's
  mixed forms (`synthesize.code`, `analyze.code`,
  `delegate.activate`) are gone.
- **`TRUST_LEVEL_NAMES`** for v1.0.1 callers (one release of
  dual-publish before removal in v1.2).

### Changed  -  spec↔code alignment

- **§4 envelope wire format**  -  `messageId` → `envelopeId`,
  `sender.did` → `from`, `recipient.did` → `to`, `timestamp` →
  `issuedAt`. New required fields: `expiresAt`, `previousHash`.
  v1.0.1 fields are no longer accepted.
- **§10 audit entry wire format**  -  `auditId` → `entryId`,
  `actorDID` → `actorAgentType`, `timestamp` → `issuedAt`,
  `previousEntryHash` → `previousHash`. New required field:
  `aipVersion: "1.1.0"`.
- **§5 DID method**  -  `did:aip:<AGENT_TYPE>:<base32>` (was
  v1.0.1's `did:aip:<namespace>:<uuid-prefix>`). The
  `AIP_NAMESPACE` env var is removed.
- **§5 DID document**  -  W3C `verificationMethod` (was
  v1.0.1's `publicKey`). Dropped v1.0.1 fields that were not
  in the whitepaper: `version`, `owner`, `controller`,
  `delegationScope.allowedDelegators`, `auditEndpoint`.
- **§6 handshake body fields**  -  `requestedCapabilities` →
  `requestedCaps`, `matchedCapabilities` → `matchedCaps`,
  `missingCapabilities` → `unsupportedCapabilities`,
  `sessionPurpose` → `purpose`, `principalProof` →
  `principalAttestation`, `agentDID` → `agentDid`. Dropped
  v1.0.1 fields that were not in the whitepaper: `rateLimit`,
  `estimatedLatency`, `pricingModel`,
  `supportedAipVersions`, `deprecationNotices`.
- **§12 trust levels**  -  numeric `0..3`
  (`SELF_DECLARED=0`, `HANDSHAKE_SIGNED=1`, `ZKP_ATTESTED=2`,
  `MULTI_ISSUER=3`). Was v1.0.1's string enum
  (`VERIFIED`, `TRUSTED`, `PROVISIONAL`, `UNTRUSTED`).
- **§13 workflow state machine**  -  dropped v1.0.1's
  `AWAITING_APPROVAL` / `VETOED` (not in the spec). New
  canonical enum: `PENDING → RUNNING → COMPLETE | FAILED |
  CANCELLED`.
- **§14 key-rotation grace**  -  24h → 30d per spec §14.2.
- **Default `MAX_DELEGATION_DEPTH`**  -  2 → 5 per spec §7.4.
- **Default `SESSION_TTL_SECONDS`**  -  3600 → 86400 per spec
  §6.6.
- **Default rejection reason** in `HandshakeStateMachine`  - 
  `AIP_ERR_021 CAPABILITY_VECTOR_MISMATCH` (was
  `CAPABILITY_NOT_MET`).
- **`src/opal.js`**  -  removed the `AIP_CALLBACK_ENDPOINT`
  env-var read. The callback endpoint is now an explicit
  `OPALRunner` constructor parameter. The AIP module does
  not consult host-prefixed env vars.
- **`src/taskEnvelope.js`**  -  removed the
  `AIP_CALLBACK_ENDPOINT` env-var fallback in
  `buildTaskEnvelopeBody`. The callback endpoint is an
  explicit per-call parameter; the default is `null`.
- **`src/agentBus.js`**  -  all references to v1.0.1 envelope
  field names (`messageId`, `sender.did`, `recipient.did`,
  `timestamp`) replaced with the v1.1.0 names
  (`envelopeId`, `from`, `to`, `issuedAt`). The
  `fromAgentType` resolution path now uses
  `agentTypeForDid(envelope.from)`.

### Removed

- **`AIP_NAMESPACE` env var**  -  the AIP module is fully
  brand-neutral; the namespace concept is gone with the
  v1.0.1 DID method.
- **`AIP_CALLBACK_ENDPOINT` env var**  -  replaced by explicit
  constructor / per-call parameters on `OPALRunner` and
  `buildTaskEnvelopeBody`.
- **DID document fields**: `version`, `owner`, `controller`,
  `delegationScope`, `auditEndpoint` (v1.0.1-only fields;
  not in the whitepaper).
- **Handshake reply fields**: `rateLimit`, `estimatedLatency`,
  `pricingModel`, `supportedAipVersions`,
  `deprecationNotices` (v1.0.1-only fields; not in the
  whitepaper).
- **Workflow states**: `AWAITING_APPROVAL`, `VETOED`
  (v1.0.1-only host extensions; not in the spec).
- **`REVIEW-FOR-FRONTIER-MODEL.md`**  -  internal review notes
  not appropriate for a public release.
- **`tools/extract-docx.mjs`** + the `tools/` directory  -  a
  one-off whitepaper extraction helper. The whitepaper is
  canonical; this utility is no longer needed.
- **Local runtime state files** (`aip_audit.jsonl`,
  `aip_dids.json`, `aip_nullifiers.json`,
  `aip_conversations.jsonl`)  -  these were never meant to ship
  in the repo; `.gitignore` already excludes them.

### Fixed

- **`MessageEnvelope` chain-tracking bug**  -  v1.0.1 (and
  early v1.1.0) marked the envelopeId as seen and recorded
  the chain anchor in `createMessageEnvelope`, which made
  the local agent's own `verifyMessageEnvelope` call
  (e.g. `handshake.js`'s `verifyMessageEnvelope(this.offerEnvelope,
  this.initiatorAgentType)`) reject the envelope as a
  duplicate (`AIP_ERR_012`) or chain-mismatch
  (`AIP_ERR_009`). v1.1.0 splits the state into
  creator-side and verifier-side anchors: the constructor
  records a private chain anchor so subsequent envelopes in
  the same session auto-chain, and the verifier maintains
  its own anchor (initially empty per session) so the
  local agent's verify call is not poisoned by its own
  constructor.
- **`handshake.js` reject path**  -  the reject body's
  `rejectionReason` is now the spec `AIP_ERR_021
  CAPABILITY_VECTOR_MISMATCH` (was the v1.0.1
  `CAPABILITY_NOT_MET` string).

### Verified

- `npm test`  -  **24/24** (8 envelope + 5 audit + 5
  handshake + 6 attestation)
- `npm run smoke`  -  **14/14** (brand-neutrality, tests,
  public API surface, circuit artifacts)
- `src/` brand-neutrality CI  -  clean

### Day-0 cleanup (2026-07-04)

Two corrections to v1.1.0 applied before the public arXiv
announcement. No wire-format change. Audit log entries written
before this cleanup retain the v1.1.0 codes they were written
with  -  they are frozen historical records.

- **Error codes `AIP_ERR_051 ENVELOPE_VERSION_NOT_SUPPORTED`
  and `AIP_ERR_052 ENVELOPE_FRESHNESS_VIOLATION` allocated.**
  v1.1.0 reused `AIP_ERR_020` (registered as
  `CAPABILITY_EXPIRED`) for `aipVersion` mismatch and
  `AIP_ERR_013` (registered as `TASK_PAYLOAD_TOO_LARGE`) for
  `issuedAt` clock-skew. Both were semantically wrong: hosts
  routing on `errorCode` would route envelope-version
  failures to a capability-expiry handler and
  envelope-freshness failures to a task-payload-size
  handler. The legacy codes retain their original
  semantics; the new codes are the only ones used for
  envelope-version and envelope-freshness failures going
  forward. See `docs/aip-v1.0-spec.md` §16.10 and
  `src/constants.js` `AIP_ERROR_CODES`. Spec section added.

- **Real `aip-attest-v1` circuit shipped; placeholder test
  circuit removed.** v1.1.0 bundled the
  `circom_runtime` polynomial-iteration test circuit under
  the filename `aip-attest-v1.{wasm,zkey,
  verification_key.json}`. The filename promised one
  thing and the bytes delivered another. v1.1.0 cleanup
  replaces these artifacts with a real
  `aip-attest-v1` Poseidon-Merkle-in-circuit
  (`circuits/aip-attest-v1.circom` source committed) and
  pins the verification-key SHA-256 in `src/attestation.js`
  (`EXPECTED_VKEY_SHA256`). The single-party
  `aip-pots-v1` trusted setup transcript is committed at
  `circuits/aip-attest-v1.pots-transcript.txt` so the
  upgrade to a v1.2 community ceremony is mechanical. The
  `KNOWN-LIMITS.md` §1 "Groth16 placeholder" note is
  removed; the Groth16 / BN254 proving system itself
  remains the permitted variant per spec §5.3.7 (Halo2 /
  BN254 / IPA is the v1.2 normative migration).

### Upgrade path (for host maintainers)

v1.1.0 is **not** wire-compatible with v1.0.1. To upgrade:

1. Update all envelope consumers to read `envelopeId`, `from`,
   `to`, `issuedAt`, `expiresAt`, `previousHash` (not the
   v1.0.1 names).
2. Update all audit consumers to read `entryId`,
   `actorAgentType`, `issuedAt`, `previousHash` (not the
   v1.0.1 names).
3. Update any `did:aip:*` literal references to use the
   `did:aip:<AGENT_TYPE>:<base32>` form. Drop any reference
   to `AIP_NAMESPACE` or a "namespace" concept.
4. Register a `DIDProvider` at startup via
   `setDIDProvider({...})` so the AIP module can resolve
   DIDs and sign envelopes.
5. If you depend on `AIP_CALLBACK_ENDPOINT` (v1.0.1's env
   var for the task callback endpoint), supply the value
   explicitly via `OPALRunner` constructor or
   `buildTaskEnvelopeBody` parameter.
6. v1.0.1 audit logs can still be verified by
   `verifyChain` (it tolerates the legacy field names).
   v1.0.1 envelopes cannot be re-verified as v1.1.0  -  they
   must be re-issued as v1.1.0 envelopes.

### Out of scope for 1.1.0 (deferred to 1.2+)

- Halo2 / BN254 / IPA normative proving system
- Community Powers-of-Tau ceremony (`aip-pots-v1` is
  single-party)
- Remote peer resolution (wire-level)
- `LIGHTWEIGHT_HANDSHAKE` interop mode body (§6.5)  -  flag
  is plumbed; the JWT issuance/verification is a v1.2
  follow-up
- Production routing layer (§11)
- Public npm publish

## [1.0.1]  -  2026-06-30  -  Initial standalone release

The first standalone release of the AIP module, extracted from
the host application. The package is **open source**
(AGPL-3.0-or-later) and **brand-neutral at the contract level**:
it does not depend on, refer to, or leak the identity of the
host application. The brand-neutrality contract is what makes
the open-source nature of the protocol credible  -  any host, any
deployment, any founder can use these primitives.

### Added

- **README.md** rewritten with a real install path
  (`github:githubscum/aip-protocol#v1.0.1` until the npm
  package is published), corrected spec section list, and a
  status line that reflects v1.0.1 reality.
- **SECURITY.md**  -  vulnerability disclosure policy.
- **CONTRIBUTING.md**  -  PR process, brand-neutrality
  requirement, test command, and what does NOT belong in
  this package.
- **KNOWN-LIMITS.md**  -  explicit enumeration of what v1.0.1
  can and cannot do (Groth16 placeholder, single-party
  ceremony, etc.).
- **CHANGELOG.md** (this file).

### Changed  -  spec↔code alignment

- **§4.2 message types**  -  code now uses the 10 message
  types named in spec §4.2 (`HANDSHAKE_OFFER`,
  `HANDSHAKE_REPLY`, `TASK`, `RESULT`, `ERROR`, `AUDIT`,
  `ROUTING_DECISION`, `KEY_ROTATION`, `REVOCATION`, `ACK`).
  The pre-1.0 code used an 8-type set (`HELLO`, `CAPABILITY`,
  `ACCEPT`, `REJECT`, `TASK`, `RESULT`, `ERROR`, `CLOSE`).
- **§6 handshake**  -  the 4-step HELLO/CAPABILITY/ACCEPT/
  REJECT state machine is replaced by the 2-step
  HANDSHAKE_OFFER / HANDSHAKE_REPLY flow. The REPLY body
  carries a `decision: "accept" | "reject"` field (spec
  §6.3). The capability intersection gate is preserved: a
  REJECT must enumerate `missingCapabilities`.
- **`HandshakeStateMachine` API**  -  `sendHello()` →
  `sendOffer()`, `sendCapability()` + `accept()` collapsed
  into `sendReply()`. `runLocal()` is preserved as the
  v1.0.1 workhorse. Tests updated to the new shape.
- **State machine constants**  -  `OFFER_SENT`,
  `REPLY_SENT`, `ESTABLISHED`, `REJECTED` (matches spec
  §6.1).
- **`AIP_VERSION`** bumped from `'1.0'` to `'1.0.1'`.
- **`package.json` version** bumped from `0.1.0` to
  `1.0.1`.
- **§5.2 verification key type**  -  `KEY_TYPE_ED25519`
  constant retained as `Ed25519VerificationKey2020` (was
  already spec-compliant).
- **JSDoc section references** in `src/constants.js`
  updated to match the actual spec TOC (§3, §4, §5, §6,
  §7, §10, §12, §16, etc.).

### Removed

- **IKE-SPEC-AIP-001 brand-leak references** from
  `README.md` (footer paragraph) and `src/constants.js`
  (file header). The spec is fully brand-neutral; the
  historical identifier has no place in the standalone
  package.
- **"Ike Analytics"** copyright from `LICENSE` (AGPL
  appendix). Replaced with "AIP Protocol contributors."
- **Stale 4-message model references** in JSDoc throughout
  `src/handshake.js`, `src/messageEnvelope.js`,
  `src/peerRegistry.js`, `tests/handshake.test.js`.

### Fixed

- **MESSAGE_TYPES** no longer lists `HELLO`, `CAPABILITY`,
  `ACCEPT`, `REJECT`, or `CLOSE`  -  all consumers
  (message envelope validation, handshake state machine,
  tests) are aligned.
- **attestation.js**  -  JSDoc clarified to remove the
  contradiction between "placeholder test circuit" and
  "v0.3: real circuit." The current status is "Groth16
  permitted variant per §5.3.7; full aip-attest-v1 circuit
  is the v1.1 follow-up." See `KNOWN-LIMITS.md` for details.

### Verified

- `npm test`  -  **10/10** (6 attestation + 4 handshake)
- `npm run smoke`  -  **14/14** (brand-neutrality, tests,
  public API surface, circuit artifacts)
- `src/` brand-neutrality CI  -  clean
