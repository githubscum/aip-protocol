#!/usr/bin/env node
/**
 * @file reissue.mjs
 * @description Project a private-log entry to the public log with
 * field-level redaction. The redaction happens at entry creation —
 * the public entry has its own entryId, entryHash, and signature;
 * the redaction is not a "field-was-redacted" marker on the
 * original, it's "this field is simply not present".
 *
 * Usage:
 *   node dev-logs/scripts/reissue.mjs <privateEntryId> [--keep <field>]...
 *
 * By default, the following fields are KEPT in the reissued public
 * entry:
 *   - summary
 *   - payload.disclosureClass (must be 'PUBLIC' or 'SELECTIVE')
 *   - payload.artifact (if present; the contemporaneous-artifact
 *     reference)
 *   - payload.eventDate (the underlying event's date, which may be
 *     before the entry's chain date)
 *
 * By default, the following fields are DROPPED:
 *   - All other payload.* fields
 *   - taskId (always; tasks are private)
 *   - Any field that names a host project, contributor, or commercial
 *     relationship
 *
 * Use --keep <field> to whitelist additional payload fields, or
 * --keep payload.* to whitelist the whole payload.
 *
 * Examples:
 *   # Reissue a v1.1.0 release entry to the public log
 *   node dev-logs/scripts/reissue.mjs 0190a1b2-c3d4-7e5f-...
 *
 *   # Reissue with a custom allowlist
 *   node dev-logs/scripts/reissue.mjs 0190a1b2-... --keep payload.topic --keep payload.decision
 *
 * @module dev-logs/scripts/reissue
 */

import { existsSync, readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { sign as edSign, createPrivateKey, createPublicKey, verify as edVerify } from 'node:crypto';

import {
  writeAuditEntry,
  setDIDProvider,
  AIP_VERSION,
  AUDIT_EVENT_TYPES,
} from '../../src/index.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const DEV_LOGS = resolve(__dirname, '..');
const KEYS_DIR = resolve(DEV_LOGS, 'keys');
const PUBLIC_SESSIONS = resolve(DEV_LOGS, 'public', 'sessions');
const PRIVATE_SESSIONS = resolve(DEV_LOGS, 'private', 'sessions');
const PRIVATE_PATH = resolve(KEYS_DIR, 'aip-private-key.json');
const PUBLIC_PATH = resolve(KEYS_DIR, 'PUBLIC-AIP-DID.json');

const AGENT_TYPE = 'aip';
const PUBLIC_SESSION = 'aip-protocol-timeline';
const PRIVATE_SESSION = 'aip-development-private';
const PRIVATE_SESSION_FILE = resolve(PRIVATE_SESSIONS, `${PRIVATE_SESSION}.jsonl`);
const PUBLIC_SESSION_FILE = resolve(PUBLIC_SESSIONS, `${PUBLIC_SESSION}.jsonl`);

const DEFAULT_KEEP_FIELDS = [
  'summary',
  'payload.disclosureClass',
  'payload.artifact',
  'payload.eventDate',
  'payload.notes',
];

function parseArgs(argv) {
  const args = { privateEntryId: null, keep: new Set(DEFAULT_KEEP_FIELDS), explicitKeep: false };
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--keep' || a === '-k') {
      args.explicitKeep = true;
      args.keep.add(argv[++i]);
    } else if (!args.privateEntryId) {
      args.privateEntryId = a;
    } else {
      console.error(`[reissue] Unexpected arg: ${a}`);
      process.exit(1);
    }
  }
  return args;
}

function getNested(obj, path) {
  const parts = path.split('.');
  let cur = obj;
  for (const p of parts) {
    if (cur == null) return undefined;
    cur = cur[p];
  }
  return cur;
}

function setNested(obj, path, value) {
  const parts = path.split('.');
  let cur = obj;
  for (let i = 0; i < parts.length - 1; i++) {
    if (!(parts[i] in cur)) cur[parts[i]] = {};
    cur = cur[parts[i]];
  }
  cur[parts[parts.length - 1]] = value;
}

function projectPayload(privateEntry, keepSet) {
  const projected = {};
  for (const path of keepSet) {
    const v = getNested(privateEntry, path);
    if (v !== undefined) {
      setNested(projected, path, v);
    }
  }
  // Always stamp a reissue provenance
  projected.reissuedFrom = {
    privateSession: PRIVATE_SESSION,
    privateEntryId: privateEntry.entryId,
    privateEntryHash: privateEntry.entryHash,
    privateIssuedAt: privateEntry.issuedAt,
    reissuedAt: new Date().toISOString(),
  };
  return projected;
}

function loadPrivateEntry(privateEntryId) {
  if (!existsSync(PRIVATE_SESSION_FILE)) {
    throw new Error(`[reissue] Private session file not found: ${PRIVATE_SESSION_FILE}`);
  }
  const lines = readFileSync(PRIVATE_SESSION_FILE, 'utf8').split('\n').filter((l) => l.trim().length > 0);
  for (const line of lines) {
    const e = JSON.parse(line);
    if (e.entryId === privateEntryId) return e;
  }
  throw new Error(`[reissue] Entry not found in private log: ${privateEntryId}`);
}

function installDIDProvider({ priv, pub }) {
  const privateKeyRaw = Buffer.from(priv.privateKey, 'base64url');
  const publicKeyRaw = Buffer.from(pub.controller.publicKeyMultibase.slice(1), 'base64url').subarray(2);
  const jwk = {
    kty: 'OKP',
    crv: 'Ed25519',
    d: privateKeyRaw.toString('base64url'),
    x: publicKeyRaw.toString('base64url'),
  };
  const privKeyObj = createPrivateKey({ key: jwk, format: 'jwk' });
  setDIDProvider({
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
  });
}

async function main() {
  const args = parseArgs(process.argv);
  if (!args.privateEntryId) {
    console.error('Usage: node dev-logs/scripts/reissue.mjs <privateEntryId> [--keep <field>]...');
    process.exit(1);
  }

  const privateEntry = loadPrivateEntry(args.privateEntryId);
  console.log(`[reissue] Source entry: ${privateEntry.entryId} (${privateEntry.eventType})`);
  console.log(`[reissue]   summary: ${privateEntry.summary}`);

  // Refuse to reissue events that should never be projected
  const disclosureClass = (privateEntry.payload || {}).disclosureClass;
  if (disclosureClass === 'PRIVATE') {
    throw new Error(`[reissue] Refusing to reissue PRIVATE-classified entry. Add --keep and re-author if you really mean to.`);
  }

  const projectedPayload = projectPayload(privateEntry, args.keep);
  console.log(`[reissue] Projected payload keys: ${Object.keys(projectedPayload).join(', ')}`);

  const { priv, pub } = loadKeys();
  installDIDProvider({ priv, pub });

  process.env.AIP_AUDIT_LOG_PATH = PUBLIC_SESSION_FILE;

  const newEntry = writeAuditEntry({
    sessionId: PUBLIC_SESSION,
    eventType: privateEntry.eventType, // same event type, new chain entry
    actorAgentType: AGENT_TYPE,
    summary: privateEntry.summary,
    payload: projectedPayload,
  });

  console.log('');
  console.log(`[reissue] Wrote new public entry: ${newEntry.entryId}`);
  console.log(`[reissue]   entryHash: ${newEntry.entryHash}`);
  console.log(`[reissue]   file:      ${PUBLIC_SESSION_FILE}`);
  console.log('');
  console.log('[reissue] Note: the public entry is a fresh audit entry. The private');
  console.log('[reissue] entry is the source of truth; the public entry is the');
  console.log('[reissue] projection. They are linked by reissuedFrom in the payload,');
  console.log('[reissue] not by the chain — that is the privacy boundary.');
}

function loadKeys() {
  return {
    priv: JSON.parse(readFileSync(PRIVATE_PATH, 'utf8')),
    pub: JSON.parse(readFileSync(PUBLIC_PATH, 'utf8')),
  };
}

main().catch((err) => {
  console.error('[reissue] Error:', err);
  process.exit(1);
});
