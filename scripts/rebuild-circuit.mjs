#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 AIP Protocol contributors

/**
 * @file rebuild-circuit.mjs
 * @description Rebuilds the `aip-attest-v1` Groth16/BN254 circuit
 * artifacts from `circuits/aip-attest-v1.circom`. Run from the
 * package root with `npm run rebuild-circuit`.
 *
 * This script is for hosts that want to verify the trusted setup
 * (e.g. a v1.2 community ceremony) or rebuild the artifacts
 * after a circuit change. The output is written to
 * `circuits/build/` and the production artifacts in `circuits/`
 * are NOT overwritten unless the `--promote` flag is passed.
 *
 * Steps (per `circuits/aip-attest-v1.pots-transcript.txt`):
 *   1. circom → R1CS, WASM, sym
 *   2. snarkjs powersoftau new (BN128, 2^15)
 *   3. snarkjs powersoftau contribute
 *   4. snarkjs powersoftau prepare phase2
 *   5. snarkjs groth16 setup
 *   6. snarkjs zkey contribute
 *   7. snarkjs zkey export verificationkey
 *
 * After a successful run, the script prints the new vkey SHA-256.
 * If you promote, you MUST update `EXPECTED_VKEY_SHA256` in
 * `src/attestation.js` to the printed value, otherwise the
 * fingerprint check will fail on the first attestation.
 *
 * Requirements: `circom` 2.x on PATH, `npx snarkjs` (snarkjs is
 * a project dep so this just works), `circomlib` (devDependency).
 */

import { execSync } from 'child_process';
import { createHash } from 'crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync } from 'fs';
import { createRequire } from 'module';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const circuitsDir = path.resolve(__dirname, '..', 'circuits');
const buildDir = path.join(circuitsDir, 'build');
const circomSource = path.join(circuitsDir, 'aip-attest-v1.circom');
const promote = process.argv.includes('--promote');

function sh(cmd, opts = {}) {
  console.log(`  $ ${cmd}`);
  execSync(cmd, { stdio: 'inherit', ...opts });
}

function requireTool(name) {
  try {
    execSync(`${name} --version`, { stdio: 'pipe' });
  } catch {
    console.error(`Missing tool: ${name}. Install circom 2.x and ensure it's on PATH.`);
    process.exit(1);
  }
}

function vkeySha256(vkeyPath) {
  const raw = readFileSync(vkeyPath, 'utf8');
  return createHash('sha256').update(raw).digest('hex');
}

console.log('aip-attest-v1 rebuild script');
console.log('============================\n');

requireTool('circom');
if (!existsSync(circomSource)) {
  console.error(`Missing source: ${circomSource}`);
  process.exit(1);
}

if (existsSync(buildDir)) {
  rmSync(buildDir, { recursive: true, force: true });
}
mkdirSync(buildDir, { recursive: true });

console.log('\n[1/7] Compile circom → R1CS, WASM, sym');
sh(
  `circom ${JSON.stringify(circomSource)} --r1cs --wasm --sym -o ${JSON.stringify(buildDir)} ` +
  `-l ${JSON.stringify(path.resolve(__dirname, '..', 'node_modules'))}`,
);

console.log('\n[2/7] Phase 1: new powersoftau (BN128, 2^15)');
sh(`npx snarkjs powersoftau new bn128 15 ${JSON.stringify(path.join(buildDir, 'pot15_0000.ptau'))}`);

console.log('\n[3/7] Phase 1: single-party contribution');
const entropy = `${Date.now()}-${process.pid}-${Math.random()}`;
sh(
  `npx snarkjs powersoftau contribute ${JSON.stringify(path.join(buildDir, 'pot15_0000.ptau'))} ` +
  `${JSON.stringify(path.join(buildDir, 'pot15_0001.ptau'))} ` +
  `--name="aip-pots-v1 phase 1 contribution" -e=${JSON.stringify(entropy)}`,
);

console.log('\n[4/7] Phase 1: prepare phase2');
sh(
  `npx snarkjs powersoftau prepare phase2 ${JSON.stringify(path.join(buildDir, 'pot15_0001.ptau'))} ` +
  `${JSON.stringify(path.join(buildDir, 'pot15_final.ptau'))}`,
);

console.log('\n[5/7] Phase 2: groth16 setup');
sh(
  `npx snarkjs groth16 setup ${JSON.stringify(path.join(buildDir, 'aip-attest-v1.r1cs'))} ` +
  `${JSON.stringify(path.join(buildDir, 'pot15_final.ptau'))} ` +
  `${JSON.stringify(path.join(buildDir, 'aip-attest-v1_0000.zkey'))}`,
);

console.log('\n[6/7] Phase 2: per-circuit contribution');
const entropy2 = `${Date.now()}-${process.pid}-${Math.random()}`;
sh(
  `npx snarkjs zkey contribute ${JSON.stringify(path.join(buildDir, 'aip-attest-v1_0000.zkey'))} ` +
  `${JSON.stringify(path.join(buildDir, 'aip-attest-v1_final.zkey'))} ` +
  `--name="aip-pots-v1 circuit contribution" -e=${JSON.stringify(entropy2)}`,
);

console.log('\n[7/7] Export verification key');
sh(
  `npx snarkjs zkey export verificationkey ${JSON.stringify(path.join(buildDir, 'aip-attest-v1_final.zkey'))} ` +
  `${JSON.stringify(path.join(buildDir, 'aip-attest-v1.verification_key.json'))}`,
);

const vkeyPath = path.join(buildDir, 'aip-attest-v1.verification_key.json');
const sha = vkeySha256(vkeyPath);
console.log(`\nvkey SHA-256: ${sha}`);

if (promote) {
  console.log('\nPromoting build artifacts to circuits/...');
  renameSync(path.join(buildDir, 'aip-attest-v1_js', 'aip-attest-v1.wasm'),
             path.join(circuitsDir, 'aip-attest-v1.wasm'));
  renameSync(path.join(buildDir, 'aip-attest-v1_final.zkey'),
             path.join(circuitsDir, 'aip-attest-v1.zkey'));
  renameSync(vkeyPath, path.join(circuitsDir, 'aip-attest-v1.verification_key.json'));
  console.log('Promoted. You MUST now:');
  console.log(`  1. Update EXPECTED_VKEY_SHA256 in src/attestation.js to: ${sha}`);
  console.log('  2. Update circuits/aip-attest-v1.pots-transcript.txt with the new hashes');
  console.log('  3. Run npm test and npm run smoke to confirm');
} else {
  console.log('\nBuild artifacts in circuits/build/. Re-run with --promote to copy them to circuits/.');
  console.log('After promoting, update EXPECTED_VKEY_SHA256 in src/attestation.js to:');
  console.log(`  ${sha}`);
}
