# OpenTimestamps anchors

This directory holds `.ots` proof files for the AIP v1.1.0 release
artifacts. Each file is a small Bitcoin-block-attested timestamp proof.

## Bitcoin block attestations (as of 2026-07-08)

All 8 OTS proofs have been upgraded past calendar attestation and
are now anchored to Bitcoin block headers. Anyone can verify
independently with `ots verify`.

| OTS file | Anchored file | Bitcoin block(s) |
|---|---|---|
| `AIP-whitepaper.md.ots` | `docs/AIP-whitepaper.md` | 957210, 957211, 957212 (3 confs) |
| `aip-v1.0-spec.md.ots` | `docs/aip-v1.0-spec.md` | 957210, 957211, 957212 (3 confs) |
| `AIP-whitepaper-concise.pdf.ots` | `docs/AIP-whitepaper-concise.pdf` | 957210, 957211, 957212 (3 confs) |
| `public-log.ots` | `dev-logs/public/sessions/aip-protocol-timeline.jsonl` | 957210, 957211, 957212 (3 confs) |
| `AIP-LAUNCH.md.ots` | `docs/AIP-LAUNCH.md` (pre-DOI version, 12:19 ET) | 957210, 957211, 957212 (3 confs). **Stamped before the Zenodo DOI line was added; the file content has since changed, so this OTS proves the launch-time version, not the current file.** |
| `AIP-LAUNCH.md.post-doi.ots` | `docs/AIP-LAUNCH.md` (post-DOI version, 13:58 ET) | 957217. **Stamped after the DOI line was added; verifies against the current file.** |
| `aip-protocol-v1.1.0.tar.gz.ots` | `aip-protocol-v1.1.0.tar.gz` (1.6 MB) | 957217. The release tarball. SHA-256: `63d0fcb04d4409b69559ec974f865c4bff7fd1434dc8969df31e8977d3c3fcbf`. |
| `v1.1.0-commit.sha256.ots` | `v1.1.0-commit.sha256` (the SHA-256 of the v1.1.0 commit, `a11ab1faadb0ab860441e3f9370737a99bd8beaf42ad141c64f1ca8926612644`) | 957217. The OTS file's hash is `3c479aab44514b48cc5f31265155e9ad97ffe75b983f3074757c9b131208c0ba`; verify against the *file*, not its contents. |

Block 957217 was mined at **2026-07-08 14:16:32 UTC** (block hash
`00000000000000000001b24368d7fee9cbb2f5790ddf03c86420ba1a6bae6eb1`,
merkle root `16229946d5ec601686bd0713961c846353fdc5df3716e55bbf053bce9a65695a`).
Block 957210 was mined earlier in the launch prep window.

## Verifying

```bash
# File-based
ots verify -f docs/AIP-whitepaper.md dev-logs/ots/AIP-whitepaper.md.ots

# Digest-based (for the commit SHA — verify the *file's* hash, not its content)
sha256sum dev-logs/ots/v1.1.0-commit.sha256
ots verify -d <file-hash-from-above> dev-logs/ots/v1.1.0-commit.sha256.ots
```

## Generating

See `dev-logs/OPS.md` §"OpenTimestamps" for the procedure. To upgrade a
calendar-attested proof to a Bitcoin-block attestation:

```bash
ots upgrade dev-logs/ots/AIP-whitepaper.md.ots
```
