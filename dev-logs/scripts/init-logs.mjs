#!/usr/bin/env node
/**
 * @file init-logs.mjs
 * @description Bootstrap both public and private audit logs with
 * SESSION_OPEN entries. Idempotent: refuses to overwrite an existing
 * bootstrap.
 *
 * Usage:
 *   node dev-logs/scripts/init-logs.mjs
 *
 * Each log gets one session file with a SESSION_OPEN entry. The
 * public log's SESSION_OPEN includes the honest bootstrap clause
 * (events before 2026-07-08 are reconstructed from artifacts).
 *
 * @module dev-logs/scripts/init-logs
 */

import { existsSync, writeFileSync, mkdirSync, readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  createHash,
  sign as edSign,
  createPrivateKey,
  createPublicKey,
  verify as edVerify,
} from 'node:crypto';

import {
  writeAuditEntry,
  setDIDProvider,
  setDataStore,
  AIP_VERSION,
  AUDIT_EVENT_TYPES,
} from '../../src/index.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, '..', '..');
const DEV_LOGS = resolve(__dirname, '..');
const KEYS_DIR = resolve(DEV_LOGS, 'keys');
const PUBLIC_SESSIONS = resolve(DEV_LOGS, 'public', 'sessions');
const PRIVATE_SESSIONS = resolve(DEV_LOGS, 'private', 'sessions');
const PRIVATE_PATH = resolve(KEYS_DIR, 'aip-private-key.json');
const PUBLIC_PATH = resolve(KEYS_DIR, 'PUBLIC-AIP-DID.json');

const AGENT_TYPE = 'aip';
const PUBLIC_SESSION = 'aip-protocol-timeline';
const PRIVATE_SESSION = 'aip-development-private';
const BOOTSTRAP_DATE = '2026-07-08';

function loadKeys() {
  if (!existsSync(PRIVATE_PATH)) {
    console.error(`[init-logs] Missing private key at ${PRIVATE_PATH}`);
    console.error('[init-logs] Run init-keys.mjs first.');
    process.exit(1);
  }
  if (!existsSync(PUBLIC_PATH)) {
    console.error(`[init-logs] Missing public DID at ${PUBLIC_PATH}`);
    process.exit(1);
  }
  const priv = JSON.parse(readFileSync(PRIVATE_PATH, 'utf8'));
  const pub = JSON.parse(readFileSync(PUBLIC_PATH, 'utf8'));
  if (priv.did !== pub.did) {
    throw new Error('[init-logs] DID mismatch between private and public key files');
  }
  return { priv, pub };
}

function installDIDProvider({ priv, pub }) {
  // The AIP module's setDIDProvider expects:
  //   - getDID(agentType) -> { did, agentType, document, ... }
  //   - sign(agentType, bytes) -> base64url
  //   - verify(agentType, sig, bytes) -> boolean
  // `bytes` is the canonical-JSON string from auditLog.js.
  const privateKeyRaw = Buffer.from(priv.privateKey, 'base64url');
  const publicKeyRaw = Buffer.from(pub.controller.publicKeyMultibase.slice(1), 'base64url').subarray(2);
  const jwk = {
    kty: 'OKP',
    crv: 'Ed25519',
    d: privateKeyRaw.toString('base64url'),
    x: publicKeyRaw.toString('base64url'),
  };
  const privKeyObj = createPrivateKey({ key: jwk, format: 'jwk' });

  const didProvider = {
    getDID: (agentType) => {
      if (agentType !== AGENT_TYPE) {
        throw new Error(`[didProvider] Unknown agentType: ${agentType}`);
      }
      return {
        did: pub.did,
        agentType: AGENT_TYPE,
        document: {
          id: pub.did,
          verificationMethod: [{
            id: `${pub.did}#keys-1`,
            type: 'Ed25519VerificationKey2020',
            publicKeyJwk: {
              kty: 'OKP',
              crv: 'Ed25519',
              x: publicKeyRaw.toString('base64url'),
            },
          }],
        },
      };
    },
    sign: (agentType, bytes) => {
      if (agentType !== AGENT_TYPE) {
        throw new Error(`[didProvider] sign() called with wrong agentType: ${agentType}`);
      }
      const buf = typeof bytes === 'string' ? Buffer.from(bytes, 'utf8') : Buffer.from(bytes);
      const sig = edSign(null, buf, privKeyObj);
      return sig.toString('base64url');
    },
    verify: (agentType, sig, bytes) => {
      if (agentType !== AGENT_TYPE) return false;
      const pubKeyObj = createPublicKey({ key: jwk, format: 'jwk' });
      const buf = typeof bytes === 'string' ? Buffer.from(bytes, 'utf8') : Buffer.from(bytes);
      try {
        return edVerify(null, buf, pubKeyObj, Buffer.from(sig, 'base64url'));
      } catch {
        return false;
      }
    },
  };

  setDIDProvider(didProvider);
}

function installDataStore(sessionId, sessionsDir) {
  // The AIP module's auditLog uses a default on-disk JSONL store
  // (env: AIP_AUDIT_LOG_PATH). For dual logs, we override the path
  // per session.
  // Set AIP_AUDIT_LOG_PATH for the duration of the writeAuditEntry call.
  const sessionFile = resolve(sessionsDir, `${sessionId}.jsonl`);
  const dataStore = {
    // data store contract is implementation-specific; AIP's auditLog
    // module uses an internal JSONL appender. We override by env var.
  };
  // We'll handle this by setting process.env.AIP_AUDIT_LOG_PATH
  // before each writeAuditEntry call.
  return sessionFile;
}

async function openSession({ sessionId, sessionsDir, summary, payload }) {
  const sessionFile = resolve(sessionsDir, `${sessionId}.jsonl`);
  if (existsSync(sessionFile)) {
    console.log(`[init-logs] Session already exists: ${sessionFile}`);
    return;
  }
  if (!existsSync(sessionsDir)) {
    mkdirSync(sessionsDir, { recursive: true });
  }

  // AIP's auditLog reads AIP_AUDIT_LOG_PATH from env. We set it
  // before each write to direct output to the right session file.
  process.env.AIP_AUDIT_LOG_PATH = sessionFile;

  const entry = writeAuditEntry({
    sessionId,
    eventType: AUDIT_EVENT_TYPES.SESSION_OPEN,
    actorAgentType: AGENT_TYPE,
    summary,
    payload,
  });

  console.log(`[init-logs] Wrote SESSION_OPEN to ${sessionFile}`);
  console.log(`[init-logs]   entryId: ${entry.entryId}`);
  console.log(`[init-logs]   entryHash: ${entry.entryHash}`);
}

async function main() {
  const { priv, pub } = loadKeys();
  await installDIDProvider({ priv, pub });

  console.log(`[init-logs] AIP version: ${AIP_VERSION}`);
  console.log(`[init-logs] Agent DID:   ${pub.did}`);
  console.log('');

  // Public log SESSION_OPEN
  await openSession({
    sessionId: PUBLIC_SESSION,
    sessionsDir: PUBLIC_SESSIONS,
    summary: `AIP protocol timeline — public log (v${AIP_VERSION})`,
    payload: {
      bootstrapDate: BOOTSTRAP_DATE,
      aipVersion: AIP_VERSION,
      controller: pub.did,
      logKind: 'PUBLIC',
      session: PUBLIC_SESSION,
      bootstrapClause: [
        `This log was bootstrapped on ${BOOTSTRAP_DATE}.`,
        'Events dated before this date are reconstructed from contemporaneous',
        'artifacts (GitHub commit history, Zenodo DOI timestamps, OpenTimestamps',
        'anchors, release tags). The reconstruction is verifiable: each event',
        'references the underlying artifact in its payload.',
        'The chain itself is signed live from this date forward; every entry',
        'from this date onward was committed at the time it happened.',
      ].join(' '),
      artifactAnchors: {
        // To be populated as anchors are created. See dev-logs/OPS.md.
        github: null,
        zenodo: null,
        opentimestamps: null,
      },
    },
  });

  // Private log SESSION_OPEN
  await openSession({
    sessionId: PRIVATE_SESSION,
    sessionsDir: PRIVATE_SESSIONS,
    summary: `AIP development — private log (v${AIP_VERSION})`,
    payload: {
      bootstrapDate: BOOTSTRAP_DATE,
      aipVersion: AIP_VERSION,
      controller: pub.did,
      logKind: 'PRIVATE',
      session: PRIVATE_SESSION,
      bootstrapClause: [
        'This is the private development log for AIP. It is the source of truth.',
        'The public log is a curated projection of this log. Pre-bootstrap events',
        'are reconstructed from memory and from contemporaneous artifacts; they',
        'are written as audit entries dated to the underlying artifact, not the',
        'reconstruction. Reconstruction is marked with payload.reconstructed: true.',
      ].join(' '),
    },
  });

  console.log('');
  console.log('[init-logs] Done. Both logs bootstrapped.');
  console.log('[init-logs] Next: run scripts/dev-timeline.mjs to scaffold the reconstruction entries.');
}

main().catch((err) => {
  console.error('[init-logs] Error:', err);
  process.exit(1);
});
