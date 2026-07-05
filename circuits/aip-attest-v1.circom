// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 AIP Protocol contributors

/*
 * aip-attest-v1 — AIP §5.3 use-once principal attestation circuit
 *
 * Public inputs (nPublic = 3):
 *   commitmentRoot  Poseidon(principalId, nonce, epoch)  — public
 *   nullifier       Poseidon(principalId, epoch)        — public
 *   epoch           public epoch (mirrors the private epoch)
 *
 * Private inputs:
 *   principalId  the human/agent identifier, field element
 *   nonce        256-bit CSPRNG output, field element
 *   epoch        (private) the epoch — bound to the public epoch
 *                via equality so the witness and the public input
 *                can never diverge.
 *
 * The circuit constrains both Poseidon preimages in-circuit. The
 * verifier therefore only needs the Groth16 proof check; it does
 * NOT need to recompute Poseidon externally and cross-check the
 * public inputs (which was the v1.1.0 placeholder behavior).
 *
 * v1.1.0 cleanup: this replaces the circom_runtime polynomial-
 * iteration test circuit that was previously bundled under this
 * filename. The circuit family is registered as
 * `aip-attest-v1` per spec §5.3.2.
 *
 * Build:
 *   circom aip-attest-v1.circom --r1cs --wasm --sym -o build/
 *   snarkjs groth16 setup build/aip-attest-v1.r1cs pot15_final.ptau build/aip-attest-v1.zkey
 *   snarkjs zkey contribute ... <entropy>
 *   snarkjs zkey export verificationkey build/aip-attest-v1.zkey build/aip-attest-v1.verification_key.json
 *
 * See circuits/aip-attest-v1.pots-transcript.txt for the single-
 * party trusted-setup transcript (aip-pots-v1).
 */

pragma circom 2.0.0;

include "circomlib/circuits/poseidon.circom";

// Number of public outputs. The snarkjs witness generator writes
// the public inputs first, in declaration order: [commitmentRoot,
// nullifier, epoch]. The order MUST match the verifier in
// src/attestation.js (publicSignals[0..2]).
template AipAttestV1() {
    // ── Private inputs ──
    signal input principalId;
    signal input nonce;

    // ── Public inputs ──
    signal input commitmentRoot;
    signal input nullifier;
    signal input epoch;

    // commitmentRoot' = Poseidon(principalId, nonce, epoch)
    component h1 = Poseidon(3);
    h1.inputs[0] <== principalId;
    h1.inputs[1] <== nonce;
    h1.inputs[2] <== epoch;
    commitmentRoot === h1.out;

    // nullifier' = Poseidon(principalId, epoch)
    component h2 = Poseidon(2);
    h2.inputs[0] <== principalId;
    h2.inputs[1] <== epoch;
    nullifier === h2.out;
}

// Single instantiation, matching the public witness shape expected
// by src/attestation.js (nPublic=3, order: commitmentRoot, nullifier, epoch).
component main {public [commitmentRoot, nullifier, epoch]} = AipAttestV1();
