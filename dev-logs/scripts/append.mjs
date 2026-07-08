#!/usr/bin/env node
/**
 * @file append.mjs
 * @description Append a single audit event to one of the dev logs.
 *
 * Usage:
 *   node dev-logs/scripts/append.mjs <public|private> <eventType> <summary> [--payload <json>]
 *
 * Examples:
 *   node dev-logs/scripts/append.mjs public SESSION_NOTE "v1.1.0 release on GitHub"
 *   node dev-logs/scripts/append.mjs private SESSION_NOTE "pre-split decisions" \
 *       --payload '{"topic":"license","decision":"Apache-2.0"}'
 *
 * Event types come from AUDIT_EVENT_TYPES in src/constants.js:
 *   SESSION_OPEN, SESSION_CLOSE, SESSION_NOTE, RECONSTRUCTED_EVENT, INCIDENT_REPORT,
 *   KEY_ROTATION, EXTERNAL_REFERENCE
 *
 * @module dev-logs/scripts/append
 */

import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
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
const SESSION_BY_LOG = {
  public: 'aip-protocol-timeline',
  private: 'aip-development-private',
};
const SESSIONS_DIR_BY_LOG = {
  public: PUBLIC_SESSIONS,
  private: PRIVATE_SESSIONS,
};

function parseArgs(argv) {
  const args = { log: null, eventType: null, summary: null, payload: null, taskId: null };
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--payload' || a === '-p') {
      args.payload = JSON.parse(argv[++i]);
    } else if (a === '--task' || a === '-t') {
      args.taskId = argv[++i];
    } else if (!args.log) {
      args.log = a;
    } else if (!args.eventType) {
      args.eventType = a;
    } else if (!args.summary) {
      args.summary = a;
    } else {
      // append to summary
      args.summary += ' ' + a;
    }
  }
  return args;
}

function loadKeys() {
  if (!existsSync(PRIVATE_PATH) || !existsSync(PUBLIC_PATH)) {
    console.error('[append] Missing keys. Run init-keys.mjs first.');
    process.exit(1);
  }
  return {
    priv: JSON.parse(readFileSync(PRIVATE_PATH, 'utf8')),
    pub: JSON.parse(readFileSync(PUBLIC_PATH, 'utf8')),
  };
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
  if (!args.log || !args.eventType || !args.summary) {
    console.error('Usage: node dev-logs/scripts/append.mjs <public|private> <eventType> <summary> [--payload <json>] [--task <taskId>]');
    process.exit(1);
  }
  if (!SESSION_BY_LOG[args.log]) {
    console.error(`[append] Unknown log: ${args.log} (expected 'public' or 'private')`);
    process.exit(1);
  }

  // Validate event type against the registry if present
  const knownTypes = Object.values(AUDIT_EVENT_TYPES || {});
  if (knownTypes.length && !knownTypes.includes(args.eventType)) {
    console.warn(`[append] Warning: eventType "${args.eventType}" is not in AUDIT_EVENT_TYPES. Continuing anyway.`);
  }

  const { priv, pub } = loadKeys();
  installDIDProvider({ priv, pub });

  const sessionId = SESSION_BY_LOG[args.log];
  const sessionsDir = SESSIONS_DIR_BY_LOG[args.log];
  if (!existsSync(sessionsDir)) {
    mkdirSync(sessionsDir, { recursive: true });
  }
  const sessionFile = resolve(sessionsDir, `${sessionId}.jsonl`);

  process.env.AIP_AUDIT_LOG_PATH = sessionFile;

  const entry = writeAuditEntry({
    sessionId,
    eventType: args.eventType,
    actorAgentType: AGENT_TYPE,
    summary: args.summary,
    taskId: args.taskId,
    payload: args.payload || {},
  });

  console.log(`[append] Wrote to ${args.log} log: ${sessionFile}`);
  console.log(`[append]   entryId:   ${entry.entryId}`);
  console.log(`[append]   entryHash: ${entry.entryHash}`);
  console.log(`[append]   eventType: ${entry.eventType}`);
  console.log(`[append]   summary:   ${entry.summary}`);
}

main().catch((err) => {
  console.error('[append] Error:', err);
  process.exit(1);
});
