# OpenTimestamps anchors

This directory holds `.ots` proof files for the AIP v1.1.0 release
artifacts. Each file is a small (~600 byte) Bitcoin-anchored
timestamp proof.

## Files

- `aip-whitepaper.pdf.ots`  -  `docs/AIP-whitepaper.pdf`
- `aip-v1.0-spec.md.ots`  -  `docs/aip-v1.0-spec.md`
- `aip-launch.md.ots`  -  `docs/AIP-LAUNCH.md`
- `aip-protocol-v1.1.0.tar.gz.ots`  -  the release tarball
- `commit-sha.sha256.ots`  -  the SHA-256 of the v1.1.0 commit

## Verifying

```bash
ots verify docs/AIP-whitepaper.pdf
# requires the .ots file in the same directory
```

## Generating

See `dev-logs/OPS.md` §"OpenTimestamps" for the procedure.
