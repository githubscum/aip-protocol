#!/usr/bin/env node
/**
 * @file init-keys.mjs
 * @description Generate the Ed25519 keypair for the dev-logs agent.
 *
 * Run once after cloning. The private key is written to
 * `keys/aip-private-key.json` and gitignored. The public DID document
 * is written to `keys/PUBLIC-AIP-DID.json` and committed.
 *
 * Usage:
 *   node dev-logs/scripts/init-keys.mjs
 *
 * The key is generated using Node's `crypto.generateKeyPairSync` with
 * `ed25519`. The DID is derived from the public key per the AIP spec
 * §5.1: did:aip:<agentType>:<base32(sha256(publicKey)[0:16])>.
 *
 * @module dev-logs/scripts/init-keys
 */

import {
  generateKeyPairSync,
  createHash,
  sign as edSign,
  verify as edVerify,
  createPrivateKey,
} from 'node:crypto';
import { writeFileSync, existsSync, readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const KEYS_DIR = resolve(__dirname, '..', 'keys');
const PRIVATE_PATH = resolve(KEYS_DIR, 'aip-private-key.json');
const PUBLIC_PATH  = resolve(KEYS_DIR, 'PUBLIC-AIP-DID.json');

const AGENT_TYPE = 'aip';

// base32 (RFC 4648, lowercase, no padding) of a Buffer
function base32LowerNoPad(bytes) {
  const ALPHABET = 'abcdefghijklmnopqrstuvwxyz234567';
  const out = [];
  let bits = 0;
  let value = 0;
  for (const b of bytes) {
    value = (value << 8) | b;
    bits += 8;
    while (bits >= 5) {
      bits -= 5;
      out.push(ALPHABET[(value >> bits) & 0x1f]);
    }
  }
  if (bits > 0) {
    out.push(ALPHABET[(value << (5 - bits)) & 0x1f]);
  }
  return out.join('');
}

function didFromPublicKey(publicKeyRaw) {
  // publicKeyRaw is the 32-byte Ed25519 public key as a Buffer
  const sha = createHash('sha256').update(publicKeyRaw).digest('hex');
  // Take the first 16 bytes (32 hex chars) as the DID suffix per AIP spec
  const suffix = sha.slice(0, 32);
  const b32 = base32LowerNoPad(Buffer.from(suffix, 'hex'));
  return `did:aip:${AGENT_TYPE}:${b32}`;
}

function publicKeyMultibase(rawPublicKey) {
  // Ed25519 multicodec prefix: 0xed 0x01
  const prefixed = Buffer.concat([Buffer.from([0xed, 0x01]), rawPublicKey]);
  return 'z' + prefixed.toString('base64url');
}

function selfSign(privateKeyRaw, publicKeyRaw, did) {
  // The "proof" is a self-signature over the DID + public key binding.
  // We sign: canonical(did || publicKeyMultibase || created)
  const created = new Date().toISOString();
  const message = Buffer.from(JSON.stringify({
    did,
    publicKeyMultibase: publicKeyMultibase(publicKeyRaw),
    created,
  }));
  // For Ed25519, the seed alone is sufficient; node:crypto accepts it
  // via { key: seed, format: 'jwk' } or via PKCS8.
  // Simplest: use the seed directly via a KeyObject.
  // Build PKCS8 PEM for Ed25519 from raw seed
  // Per RFC 8410: PKCS8 for Ed25519 wraps a 32-byte seed.
  // Node doesn't expose this directly, so we use the jwk format.
  const jwkPriv = {
    kty: 'OKP',
    crv: 'Ed25519',
    d: Buffer.from(privateKeyRaw).toString('base64url'),
    x: Buffer.from(publicKeyRaw).toString('base64url'),
  };
  const privKeyObj = createPrivateKey({ key: jwkPriv, format: 'jwk' });
  const sig = edSign(null, message, privKeyObj);
  return { created, proofValue: sig.toString('base64url') };
}

async function main() {
  if (existsSync(PRIVATE_PATH)) {
    console.error(`[init-keys] Private key already exists at ${PRIVATE_PATH}`);
    console.error('[init-keys] Refusing to overwrite. To rotate, see dev-logs/keys/README.md');
    process.exit(1);
  }

  console.log('[init-keys] Generating Ed25519 keypair...');
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');

  // Extract raw 32-byte public key from SPKI
  const rawPub = publicKey.export({ format: 'jwk' });
  const rawPriv = privateKey.export({ format: 'jwk' });
  const publicKeyRaw = Buffer.from(rawPub.x, 'base64url');
  const privateKeyRaw = Buffer.from(rawPriv.d, 'base64url');

  if (publicKeyRaw.length !== 32) {
    throw new Error(`[init-keys] Unexpected public key length: ${publicKeyRaw.length}`);
  }
  if (privateKeyRaw.length !== 32) {
    throw new Error(`[init-keys] Unexpected private key length: ${privateKeyRaw.length}`);
  }

  const did = didFromPublicKey(publicKeyRaw);

  console.log(`[init-keys] DID: ${did}`);
  console.log(`[init-keys] Public key (base64url): ${publicKeyRaw.toString('base64url')}`);

  // Self-sign
  const { created, proofValue } = selfSign(privateKeyRaw, publicKeyRaw, did);

  // Write private key (gitignored)
  const privateRecord = {
    _comment: 'AIP dev-logs Ed25519 private key. NEVER COMMIT. Lost = cannot sign new entries in chains signed with this key.',
    agentType: AGENT_TYPE,
    did,
    keyType: 'Ed25519',
    keyFormat: 'raw-32-byte-seed-base64url',
    created,
    privateKey: privateKeyRaw.toString('base64url'),
  };
  writeFileSync(PRIVATE_PATH, JSON.stringify(privateRecord, null, 2) + '\n');
  console.log(`[init-keys] Private key written to ${PRIVATE_PATH}`);

  // Write public DID (committed)
  const publicRecord = {
    did,
    controller: {
      id: did,
      type: 'Ed25519VerificationKey2020',
      publicKeyMultibase: publicKeyMultibase(publicKeyRaw),
    },
    created,
    updated: created,
    proof: {
      type: 'Ed25519Signature2020',
      verificationMethod: `${did}#controller`,
      created,
      proofValue,
    },
  };
  writeFileSync(PUBLIC_PATH, JSON.stringify(publicRecord, null, 2) + '\n');
  console.log(`[init-keys] Public DID written to ${PUBLIC_PATH}`);

  console.log('');
  console.log('[init-keys] Done. Next steps:');
  console.log('  1. Verify the private key file is gitignored (it is, by dev-logs/keys/.gitignore)');
  console.log('  2. Commit the public DID file (it is the canonical identity for the dev-logs)');
  console.log('  3. Run: node dev-logs/scripts/init-logs.mjs');
}

main().catch((err) => {
  console.error('[init-keys] Error:', err);
  process.exit(1);
});
