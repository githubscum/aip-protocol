# ShoppingListBot × AIP — the everyday receipts example

This is the **everyday** companion to
[`examples/openclaw/`](../). That example demonstrates AIP across
two personal-AI instances on a LAN negotiating capability and
delegating a task. This example demonstrates AIP on the
single-user, single-bot case that most people actually start
with: your OpenClaw watching chat for shopping items, deduping
and categorizing them, and writing them to a list.

## The receipts story

OpenClaw produces output but produces **no action log of its
own.** If it mis-categorized "eggs" as "pantry" instead of
"produce," the user has no way to know what it thought. If the
user wants to share the list with a partner *and show why each
item is on it*, there is no signed record to hand over. If the
user wants to take the bot's history to a different bot, there
is no portable history to take.

AIP fixes this. The fix is small, real, and works with the
existing OpenClaw surface — this example is an **integration
alongside** OpenClaw, not a fork or a patch.

The headline: **receipts, not handshake.** A handshake is what
the bot does at session open. The audit log is what the bot
*leaves behind* — the signed, hash-chained diary of every action
it took. The diary is the product. The handshake is the warm-up.

## What this is and is not

**This is:**

- An integration alongside OpenClaw that adds a signed,
  hash-chained action log to a single bot.
- A runnable demonstration of the receipts property: any third
  party with the log file and the bot's public key can verify
  the chain on their own machine, without trusting the bot.
- The everyday case. The calendar example in
  [`examples/openclaw/`](../) is the multi-instance, formal
  case.

**This is not:**

- A fork, patch, or upstream contribution to OpenClaw.
- A claim that OpenClaw supports portable action logs natively
  (it does not — this example fills that gap externally).
- A production-ready NLP pipeline. The extractor is a 5-line
  regex. The categorizer is a 10-row lookup table. The point is
  the *audit log shape*, not the extraction quality.
- A live multi-bridge collaboration. That's the calendar
  example.
- A real chat integration. The example takes a JSON file of
  synthetic messages as input.

## Run

```bash
cd examples/openclaw/shopping-list
npm install
npm test        # five test suites, all must pass
npm run demo    # produces transcript.txt
```

The demo reads `fixtures/messages.json`, runs each message
through the three-stage pipeline (extract → dedup → categorize),
writes five audit entries per message to the local JSONL log,
and prints a human-readable transcript.

The audit log path is set via the `AIP_AUDIT_LOG_PATH`
environment variable:

```bash
AIP_AUDIT_LOG_PATH=/tmp/shopping.jsonl npm run demo
```

If unset, the demo writes to `./shopping.audit.jsonl` in the
current directory.

## The diary

A short excerpt of the actual audit log, after running the demo
against the fixture. Every entry is signed by the bot's
Ed25519 key and chained to the prior entry by SHA-256 of the
canonical entry body. The full chain verifies in linear time.

```jsonl
{"entryId":"e1","sessionId":"list-001","eventType":"SESSION_OPEN","actorAgentType":"SHOPPING","summary":"list-001 opened","payload":{},"aipVersion":"1.1.0","issuedAt":"2026-07-05T08:50:00Z","previousHash":null,"entryHash":"7a3c...","signature":"..."}
{"entryId":"e2","sessionId":"list-001","eventType":"MESSAGE_OBSERVED","actorAgentType":"SHOPPING","summary":"observed m1 from alice in family-kitchen","payload":{"messageId":"m1","channel":"family-kitchen","sender":"alice","messageHash":"b1f2...","observedAt":"2026-07-05T08:50:00Z"},"previousHash":"7a3c...","entryHash":"9d4e...","signature":"..."}
{"entryId":"e3","sessionId":"list-001","eventType":"KEYWORD_EXTRACTED","actorAgentType":"SHOPPING","summary":"extracted 'milk' from m1","payload":{"messageId":"m1","candidateItem":"milk","matchKind":"substring","extractorVersion":"0.1.0"},"previousHash":"9d4e...","entryHash":"2c5a...","signature":"..."}
{"entryId":"e4","sessionId":"list-001","eventType":"ITEM_DEDUPLICATED","actorAgentType":"SHOPPING","summary":"'milk' is new","payload":{"messageId":"m1","candidateItem":"milk","action":"kept","dedupRuleVersion":"0.1.0"},"previousHash":"2c5a...","entryHash":"...","signature":"..."}
{"entryId":"e5","sessionId":"list-001","eventType":"CATEGORY_ASSIGNED","actorAgentType":"SHOPPING","summary":"'milk' -> dairy (conf 1.0)","payload":{"messageId":"m1","item":"milk","category":"dairy","classifierVersion":"0.1.0","confidence":1.0},"previousHash":"...","entryHash":"...","signature":"..."}
{"entryId":"e6","sessionId":"list-001","eventType":"LIST_ENTRY_WRITTEN","actorAgentType":"SHOPPING","summary":"wrote row for 'milk'","payload":{"messageId":"m1","item":"milk","category":"dairy","listRowHash":"..."},"previousHash":"...","entryHash":"...","signature":"..."}
```

The chat message text is **not** in the diary — only the
SHA-256 hash. The diary is provable without leaking the chat.

The five event types, in order, are the diary of how a single
chat message became a list entry. See
[`PDLC.md`](./PDLC.md) for the full schema.

## Verifying a diary you didn't write

A third party (the user's partner, a future auditor, a
regulator) can verify the chain without running the bot:

```js
import { verifyChain } from '../../src/auditLog.js';
import { readFileSync } from 'fs';

const log = readFileSync('/path/to/shopping.audit.jsonl', 'utf8');
// ... load entries from log
const result = verifyChain('list-001');
// result === { valid: true, totalEntries: 42 }
```

To answer "where did `eggs` come from?", the verifier walks
the chain, filters for `eventType === 'KEYWORD_EXTRACTED'` with
`payload.candidateItem === 'eggs'`, and reads the prior
`MESSAGE_OBSERVED` entry to get the `messageHash`. The chain
is the proof.

## Limitations

- **Stubbed OpenClaw.** The example does not need a real
  OpenClaw install. `src/openclawStub.js` simulates the
  JSON-RPC surface. A real deployment would talk to a real
  OpenClaw over WebSocket.
- **Synthetic chat fixture.** The example takes a JSON file
  of synthetic messages as input. A real deployment would
  consume a real chat integration (WhatsApp / Telegram /
  Signal).
- **Simple NLP.** The extractor is a 5-line regex. The
  categorizer is a 10-row lookup table. The point is the
  *audit log shape*, not the extraction quality.
- **No ZK attestation.** Intentional. The example uses
  Ed25519 signatures on envelopes and audit entries, which
  is sufficient for the threat model. The
  `LIGHTWEIGHT_HANDSHAKE` mode flag would be used in a
  multi-process deployment; the example is single-process so
  no full handshake is triggered. See
  [`PDLC.md`](./PDLC.md) for the rationale.
- **`share-with-partner` is a file copy, not a live sync.**
  The partner gets a copy of the JSONL and runs
  `verifyChain` locally. A real shared-list product would
  add a sync layer on top of the log.
- **Single-instance.** The calendar example in
  [`examples/openclaw/`](../) is the multi-instance,
  cross-trust-boundary case. This example is the
  single-instance, single-user case.

## What ships in this example

```
PDLC.md                   spec for this example (locked flows, event types, test plan)
README.md                 this file
package.json
transcript.txt            produced by `npm run demo`
manifest.example.json
fixtures/messages.json    8 synthetic chat messages covering clear add, clear drop, dup, near-dup, unassigned
src/bridge.js             single-process bot, owns key + audit log
src/extractor.js          5-line regex
src/dedup.js              case-insensitive, then trim-trailing-s, then fuzzy threshold
src/categorizer.js        10-row lookup table + unassigned fallback
src/audit.js              thin wrapper around writeAuditEntry, one function per event type
src/manifest.js           manifest schema, sign/verify
src/openclawStub.js       minimal JSON-RPC server
tests/extractor.test.js
tests/dedup.test.js
tests/categorizer.test.js
tests/auditChain.test.js
tests/receipt.test.js     the proof-of-work test — most important test in the example
```

## License

Apache License 2.0. See [`../../LICENSE`](../../LICENSE).
