# Changelog

All notable changes to `@aip-protocol/aip` are recorded here. The
format follows [Keep a Changelog](https://keepachangelog.com/),
and this project adheres to [Semantic Versioning](https://semver.org/).

## [1.0.1] — 2026-06-30 — Initial standalone release

The first standalone release of the AIP module, extracted from the
host application (ike OS / PSP monorepo). The package is
**brand-neutral**: it does not depend on, refer to, or leak the
identity of the host application.

### Added

- **README.md** rewritten with a real install path
  (`github:githubscum/aip-protocol#v1.0.1` until the npm package is
  published), corrected spec section list, and a status line that
  reflects v1.0.1 reality.
- **SECURITY.md** — vulnerability disclosure policy.
- **CONTRIBUTING.md** — PR process, brand-neutrality requirement,
  test command, and what does NOT belong in this package.
- **KNOWN-LIMITS.md** — explicit enumeration of what v1.0.1 can and
  cannot do (Groth16 placeholder, single-party ceremony, etc.).
- **CHANGELOG.md** (this file).

### Changed — spec↔code alignment

- **§4.2 message types** — code now uses the 10 message types named
  in spec §4.2 (`HANDSHAKE_OFFER`, `HANDSHAKE_REPLY`, `TASK`,
  `RESULT`, `ERROR`, `AUDIT`, `ROUTING_DECISION`, `KEY_ROTATION`,
  `REVOCATION`, `ACK`). The pre-1.0 code used an 8-type set
  (`HELLO`, `CAPABILITY`, `ACCEPT`, `REJECT`, `TASK`, `RESULT`,
  `ERROR`, `CLOSE`).
- **§6 handshake** — the 4-step HELLO/CAPABILITY/ACCEPT/REJECT
  state machine is replaced by the 2-step HANDSHAKE_OFFER /
  HANDSHAKE_REPLY flow. The REPLY body carries a `decision: "accept"
  | "reject"` field (spec §6.3). The capability intersection gate
  is preserved: a REJECT must enumerate `missingCapabilities`.
- **`HandshakeStateMachine` API** — `sendHello()` →
  `sendOffer()`, `sendCapability()` + `accept()` collapsed into
  `sendReply()`. `runLocal()` is preserved as the v1.0.1
  workhorse. Tests updated to the new shape.
- **State machine constants** — `OFFER_SENT`, `REPLY_SENT`,
  `ESTABLISHED`, `REJECTED` (matches spec §6.1).
- **`AIP_VERSION`** bumped from `'1.0'` to `'1.0.1'`.
- **`package.json` version** bumped from `0.1.0` to `1.0.1`.
- **§5.2 verification key type** — `KEY_TYPE_ED25519` constant
  retained as `Ed25519VerificationKey2020` (was already
  spec-compliant).
- **JSDoc section references** in `src/constants.js` updated to
  match the actual spec TOC (§3, §4, §5, §6, §7, §10, §12, §16,
  etc.).

### Removed

- **IKE-SPEC-AIP-001 brand-leak references** from `README.md`
  (footer paragraph) and `src/constants.js` (file header). The
  spec is fully brand-neutral; the historical identifier has no
  place in the standalone package.
- **"Ike Analytics"** copyright from `LICENSE` (AGPL appendix).
  Replaced with "AIP Protocol contributors."
- **Stale 4-message model references** in JSDoc throughout
  `src/handshake.js`, `src/messageEnvelope.js`, `src/peerRegistry.js`,
  `tests/handshake.test.js`.

### Fixed

- **MESSAGE_TYPES** no longer lists `HELLO`, `CAPABILITY`, `ACCEPT`,
  `REJECT`, or `CLOSE` — all consumers (message envelope
  validation, handshake state machine, tests) are aligned.
- **attestation.js** — JSDoc clarified to remove the contradiction
  between "placeholder test circuit" and "v0.3: real circuit."
  The current status is "Groth16 permitted variant per §5.3.7;
  full aip-attest-v1 circuit is the v1.1 follow-up." See
  `KNOWN-LIMITS.md` for details.

### Verified

- `npm test` — **10/10** (6 attestation + 4 handshake)
- `npm run smoke` — **14/14** (brand-neutrality, tests, public API
  surface, circuit artifacts)
- `src/` brand-neutrality CI — clean

### Out of scope for 1.0.1 (deferred to 1.1+)

- Halo2 / BN254 / IPA normative proving system
- Community Powers-of-Tau ceremony (`aip-pots-v1` is single-party)
- Full `aip-attest-v1` Poseidon-Merkle-in-circuit implementation
- Remote peer resolution (wire-level)
- `LIGHTWEIGHT_HANDSHAKE` interop mode (§6.5)
- Production routing layer (§11)
- Public npm publish
