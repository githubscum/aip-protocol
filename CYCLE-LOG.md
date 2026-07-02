# CYCLE LOG — @aip-protocol/aip

**Run date:** 2026-07-01
**Release:** v1.0.1
**Status:** Initial standalone release.

**Companion docs:**
- Normative spec: `docs/aip-v1.0-spec.md`
- README: `README.md` (status, install, scope)
- Brand-neutrality: `scripts/brand-neutrality.mjs` + `scripts/smoke.mjs` §1

---

## 0. How to read this log

This is the reasoning narrative for the v1.0.1 release — what got
built, why, and what a validator should check. If you only have
5 minutes, read §1 (top-level decisions) and §6 (what's NOT done).
The rest is reference.

Each section follows the same shape:
- **What was built** — files touched, what they do
- **Why this shape** — design trade-offs, alternatives considered
- **How to verify** — commands to rerun to reproduce

---

## 1. Top-level decisions

### 1.1 Product-neutrality as a hard requirement

`@aip-protocol/aip` is **product-neutral**. It does not depend
on, refer to, or leak the identity of any host application,
deployment, or founder. Three concrete rules follow from this:

1. **No application-specific strings in code, comments, or docs.**
   The brand-neutrality check in `scripts/brand-neutrality.mjs`
   scans every `.js` file in `src/` for forbidden patterns
   (application names, founder names, internal wrapper names)
   and exits non-zero on any match.
2. **Identity defaults are DI-injected, not built-in.** The
   `DIDProvider` interface (`src/didProvider.js`) refuses to
   construct a DID without an explicit provider. Hosts register
   their identity via `setDIDProvider({...})` at startup.
3. **No host-prefixed environment variables.** The principal,
   controller, audit endpoint, and callback endpoint all come
   from the provider, not from the process environment.

### 1.2 Spec compliance over backwards compatibility

v1.0.1 implements the message types, handshake state machine,
and body shapes named in `docs/aip-v1.0-spec.md` §4 and §6.
The pre-1.0 code in this repo used an earlier draft of the
spec with a different message-type set and a different
handshake flow. v1.0.1 aligns the code to the current spec.

**Why break instead of deprecate?**
- The package has not been published to npm yet (deferred to
  v1.1+ per `KNOWN-LIMITS.md`). There are no external consumers
  to break.
- A "both APIs" translation layer would have two sources of
  truth. The validator should verify the spec, not verify the
  translation layer.
- The 2-step `HANDSHAKE_OFFER` / `HANDSHAKE_REPLY` (with
  `decision: "accept" | "reject"`) is the spec's normative
  flow. The earlier 4-step model was a pre-spec sketch.

### 1.3 Groth16 placeholder is intentional

The attestation circuit at
`circuits/aip-attest-v1.{wasm,zkey,verification_key.json}` is
the Groth16 **permitted variant** per spec §5.3.7. It is not
the full `aip-attest-v1` circuit with Poseidon-Merkle-in-circuit
semantics. The full implementation is the v1.1 follow-up.

**What the placeholder proves:**
- The proving system integration (snarkjs, witness generation,
  Groth16 prover, BN254 curve) works end-to-end
- The signature/verification handshake on a real proof works
- The hash chain of attestation events is intact
- The 6 test cases in `tests/attestation.test.js` pass:
  happy path, tampered proof, wrong ceremonyId, expired epoch,
  forged commitmentRoot, valid proof with non-default inputs

**What the placeholder does NOT prove:**
- That the principal attestation semantic ("this principal is
  who they say they are") is real
- That nullifier uniqueness is enforced cryptographically
- That the ceremony transcript is meaningful

This is disclosed in `KNOWN-LIMITS.md` and `src/attestation.js`
JSDoc.

### 1.4 No npm publish in v1.0.1

The v1.0.1 release is on **GitHub** (annotated tag + release page),
not on the npm registry. The install path in the README is
`npm install github:githubscum/aip-protocol#v1.0.1` for that
reason. Public npm publish is deferred to v1.1+ — it requires:
- A maintainer npm account
- A scoped package (`@aip-protocol/aip`) configured for
  public distribution
- A CI workflow that publishes on tag push
- A proper `repository`, `bugs`, `homepage` field in
  `package.json` (currently absent — see §6.5)

The GitHub install works for anyone with read access to the
repo.

---

## 2. Spec↔code alignment (the core work)

### 2.1 Message types (§4.2)

**v1.0.1 implements the 10 message types named in spec §4.2:**
```
HANDSHAKE_OFFER, HANDSHAKE_REPLY, TASK, RESULT, ERROR, AUDIT,
ROUTING_DECISION, KEY_ROTATION, REVOCATION, ACK
```

**Files where these live:**
- `src/constants.js` — `MESSAGE_TYPES` enum + `AIP_VERSION` ('1.0' → '1.0.1')
- `src/messageEnvelope.js:104` — envelope validation
- `src/peerRegistry.js:128` — JSDoc

**How to verify:**
```bash
grep -rn "MESSAGE_TYPES\." src/
# Should reference only the 10 spec-named types
```

### 2.2 Handshake state machine (§6.1-§6.3)

**v1.0.1 implements the 2-step HANDSHAKE_OFFER → HANDSHAKE_REPLY
flow with `decision: "accept" | "reject"`.**

**API surface (`src/handshake.js`):**
- `sendOffer({ toDid, sessionId, body, opts })` — initiator side
- `sendReply(responderAgentType, { sessionId, decision, body, opts })` — responder side
- `sendResumeOffer(...)` — resume path (per §6.7)
- `runLocal({ initiatorAgentType, responderAgentType, sessionId, ... })` — synchronous workhorse
- `_buildReject(responderAgentType, missingCapabilities, reason)` — internal reject builder

**State machine constants (per §6.1):**
```
INITIATED → OFFER_SENT → ESTABLISHED | REJECTED
```

**`runLocal()` return shape:**
```js
{
  accepted: boolean,
  reason: 'CAPABILITY_NOT_MET' | 'PROTOCOL_VERSION_MISMATCH' | ...,
  sessionId: string,
  replyEnvelope: MessageEnvelope,
}
```

**Body shapes (per §6.2 + §6.3):**

`HANDSHAKE_OFFER` body:
```js
{
  agentDID: AgentDIDDocument,
  requestedCapabilities: string[],   // spec terms, e.g. "review.critique"
  sessionPurpose: string,
  principalProof: AttestationObject, // optional on resume
  resumeSessionId: string | null,
}
```

`HANDSHAKE_REPLY` body (accept):
```js
{
  decision: 'accept',
  matchedCapabilities: string[],
  sessionTtl: number,                 // seconds
  responderNonce: string,
  supportedCapabilities: string[],
  unsupportedCapabilities: string[],
  rateLimit: { maxJobsPerHour, maxConcurrentJobs },
  estimatedLatency: string,
  pricingModel: string,
  supportedAipVersions: string[],
  deprecationNotices: string[],
}
```

`HANDSHAKE_REPLY` body (reject):
```js
{
  decision: 'reject',
  rejectionReason: 'CAPABILITY_NOT_MET' | 'PROTOCOL_VERSION_MISMATCH' | ...,
  missingCapabilities: string[],
  supportedCapabilities: string[],
  unsupportedCapabilities: string[],
  // ... same pricing/limits/versions fields as accept
}
```

**How to verify:**
```bash
npm test -- tests/handshake.test.js
# 4 cases: happy path (accept), partial mismatch (reject),
# disjoint sets (reject), critique scenario (3 unsupported caps)
```

### 2.3 Verifying key type (§5.2)

`Ed25519VerificationKey2020` is the verification key type for
the canonical identity. The `KEY_TYPE_ED25519` constant is
exported from `src/constants.js`.

### 2.4 Audit event types (§10)

The audit event types (`TASK_SUBMITTED`, `TASK_STARTED`,
`TASK_COMPLETE`, `TASK_FAILED`, `SESSION_CLOSE`,
`ROUTING_DECISION`, `KEY_ROTATION`, `REVOCATION`,
`CONNECTOR_INGEST`, `CONNECTOR_AUTH`) are implemented in
`src/auditLog.js`. The `writeAuditEntry` API and the
hash-chain structure (`previousEntryHash` + `entryHash` +
Ed25519 `signature`) are unchanged across v1.0 → v1.0.1;
only the JSDoc references were updated to point at the
correct spec sections.

### 2.5 Other spec references updated

`src/constants.js` JSDoc had several wrong section numbers.
All section references were corrected against
`docs/aip-v1.0-spec.md` table of contents. This is a
documentation fix only; no code behavior changed.

---

## 3. Product-neutrality

### 3.1 What's enforced

The brand-neutrality check in `scripts/brand-neutrality.mjs`
scans every `.js` file in `src/` for forbidden patterns:
- `\bike\b` (lowercase, word-bounded)
- `\bisaac\b` (founder / author name)
- `aipBindings` (host-side wrapper)
- `ikeos` (host OS name)
- `\bpsp\b` (host product name)
- `process\.env\.PSP_` (host-prefixed env vars)

A line containing the documentation phrase "host-prefixed
env vars" is carved out (it describes the policy rather than
violates it). Everything else fails the check.

**How to verify:**
```bash
node scripts/brand-neutrality.mjs
# ✓ brand-neutrality: 18 files clean
```

The host-side smoke test in the consuming application also
runs a brand-neutrality check against the installed
`node_modules/@aip-protocol/aip/src/` directory. The check
passes (0 hits) for the v1.0.1 release.

### 3.2 What product-neutrality does NOT mean

- The host's identity defaults (controller DID, principal block,
  audit endpoint) are NOT embedded in the package. The host
  registers them via `setDIDProvider({...})`.
- The audit endpoint URL is not hardcoded. The host chooses its
  own endpoint and registers it.
- The capability vector for any agent is not pre-baked. The host
  defines what its agents can do.

What product-neutrality DOES mean is that the **code, comments,
docs, and metadata** of `@aip-protocol/aip` make no reference
to any specific host, deployment, or person. The interface
contract is "give me a DIDProvider, I'll handle envelopes,
signing, attestation, audit, and OPAL".

---

## 4. Governance docs

### 4.1 README.md (rewritten)

- Status: "v1.0.1 (initial standalone release)"
- Install: `npm install github:githubscum/aip-protocol#v1.0.1`
  (until npm publish, deferred to v1.1+)
- Spec TOC corrected to match the actual
  `docs/aip-v1.0-spec.md` structure (§3-§17)
- Sections: What is AIP? · Install · Quickstart · API ·
  Concepts · Spec Compliance · Security · Contributing ·
  License · Acknowledgments

### 4.2 SECURITY.md (new)

- Vulnerability disclosure policy
- Scope: what counts as a vuln in the AIP package
- Out-of-scope: host application issues
- Email placeholder (the maintainer email)

### 4.3 CONTRIBUTING.md (new)

- PR process (fork → branch → PR → CI → merge)
- Brand-neutrality requirement (re-emphasized)
- Test command (`npm test && node scripts/smoke.mjs`)
- What does NOT belong in this package (host-specific code,
  non-spec message types, etc.)
- Commit message convention (chore / feat / fix / docs)

### 4.4 KNOWN-LIMITS.md (new)

Explicit enumeration of v1.0.1 scope:
- **Groth16 placeholder, not full aip-attest-v1.** The circuit
  is real Groth16 over BN254, but the attestation semantics
  are not yet implemented. v1.1 follow-up.
- **Single-party ceremony, not community PoT.** The
  `aip-pots-v1` ceremony transcript was generated by one
  party. v1.1+ should have a community Powers-of-Tau.
- **No remote peer resolution.** Peers must be known in
  advance (registered via `peerRegistry`). Wire-level peer
  discovery is v1.1+.
- **No LIGHTWEIGHT_HANDSHAKE mode (§6.5).** Only the
  full HANDSHAKE_OFFER/HANDSHAKE_REPLY flow is implemented.
  The lightweight interop mode is v1.1+.
- **No production routing layer (§11).** The `OPALRunner`
  is the inner loop; routing decisions are host-implemented.
- **Not on npm registry.** GitHub install only.

### 4.5 CHANGELOG.md (new)

Full v1.0.1 entry with sections:
- **Added** — README install path, governance docs, version bump
- **Changed** — spec↔code alignment (message types, handshake,
  state machine, JSDoc sections)
- **Removed** — pre-1.0 message-type references, stale 4-step
  model references
- **Fixed** — MESSAGE_TYPES no longer lists pre-1.0 types,
  attestation.js JSDoc contradiction
- **Verified** — 10/10 tests, 14/14 smoke, brand-neutrality clean
- **Out of scope** — Halo2 normative, community PoT, full
  aip-attest-v1, etc.

### 4.6 What was NOT added (intentionally)

- **No `repository`/`bugs`/`homepage` field in `package.json`**
  — would be required for npm publish, but we're not publishing
  yet. v1.1 follow-up.
- **No CI workflow file** (`.github/workflows/*.yml`) — would
  be the right place for "test on PR" + "smoke on PR" + "smoke
  on tag". Not added because the repo is private to one
  maintainer and not yet open for external PRs. v1.1 follow-up.
- **No `CODEOWNERS`** — same reason.
- **No `dependabot.yml`** — same reason.

---

## 5. Verification

### 5.1 Unit tests

```bash
$ cd C:\Users\liemi\aip-protocol
$ npm test
ℹ tests 10
ℹ pass 10
ℹ fail 0
ℹ duration_ms 1657
```

Test files:
- `tests/attestation.test.js` — 6 cases (happy, tampered,
  wrong ceremony, expired, forged commitmentRoot, non-default
  inputs)
- `tests/handshake.test.js` — 4 cases (accept, partial reject,
  disjoint reject, critique scenario)

### 5.2 Brand-neutrality + smoke

```bash
$ node scripts/smoke.mjs
✓ 14/14 checks passed
  - src/ has no host-specific strings
  - handshake.test.js 4/4
  - attestation.test.js 6/6
  - public API surface (8 exports)
  - circuit artifacts (3 files present)
```

### 5.3 Real-world integration (host application)

A host installs `@aip-protocol/aip` via `file:../../aip-protocol`
(local dev) and runs its own integration smoke test. The host
smoke covers:
- Server health + connectors + audit chain
- Brand-neutrality of the installed package
- LICENSE compliance
- The same 4 handshake tests (run from the installed copy,
  not from aip-protocol's own `tests/`)

```bash
✓ 18/18 checks passed
```

### 5.4 End-to-end demo (the gold standard)

A real-world 5-turn multi-agent conversation produces:

1. **HANDSHAKE_OFFER** with a 1684-byte real ZK principal proof
   (Groth16 over BN254, generated in ~400ms)
2. **HANDSHAKE_REPLY** with `decision: "reject"`,
   `rejectionReason: "CAPABILITY_NOT_MET"`,
   `missingCapabilities: [...]`
3. **TASK** envelope with the real chat-generated summary

All messages have `verify.valid: true`, all are on
`aipVersion: "1.0.1"`, all are in the hash-chained audit log.

---

## 6. What's NOT done

### 6.1 Code review of `src/handshake.js` after the rewrite

I rewrote the state machine and ran the 4 tests. I did not do a
line-by-line diff against a reference implementation. The state
machine constants match spec §6.1, the body shapes match spec
§6.2-§6.3, and the 4 tests pass — but edge cases (e.g., what
happens if `sendOffer` is called twice in a row? what if the
responder's `decision` is something other than "accept" or
"reject"?) may have unspecified behavior.

A validator should read `src/handshake.js` end-to-end and
question each state transition.

### 6.2 Fuzz testing of the envelope validator

`messageEnvelope.js`'s `verifyMessageEnvelope` is tested with
a valid envelope in the smoke check. I did not test it with
malformed inputs (missing `sender`, wrong signature scheme,
body size over the limit, replay of an old envelope, etc.).

A validator should write a property-based test or a fuzz
campaign against the validator.

### 6.3 Performance test of the audit chain

The hash chain is O(n) to verify. With ~50 entries in a typical
demo session + thousands of routing-decision entries in
production, the chain should still verify in <1s. I have not
benchmarked this.

A validator should benchmark `verifyChain` with a large
session log.

### 6.4 No public npm publish dry-run

`npm publish --dry-run` would catch metadata errors (missing
`repository`, `bugs`, `homepage` fields). I did not run this
because we're not publishing in v1.0.1. The dry-run should
be a v1.1 first step.

### 6.5 No `repository`/`bugs`/`homepage` fields in package.json

Required for npm publish. Not added. v1.1 follow-up.

### 6.6 No CI workflow

`npm test && node scripts/smoke.mjs` should run on every PR
and every tag push. No `.github/workflows/*.yml` is configured.
v1.1 follow-up.

### 6.7 The v1.0.1 release commit is on a private repo

The `githubscum/aip-protocol` repo is private. The release tag
and the GitHub release page exist but are not accessible to
the public. This is fine for the current state (the host is
the only consumer), but a v1.1 release to a public audience
would need the repo to be made public OR the package to be
published to npm.

### 6.8 `KNOWN-LIMITS.md` is honest but may undersell v1.0.1

The "limits" doc is what the package does NOT do. A reader who
only reads `KNOWN-LIMITS.md` may come away thinking v1.0.1 is
less than it is. The README's "Status" line should be the
counterweight: "v1.0.1 (initial standalone release)" — this
is a real, working, test-passing release. The limits are
honestly disclosed, not the headline.

### 6.9 The host integration smoke is not in this repo

The 18-check host integration smoke lives in the consuming
application's repo (e.g. a host that ships `@aip-protocol/aip`
as a dependency). The aip-protocol repo only has
the 14-check `scripts/smoke.mjs` (brand-neutrality +
package-level tests). A v1.1 follow-up would be to move the
"real-world integration" smoke into a separate test fixture
in aip-protocol that can be run by external consumers to
verify the package works in a real scenario (not just unit
tests).

---

## 7. Validator checklist

If you (the validator) have 5 minutes:

```bash
# 1. Unit tests
cd C:\Users\liemi\aip-protocol
npm test                  # 10/10

# 2. Brand-neutrality + smoke
node scripts/smoke.mjs   # 14/14

# 3. Verify the spec/code alignment
grep -rn "MESSAGE_TYPES\." src/    # only 10 spec-named types
grep -rn "HELLO\|CAPABILITY\|ACCEPT\|REJECT\|CLOSE" src/  # 0 hits in code

# 4. Verify the LICENSE is clean
head -5 LICENSE
tail -5 LICENSE           # "AIP Protocol contributors"

# 5. Verify the GitHub release exists
curl -sI "https://github.com/githubscum/aip-protocol/releases/tag/v1.0.1"
# HTTP/2 200 (or 404 if private)
```

If all 5 work, v1.0.1 is real. If any fail, this CYCLE-LOG
will help you figure out which assumption broke.

---

## 8. Open questions for the validator

1. **Is the Groth16 placeholder acceptable as a v1.0.1 release
   primitive?** It's real math, but the attestation semantics
   are not the spec's full `aip-attest-v1`. Disclosed in
   `KNOWN-LIMITS.md`. Is this OK or should the package refuse
   to expose `attest()` until the full circuit is in?

2. **Is the brand-neutrality check strict enough?** The
   smoke check scans for a fixed set of forbidden patterns.
   It would not catch a previously-unknown application name.
   Is this sufficient or should there be a deeper scan?

3. **Is the 2-step HANDSHAKE_OFFER/REPLY sufficient for the
   capability-intersection gate?** The 4 cases in
   `tests/handshake.test.js` exercise the happy path, partial
   mismatch, disjoint sets, and a 3-cap critique scenario.
   Are there cases not covered (e.g., a responder with an
   EMPTY capability vector — should it REJECT everything by
   default, or is empty-vector a protocol error)?

4. **Should the package refuse to install if `DIDProvider`
   is not registered?** Currently the package imports fine
   without one; the first call to `getDID()` throws. A
   validator might prefer a "fail at import time" semantic
   for a stricter contract. The tradeoff: harder to test
   modules in isolation, but catches misconfiguration earlier.

5. **Is the v1.0.1 release on a private GitHub repo an
   acceptable "initial release"?** The README install path
   `github:githubscum/aip-protocol#v1.0.1` only works for
   people with read access. For a true public v1.0.1, the
   repo would need to be public OR the package would need
   to be on npm.

---

*End of v1.0.1 release cycle log.*
