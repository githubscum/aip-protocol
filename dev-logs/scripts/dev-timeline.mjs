#!/usr/bin/env node
/**
 * @file dev-timeline.mjs
 * @description One-shot scaffold for the human-reconstructed development
 * timeline. Reads the public timeline stubs (a curated list of major
 * events) and writes signed audit entries to the dev logs.
 *
 * Usage:
 *   node dev-logs/scripts/dev-timeline.mjs
 *
 * The "events" array below is the author's curated reconstruction.
 * Edit it freely. Re-running the script appends NEW entries (it does
 * not overwrite). Each event is written to BOTH the private log (with
 * the full payload, marked reconstructed) and (selectively) to the
 * public log via the reissue pattern (or directly, if the event is
 * PUBLIC-classified and contains no host-project references).
 *
 * This script is the place to maintain the curated reconstruction.
 * The author edits the events array, runs the script, and the chains
 * pick up the new entries.
 *
 * @module dev-logs/scripts/dev-timeline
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
const PUBLIC_SESSION_FILE = resolve(PUBLIC_SESSIONS, `${PUBLIC_SESSION}.jsonl`);
const PRIVATE_SESSION_FILE = resolve(PRIVATE_SESSIONS, `${PRIVATE_SESSION}.jsonl`);

// ============================================================================
// CURATED RECONSTRUCTION
// ============================================================================
//
// Edit this list freely. Each entry becomes one audit entry in the
// private log, and (if disclosureClass is 'PUBLIC' or 'SELECTIVE') a
// corresponding public entry.
//
// The author should review each entry for:
//   1. PSP / host-project references in summary or payload
//      (move them to private-only fields if so)
//   2. Specific named contributors
//   3. Commercial relationships
//   4. File paths or code identifiers from the host project
//
// All entries are marked `reconstructed: true` in the payload. The
// `eventDate` field is the date of the underlying event, NOT the
// date of reconstruction. The chain's `issuedAt` is the actual
// signing time.
//
// Convention:
//   - 'PUBLIC'   → summary is suitable for the public log
//   - 'SELECTIVE' → payload has a mix; reissue with --keep
//   - 'PRIVATE'  → never appears in the public log
//
// PUBLIC-LOG ARTIFACT POLICY
// --------------------------
// The public log is allowed to reference only the following docs:
//   - docs/AIP-whitepaper.md
//   - docs/AIP-whitepaper-concise.md
//   - docs/AIP-whitepaper-concise.pdf
// Every other doc (README, CHANGELOG, KNOWN-LIMITS, AIP-LAUNCH, etc.)
// must NOT appear as a `payload.artifact.ref` in a public entry.
// Move such events to PRIVATE, or reword the artifact to point to a
// whitepaper/concise entry instead.
//
// ============================================================================

const PUBLIC_ALLOWED_ARTIFACT_REFS = [
  'docs/AIP-whitepaper.md',
  'docs/AIP-whitepaper-concise.md',
  'docs/AIP-whitepaper-concise.pdf',
];

const events = [
  // ─── Pre-split (private only) ───────────────────────────────────────
  {
    eventDate: '2024-Q3',
    eventType: 'RECONSTRUCTED_EVENT',
    summary: 'AIP module initial development',
    disclosureClass: 'PRIVATE',
    payload: {
      reconstructed: true,
      // PRIVATE-classified fields go here
      notes: 'AIP began as a module inside a larger personal-OS project.',
    },
  },
  {
    eventDate: '2024-Q4',
    eventType: 'RECONSTRUCTED_EVENT',
    summary: 'v0.x integration testing',
    disclosureClass: 'PRIVATE',
    payload: {
      reconstructed: true,
      notes: 'AIP module was integrated with the host runtime over several iterations.',
    },
  },

  // ─── Standalone extraction (selective) ──────────────────────────────
  {
    eventDate: '2025-Q4',
    eventType: 'RECONSTRUCTED_EVENT',
    summary: 'AIP spec draft, port to a standalone repo',
    disclosureClass: 'PRIVATE',
    payload: {
      reconstructed: true,
      topic: 'spec',
      artifact: { kind: 'repo', ref: 'github.com/githubscum/aip-protocol', earliestCommit: '2025-10' },
      notes: 'First standalone commit of the AIP protocol repo.',
    },
  },
  {
    eventDate: '2026-Q1',
    eventType: 'RECONSTRUCTED_EVENT',
    summary: 'AIP whitepaper drafted',
    disclosureClass: 'PUBLIC',
    payload: {
      reconstructed: true,
      topic: 'whitepaper',
      artifact: { kind: 'doc', ref: 'docs/AIP-whitepaper.md', earliestCommit: '2026-02' },
      wordCount: 14400,
    },
  },
  {
    eventDate: '2026-Q2',
    eventType: 'RECONSTRUCTED_EVENT',
    summary: 'Concise whitepaper drafted (arXiv-submission length)',
    disclosureClass: 'PUBLIC',
    payload: {
      reconstructed: true,
      topic: 'whitepaper',
      artifact: { kind: 'doc', ref: 'docs/AIP-whitepaper-concise.md', earliestCommit: '2026-05' },
      wordCount: 4800,
    },
  },
  {
    eventDate: '2026-06',
    eventType: 'RECONSTRUCTED_EVENT',
    summary: 'Concise whitepaper exported to PDF for arXiv upload',
    disclosureClass: 'PUBLIC',
    payload: {
      reconstructed: true,
      topic: 'whitepaper',
      artifact: { kind: 'doc', ref: 'docs/AIP-whitepaper-concise.pdf' },
      format: 'pdf',
      sizeKb: 720,
    },
  },
  {
    eventDate: '2026-04-15',
    eventType: 'RECONSTRUCTED_EVENT',
    summary: 'v0.x reference implementation',
    disclosureClass: 'PRIVATE',
    payload: {
      reconstructed: true,
      topic: 'implementation',
      artifact: { kind: 'repo', ref: 'github.com/githubscum/aip-protocol', refTag: 'v0.9.0' },
      testCount: 19,
    },
  },

  // ─── v1.0.x (private) ──────────────────────────────────────────────
  {
    eventDate: '2026-06-30',
    eventType: 'RECONSTRUCTED_EVENT',
    summary: 'AIP v1.0.1 released',
    disclosureClass: 'PRIVATE',
    payload: {
      reconstructed: true,
      topic: 'release',
      artifact: { kind: 'tag', ref: 'github.com/githubscum/aip-protocol', refTag: 'v1.0.1' },
      testCount: 22,
      license: 'AGPL-3.0-or-later',
    },
  },

  // ─── v1.1.0 (private — license change, launch doc, and CHANGELOG are not in the public allowlist) ──
  {
    eventDate: '2026-07-04',
    eventType: 'RECONSTRUCTED_EVENT',
    summary: 'v1.1.0 day-0 cleanup (real aip-attest-v1 circuit, error code fix)',
    disclosureClass: 'PRIVATE',
    payload: {
      reconstructed: true,
      topic: 'cleanup',
      artifact: { kind: 'commit', ref: 'github.com/githubscum/aip-protocol', refSha: 'see CHANGELOG.md' },
      details: [
        'Bundled aip-attest-v1 circuit is now a real Poseidon-Merkle-in-circuit, not the circom_runtime placeholder.',
        'AIP_ERR_051 ENVELOPE_VERSION_NOT_SUPPORTED and AIP_ERR_052 ENVELOPE_FRESHNESS_VIOLATION allocated.',
        'Legacy AIP_ERR_020 and AIP_ERR_013 retain their original semantics.',
      ],
    },
  },
  {
    eventDate: '2026-07-05',
    eventType: 'RECONSTRUCTED_EVENT',
    summary: 'License change to Apache 2.0 (was AGPL-3.0-or-later)',
    disclosureClass: 'PRIVATE',
    payload: {
      reconstructed: true,
      topic: 'license',
      artifact: { kind: 'commit', ref: 'github.com/githubscum/aip-protocol', refPath: 'LICENSE' },
      from: 'AGPL-3.0-or-later',
      to: 'Apache-2.0',
      rationale: 'Maximum adoption, explicit patent grant.',
    },
  },
  {
    eventDate: '2026-07-08',
    eventType: 'RECONSTRUCTED_EVENT',
    summary: 'AIP v1.1.0 public launch',
    disclosureClass: 'PUBLIC',
    payload: {
      reconstructed: true,
      topic: 'launch',
      artifact: {
        kind: 'doc',
        ref: 'docs/AIP-whitepaper-concise.md',
      },
      documents: [
        'docs/AIP-whitepaper.md',
        'docs/AIP-whitepaper-concise.md',
        'docs/AIP-whitepaper-concise.pdf',
      ],
      testCount: 24,
    },
  },

  // ─── v1.1.0 follow-up (private — references AIP-LAUNCH.md and ikeanalytics-com) ──
  {
    eventDate: '2026-07-08',
    eventType: 'SESSION_NOTE',
    summary: 'AIP-LAUNCH.md cleaned up; v1.2 roadmap added',
    disclosureClass: 'PRIVATE',
    payload: {
      topic: 'docs',
      artifact: { kind: 'edit', ref: 'docs/AIP-LAUNCH.md' },
      details: 'Crossed off done items, surfaced day-0 cleanup + license change as shipped.',
    },
  },
  {
    eventDate: '2026-07-08',
    eventType: 'SESSION_NOTE',
    summary: 'ikeanalytics-com README aligned to Apache-2.0 for AIP',
    disclosureClass: 'PRIVATE',
    payload: {
      topic: 'docs',
      artifact: { kind: 'edit', ref: 'ikeanalytics-com/README.md' },
      details: 'Updated license story: AIP = Apache-2.0, ike OS = AGPL-3.0-or-later.',
    },
  },
  {
    eventDate: '2026-07-08',
    eventType: 'SESSION_NOTE',
    summary: 'dev-logs/ scaffold created (dual log, selective disclosure)',
    disclosureClass: 'PRIVATE',
    payload: {
      topic: 'scaffold',
      artifact: { kind: 'dir', ref: 'dev-logs/' },
      details: 'Public + private audit logs, same key, reissue.mjs for projection.',
    },
  },
  {
    eventDate: '2026-07-08',
    eventType: 'EXTERNAL_REFERENCE',
    summary: 'OpenTimestamps anchor planned for v1.1.0 artifacts',
    disclosureClass: 'PRIVATE',
    payload: {
      topic: 'priority-proof',
      artifact: { kind: 'plan', ref: 'dev-logs/OPS.md' },
      details: 'Anchor AIP-whitepaper-concise.pdf, aip-protocol-v1.1.0 tarball, and the public log to OTS for Bitcoin-anchored timestamps.',
    },
  },
];

// ============================================================================
// END CURATED RECONSTRUCTION
// ============================================================================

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

function writeEntry({ logName, sessionId, sessionFile, event }) {
  process.env.AIP_AUDIT_LOG_PATH = sessionFile;
  const payload = {
    ...event.payload,
    eventDate: event.eventDate,
    disclosureClass: event.disclosureClass,
  };
  if (event.disclosureClass === 'PRIVATE' || event.disclosureClass === 'SELECTIVE') {
    // Tag clearly so reissue.mjs knows the source classification
    payload.disclosureClass = event.disclosureClass;
  }
  return writeAuditEntry({
    sessionId,
    eventType: event.eventType,
    actorAgentType: AGENT_TYPE,
    summary: event.summary,
    payload,
  });
}

function projectForPublic(event) {
  if (event.disclosureClass === 'PRIVATE') return null;
  // Hard guard: if a public entry's artifact.ref is not in the
  // PUBLIC_ALLOWED_ARTIFACT_REFS allowlist, refuse to project.
  // This enforces the public-log artifact policy at scaffold time.
  const ref = event.payload?.artifact?.ref;
  if (ref && !PUBLIC_ALLOWED_ARTIFACT_REFS.includes(ref)) {
    console.warn(`[dev-timeline] WARN: refusing to project event with non-public artifact ref: ${ref}`);
    console.warn(`[dev-timeline]   (event: ${event.summary})`);
    return null;
  }
  if (event.disclosureClass === 'PUBLIC') {
    return {
      eventType: event.eventType,
      summary: event.summary,
      payload: {
        ...event.payload,
        eventDate: event.eventDate,
        disclosureClass: event.disclosureClass,
      },
    };
  }
  // SELECTIVE: same as public minus any field starting with "private"
  const projected = {
    eventType: event.eventType,
    summary: event.summary,
    payload: {
      eventDate: event.eventDate,
      disclosureClass: event.disclosureClass,
    },
  };
  for (const [k, v] of Object.entries(event.payload || {})) {
    if (!k.toLowerCase().includes('private') && !k.toLowerCase().includes('host') && !k.toLowerCase().includes('commercial')) {
      projected.payload[k] = v;
    }
  }
  return projected;
}

async function main() {
  if (!existsSync(PRIVATE_PATH) || !existsSync(PUBLIC_PATH)) {
    console.error('[dev-timeline] Missing keys. Run init-keys.mjs first.');
    process.exit(1);
  }
  const priv = JSON.parse(readFileSync(PRIVATE_PATH, 'utf8'));
  const pub = JSON.parse(readFileSync(PUBLIC_PATH, 'utf8'));
  installDIDProvider({ priv, pub });

  console.log(`[dev-timeline] Writing ${events.length} events...`);

  let publicCount = 0;
  let privateCount = 0;

  for (const event of events) {
    // Private entry (always)
    const privateEntry = writeEntry({
      logName: 'private',
      sessionId: PRIVATE_SESSION,
      sessionFile: PRIVATE_SESSION_FILE,
      event,
    });
    privateCount++;
    console.log(`  [private] ${event.eventDate} — ${event.summary.slice(0, 60)} (${privateEntry.entryId})`);

    // Public projection (if applicable)
    const projected = projectForPublic(event);
    if (projected) {
      const publicEntry = writeEntry({
        logName: 'public',
        sessionId: PUBLIC_SESSION,
        sessionFile: PUBLIC_SESSION_FILE,
        event: {
          ...projected,
          payload: {
            ...projected.payload,
            reissuedFrom: {
              privateSession: PRIVATE_SESSION,
              privateEntryId: privateEntry.entryId,
              privateEntryHash: privateEntry.entryHash,
              privateIssuedAt: privateEntry.issuedAt,
            },
          },
        },
      });
      publicCount++;
      console.log(`  [public]  ${event.eventDate} — ${event.summary.slice(0, 60)} (${publicEntry.entryId})`);
    }
  }

  console.log('');
  console.log(`[dev-timeline] Wrote ${privateCount} private entries and ${publicCount} public entries.`);
  console.log('[dev-timeline] Run verify.mjs to confirm chain integrity.');
}

main().catch((err) => {
  console.error('[dev-timeline] Error:', err);
  process.exit(1);
});
