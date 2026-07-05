# Contributing to @aip-protocol/aip

Thanks for your interest in AIP. This is the standalone, open-source
implementation of the Agent Interoperability Protocol. The package is
host-agnostic: ike OS, PSP, and any future consumer all use the same
primitives. The "brand-neutrality" of the implementation is a
contract (enforced by CI) that protects the open-source nature of
the protocol: nothing in `src/` references any specific host,
founder, or deployment.

## Code of conduct

Be respectful. Be technical. Disagree on substance, agree on civility.

## License

By contributing, you agree that your contributions will be licensed
under the project's **Apache License 2.0** license.

## Brand-neutrality

This package is **deliberately brand-neutral**. The brand-neutrality CI
in `scripts/smoke.mjs` blocks merges that introduce any of:

- The strings `ike`, `isaac`, `ikeos`, `Ike` (case-insensitive, as
  whole words), in any file under `src/`.
- References to the host application (`aipBindings`, `process.env.PSP_`,
  etc.) in any file under `src/`.
- Brand references in `README.md`, `LICENSE`, and `docs/`.

If your change is for a host-application-specific reason, it does not
belong in this package — it belongs in the host.

## Spec is normative

Anything tagged `[NORMATIVE]` in
[`docs/aip-v1.0-spec.md`](docs/aip-v1.0-spec.md) is locked. Changes to
normative behavior require a spec change first. Spec changes go in the
same repo under `docs/` with a note in §17 (Change log).

## Tests

```bash
npm test    # node:test — 10 cases (6 attestation + 4 handshake)
npm run smoke
```

The smoke test runs:
1. Brand-neutrality scan
2. The unit-test suite
3. Public-API surface check (re-exports from `src/index.js`)
4. Circuit-artifact presence check

All four must pass before a merge.

## Pull-request process

1. Fork, branch, change.
2. Run `npm test` and `npm run smoke` locally.
3. If you changed a public API, update the JSDoc on `src/index.js` and
   add a `CHANGELOG.md` entry under "Unreleased."
4. Open a PR with:
   - What changed and why
   - Any spec sections affected (e.g. "Implements §5.3.4 condition 2")
   - Test output
5. A maintainer will review. Expect questions on conformance and
   interop.

## Commit messages

- Imperative mood ("Add §5.3.4 verifier test", not "Added").
- Reference spec sections when relevant.
- Keep the subject line ≤ 72 chars.

## What NOT to put in this package

- Host-specific glue (key directories, audit endpoints, port numbers).
  Hosts wire those via `setDIDProvider({...})` and `setDataStore({...})`.
- Environment-variable defaults prefixed with a host name. The only
  accepted env vars are `AIP_*` (e.g. `AIP_CIRCUITS_DIR`,
  `AIP_NAMESPACE`, `AIP_MAX_DELEGATION_DEPTH`).
- Brand references of any kind.
