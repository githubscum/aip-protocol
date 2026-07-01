# @aip-protocol/aip

> **Status:** v1.0.1 (initial standalone release). Anything tagged
> `NORMATIVE` in [`docs/aip-v1.0-spec.md`](docs/aip-v1.0-spec.md) is
> locked; the spec is the authority of record. See
> [`KNOWN-LIMITS.md`](KNOWN-LIMITS.md) for the documented v1.0.1 scope
> boundaries (Groth16 as a permitted proving-system variant, single-party
> ceremony PENDING, no production Halo2 tooling yet).

The **Agent Interoperability Protocol (AIP)** is a brand-neutral,
embeddable set of primitives for cognitive workflows between software
agents: W3C-style `did:aip:*` identifiers, Ed25519 signing, a
hash-chained signed audit log, a §4 MessageEnvelope contract, a §6
handshake (capability intersection), the §13 OPAL cycle
(ORIENT → PLAN → EXECUTE → LEARN), and a §5.3 use-once ZK
attestation (Halo2 / BN254 normative, Groth16 as a permitted variant).

The AIP module is **product-neutral**: it refuses to construct a
DID, sign an envelope, or write an audit entry until the host
application supplies a [`DIDProvider`](#didprovider) at startup.

---

## Install

The package is not yet published to the public npm registry. Install
directly from the source repository:

```bash
npm install github:githubscum/aip-protocol#v1.0.1
```

Or pin to a specific commit:

```bash
npm install github:githubscum/aip-protocol#<commit-sha>
```

Once the package is published to npm, replace with:

```bash
npm install @aip-protocol/aip
```

## Quick start

```js
import {
  setDIDProvider,
  getDIDProvider,
  createMessageEnvelope,
  verifyMessageEnvelope,
  writeAuditEntry,
  AIP_VERSION,
} from '@aip-protocol/aip';

// 1. Wire identity. The host application decides where keys live.
setDIDProvider({
  getDID:     (agentType) => /* your local registry lookup */,
  sign:       (agentType, bytes) => /* your local key */,
  verify:     (agentType, sig, bytes) => /* verify */,
  getPrincipal: () => ({ id: '...', commitment: '...' }),
});

// 2. Build a signed envelope.
const env = createMessageEnvelope({
  fromAgentType: 'BUILDER',
  toDid:         'did:aip:remote:reviewer-7',
  sessionId:     'sess-001',
  messageType:   'TASK',
  body:          { /* task body */ },
});

// 3. Audit it.
writeAuditEntry({
  sessionId:      'sess-001',
  eventType:      'TASK_SUBMITTED',
  actorAgentType: 'BUILDER',
  summary:        'sent TASK to reviewer-7',
  payload:        { envelopeId: env.messageId },
});
```

## DIDProvider

The AIP module never reads host-prefixed environment variables or
hardcodes a default controller. Identity comes from the host
application via `setDIDProvider({...})`. The required shape:

```ts
type DIDProvider = {
  getDID(agentType: string): AgentDIDRecord;
  sign(agentType: string, payload: Buffer | Uint8Array | string): string;
  verify(agentType: string, sig: string, payload: Buffer | Uint8Array | string): boolean;
  getPrincipal?(): { id: string; commitment: string };
};
```

`getPrincipal()` is optional. The handshake (§6) uses it to build
the principalAttestation's public inputs; providers that don't need ZK
attestation can omit it and the handshake falls back to the
`LIGHTWEIGHT_HANDSHAKE` interop mode (§6.5).

## DataStore (forward direction)

A `DataStore` seam is defined but optional. AIP modules currently
write to package-internal JSONL/JSON paths. A future version
will route all reads/writes through `getDataStore()`.

## Circuits

The Groth16 circuit artifacts for the §5.3 attestation live at
`circuits/` in this package. Hosts that want to pin their own
build can override:

```js
import { setCircuitsDir } from '@aip-protocol/aip';
setCircuitsDir('/path/to/host/circuits');
// or via env: AIP_CIRCUITS_DIR=/path/to/host/circuits
```

The package ships build outputs only (`.wasm`, `.zkey`,
`verification_key.json`) — the `.circom` source and the
ceremony transcript are not included.

## Test

```bash
npm test      # node:test — 10 cases (4 handshake + 6 attestation)
npm run smoke # brand-neutrality + barrel-export + smoke
```

## License

**AGPL-3.0-or-later** — see [`LICENSE`](LICENSE).

## Spec

- [`docs/aip-v1.0-spec.md`](docs/aip-v1.0-spec.md) — the
  authoritative protocol specification (v1.0.1, normative).
- [`KNOWN-LIMITS.md`](KNOWN-LIMITS.md) — what is and is not in scope
  for v1.0.1.
- [`SECURITY.md`](SECURITY.md) — vulnerability disclosure policy.
- [`CONTRIBUTING.md`](CONTRIBUTING.md) — how to propose changes.

Spec sections: §3 conventions, §4 message envelope, §5 identity &
attestation, §6 handshake & session lifecycle, §7 task envelopes, §8
result envelopes, §9 error envelopes, §10 audit log, §11 routing,
§12 trust levels & capability vectors, §13 workflow & OPAL, §14 key
management, §15 conformance, §16 error code registry, §17 change log.
