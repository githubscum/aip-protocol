<!--
  SPDX-License-Identifier: Apache-2.0
  Copyright (c) 2026 AIP Protocol contributors

  dev-logs/README.md  -  Dual audit-log scaffold for AIP development.

  This directory demonstrates the single most under-documented property
  of the AIP protocol: *selective disclosure over a hash-chained, signed
  audit log*. The protocol is brand-neutral. It is also disclosure-neutral:
  the chain is yours, the disclosure is yours, the math is the witness.
-->

# AIP dev-logs  -  dual audit log for priority proof

**Version 1.1.0 · bootstrapped 2026-07-08**

This directory is the working scaffold for a development audit log of
the AIP protocol itself. It uses AIP's own primitives to:

1. **Establish priority** for the AIP work as of v1.1.0.
2. **Demonstrate selective disclosure**  -  the headline property of the
   protocol  -  by running two logs from the same key, one public, one
   private.
3. **Anchor the development history** to a Bitcoin OpenTimestamps
   proof and a Zenodo DOI (external to this directory; see
   `OPS.md` below).

The two logs are independent chains. There is no cryptographic link
between them by design: that is the privacy boundary. The public log
is a *projection* of the private log, written entry-by-entry at the
author's discretion.

## Layout

```
dev-logs/
├── README.md                  ← this file
├── SELECTIVE-DISCLOSURE.md    ← whitepaper §5.4 companion, the
│                                 design pattern this scaffold
│                                 instantiates
├── OPS.md                     ← OpenTimestamps + Zenodo + arXiv
│                                 outreach procedures
├── keys/
│   ├── README.md              ← how to generate / rotate keys
│   ├── .gitignore             ← private key never committed
│   ├── aip-private-key.json   ← Ed25519 private key (gitignored)
│   └── PUBLIC-AIP-DID.json    ← agent DID + public key (committed)
├── public/
│   ├── README.md              ← what is in the public log
│   ├── .gitignore             ← session log files ignored
│   └── sessions/              ← committed in part (see README)
├── private/
│   ├── README.md              ← private log conventions
│   ├── .gitignore             ← everything in here is ignored
│   └── sessions/              ← never committed
└── scripts/
    ├── init-logs.mjs          ← bootstrap both logs
    ├── append.mjs             ← append a single event
    ├── verify.mjs             ← verifyChain on one or both logs
    ├── reissue.mjs            ← project a private entry to the
    │                            public log with redacted payload
    └── dev-timeline.mjs       ← scaffold the human-reconstruction
                                  entries (one-shot, run once)
```

## The two-log model

| Property        | Public log                | Private log                |
|-----------------|---------------------------|----------------------------|
| Path            | `public/sessions/*.jsonl` | `private/sessions/*.jsonl` |
| Committed?      | yes                       | no                         |
| Audience        | anyone                    | author only                |
| Contains PSP?   | never                     | yes                        |
| Backdated?      | no  -  bootstrap entry is the first live-signed event. Pre-bootstrap events are reconstructed from contemporaneous artifacts (GitHub commits, Zenodo DOIs, OTS anchors) and written as audit entries dated to the underlying artifact, not the reconstruction. | same |
| Key             | `keys/aip-private-key.json` (Ed25519) | same |
| Chain anchor    | independent               | independent                |

## Quick start

```bash
# 1. Generate keys (once, then commit the public, gitignore the private)
node scripts/init-keys.mjs

# 2. Bootstrap both logs with SESSION_OPEN entries
node scripts/init-logs.mjs

# 3. Append events (interactive or scripted)
node scripts/append.mjs public SESSION_NOTE "whitepaper v1.1.0 alignment"
node scripts/append.mjs private SESSION_NOTE "v1.1.0 pre-split decisions"

# 4. Verify chains
node scripts/verify.mjs public
node scripts/verify.mjs private

# 5. Project a private entry to the public log
node scripts/reissue.mjs <privateEntryId>
```

## Why two logs, not one with redactions

A single log with redactions is a *commitment to the redaction*: anyone
holding a redacted log can be told "your log is incomplete" and cannot
prove otherwise. Two independent chains avoid that posture. The public
log stands on its own  -  it is internally consistent, signed, and
verifiable. The private log never leaves the author's machine. The
author is free to share the public log without the reader ever
learning that a private log exists.

If a future reviewer (an arXiv endorser, a journal editor, a regulator)
asks for the full record, the author can choose to share the private
log on a case-by-case basis. Until then, the public log is the
canonical record of AIP's development that the world sees.

## See also

- `SELECTIVE-DISCLOSURE.md`  -  the design pattern, written for the
  whitepaper §5.4
- `OPS.md`  -  operational procedures (OTS, Zenodo, arXiv outreach)
- `../docs/AIP-whitepaper.md`  -  the protocol this scaffold uses
- `../docs/AIP-LAUNCH.md`  -  the public launch document
