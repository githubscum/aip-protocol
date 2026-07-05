// SPDX-License-Identifier: Apache-2.0

/**
 * @file manifest.js
 * @description Manifest schema, sign, verify for the shopping-list bot.
 *
 * The manifest is a JSON object that declares the bot's capabilities
 * (skills). It is signed by the bot's long-lived Ed25519 key. The
 * signature is part of the manifest, not a sidecar, so the manifest
 * is self-contained: anyone with the manifest and the bot's public
 * key can verify it.
 *
 * In the example the manifest is loaded from manifest.example.json
 * at boot. The signing step uses the AIP module's sign/verify so the
 * public key is consistent with the bot's AgentDID document.
 */

import { createHash } from 'crypto';
import { canonicalize } from '../../../../src/canonicalJson.js';
import { getDIDProvider } from '../../../../src/didProvider.js';

const ACTOR = 'EXECUTOR';

/**
 * @param {object} manifest  parsed manifest.example.json
 * @returns {{manifest: object, signature: string, did: string}}
 */
export function signManifest(manifest) {
  const provider = getDIDProvider();
  const record = provider.getDID(ACTOR);
  const canonical = canonicalize(manifest);
  const signature = provider.sign(ACTOR, canonical);
  return { manifest, signature, did: record.did };
}

/**
 * @param {{manifest: object, signature: string, did: string}} signed
 * @returns {boolean}
 */
export function verifyManifest(signed) {
  const provider = getDIDProvider();
  const canonical = canonicalize(signed.manifest);
  return provider.verify(ACTOR, signed.signature, canonical);
}

/**
 * SHA-256 of the canonical manifest (used as a content-addressed
 * identifier in audit entries).
 */
export function manifestHash(manifest) {
  return createHash('sha256').update(canonicalize(manifest)).digest('hex');
}

export default { signManifest, verifyManifest, manifestHash };
