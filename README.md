# @aip-protocol/aip

> **Status:** pre-1.0. The API surface is stable but may shift before
> the 1.0 cut. Anything tagged `NORMATIVE` in
> [`docs/aip-v1.0-spec.md`](docs/aip-v1.0-spec.md) is locked.

The **Agent Interoperability Protocol (AIP)** is a brand-neutral,
embeddable set of primitives for cognitive workflows between software
agents: W3C-style `did:aip:*` identifiers, Ed25519 signing, a
hash-chained signed audit log, a §6 MessageEnvelope contract, a §8
handshake (capability intersection), the §7.2 OPAL cycle
(ORIENT → PLAN → EXECUTE → LEARN), and a §5.3 use-once ZK
attestation (Groth16 / BN254).

The AIP module is **product-neutral**: it refuses to construct a
DID, sign an envelope, or write an audit entry until the host
application supplies a [`DIDProvider`](#didprovider) at startup.

---

## Install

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

`getPrincipal()` is optional. The handshake (§8) uses it to build
the principalProof's public inputs; providers that don't need ZK
attestation can omit it and the handshake falls back to a
non-ZK mode.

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

The spec identifier `IKE-SPEC-AIP-001` is preserved in
[`docs/aip-v1.0-spec.md`](docs/aip-v1.0-spec.md) for traceability
from before this package was extracted from the ike OS / PSP
monorepo. The protocol itself is fully product-neutral; the
identifier is a historical artifact, not a branding claim.

## Spec

- [`docs/aip-v1.0-spec.md`](docs/aip-v1.0-spec.md) — the
  authoritative protocol specification.
- Sections: §3 design principles, §5 identity, §6 messages,
  §7 workflows, §8 handshake, §9 errors, §10 audit, §11
  session, §12 routing, §15 governance, §16 crypto.
