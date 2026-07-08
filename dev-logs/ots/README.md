# OpenTimestamps anchors

This directory holds `.ots` proof files for the AIP v1.1.0 release
artifacts. Each file is a small Bitcoin-anchored timestamp proof.

## Files

| OTS file | Anchored file | Status |
|---|---|---|
| `AIP-whitepaper.md.ots` | `docs/AIP-whitepaper.md` | pending Bitcoin confirmation |
| `aip-v1.0-spec.md.ots` | `docs/aip-v1.0-spec.md` | pending Bitcoin confirmation |
| `AIP-whitepaper-concise.pdf.ots` | `docs/AIP-whitepaper-concise.pdf` | pending Bitcoin confirmation |
| `public-log.ots` | `dev-logs/public/sessions/aip-protocol-timeline.jsonl` | pending Bitcoin confirmation |
| `AIP-LAUNCH.md.ots` | `docs/AIP-LAUNCH.md` (pre-DOI version, 12:19 ET) | pending Bitcoin confirmation. **Stamped before the Zenodo DOI line was added; the file content has since changed, so this OTS proves the launch-time version, not the current file.** |
| `AIP-LAUNCH.md.post-doi.ots` | `docs/AIP-LAUNCH.md` (post-DOI version, 13:58 ET) | pending Bitcoin confirmation. **Stamped after the DOI line was added; verifies against the current file.** |
| `aip-protocol-v1.1.0.tar.gz.ots` | `aip-protocol-v1.1.0.tar.gz` (1.6 MB) | pending Bitcoin confirmation. The release tarball. SHA-256: `63d0fcb04d4409b69559ec974f865c4bff7fd1434dc8969df31e8977d3c3fcbf`. |
| `v1.1.0-commit.sha256.ots` | `v1.1.0-commit.sha256` (the SHA-256 of the v1.1.0 commit, `a11ab1faadb0ab860441e3f9370737a99bd8beaf42ad141c64f1ca8926612644`) | pending Bitcoin confirmation. The OTS file's hash is `3c479aab44514b48cc5f31265155e9ad97ffe75b983f3074757c9b131208c0ba`; verify against the *file*, not its contents. |

All proofs are pending Bitcoin confirmations (5-6 confirmations needed,
~1 hour per confirmation). After ~6 hours, run `ots verify` on each to
upgrade the proofs to fully-on-chain attestations.

## Verifying

```bash
# File-based
ots verify -f docs/AIP-whitepaper.md dev-logs/ots/AIP-whitepaper.md.ots

# Digest-based (for the commit SHA — verify the *file's* hash, not its content)
sha256sum dev-logs/ots/v1.1.0-commit.sha256
ots verify -d <file-hash-from-above> dev-logs/ots/v1.1.0-commit.sha256.ots
```

## Generating

See `dev-logs/OPS.md` §"OpenTimestamps" for the procedure.
