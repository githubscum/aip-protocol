<!--
  SPDX-License-Identifier: Apache-2.0
  Copyright (c) 2026 AIP Protocol contributors

  PDLC for examples/openclaw/shopping-list.

  This document is a handoff for an autonomous agent (Claude CLI or
  equivalent) to execute. Read it in full before doing anything. Do
  not edit src/; do not edit docs/; do not commit secrets; do not run
  npm publish. Do not add Python, Docker, or a separate database.
-->

# PDLC — `examples/openclaw/shopping-list`

## What this example is

This is the **everyday** companion to `examples/openclaw/` (the
calendar-delegation example). That example demonstrates AIP across
two personal-AI instances on a LAN, negotiating capability,
delegating a task, and producing audit trails on both sides. This
example demonstrates AIP on the **single-user, single-bot** case
that most people actually start with: your OpenClaw watching chat
for shopping items, deduping and categorizing them, and writing
them to a list.

The reason this example exists is the one the user kept coming back
to: **OpenClaw produces output but produces no action log of its
own.** If it mis-categorized "eggs" as "pantry" instead of
"produce," the user has no way to know what it thought. If the user
wants to share the list with a partner *and show why each item is
on it*, there is no signed record to hand over. If the user wants
to take the bot's history to a different bot, there is no portable
history to take.

AIP fixes this. The example is a runnable demonstration that the
fix is small, real, and works with the existing OpenClaw surface
(an integration alongside OpenClaw, not a fork).

The headline is **receipts, not handshake.** A handshake is what
the bot does at session open. The audit log is what the bot
*leaves behind* — the signed, hash-chained diary of every action
it took, that the user can read, hand to a partner, or take to a
different bot. The diary is the product. The handshake is the
warm-up.

## Threat model (the demo's reason for existing)

Scenario: a user has OpenClaw running on a small server. WhatsApp
and Telegram chats in two family groups mention items that need to
go on the shopping list. The bot extracts items, dedupes, sorts by
aisle, and writes them to a shared list the user takes to the
store.

Four properties the example demonstrates:

1. **The list has provenance.** Every item on the list can be
   traced back to the chat message that produced it, the regex or
   classifier that extracted it, the dedup decision that kept or
   merged it, and the category assignment that placed it in an
   aisle. The user can replay the diary and see exactly how "eggs"
   landed in "produce."
2. **The diary is signed.** Every entry in the diary is signed by
   the bot's long-lived Ed25519 key. The diary is bound to the
   bot's `did:aip:SHOPPING:<base32>` (or whatever the bot's
   `AGENT_TYPE` is). Anyone with the diary and the bot's public
   key can verify the chain themselves, on their own machine,
   without asking the bot's permission.
3. **The diary is portable.** The user can hand a copy of the
   diary to their partner. The partner can read it in a plain
   text editor, or verify it with `verifyChain(sessionId)` from
   `src/auditLog.js`. The partner does not need to run OpenClaw.
   The partner does not need to trust the bot. The partner does
   not need a network connection.
4. **The diary is replayable.** If the user moves from OpenClaw
   to a different bot, they can hand the diary to the new bot
   and the new bot can pick up where the old one left off — same
   items, same dedup history, same category decisions, but with
   the new bot's key signing the new entries.

This is a property OpenClaw does not provide today. Its docs
describe a single-gateway multi-agent model and do not document a
portable, signed, hash-chained action log. AIP fills that gap as
an external integration. The example is honest about this in the
README.

## How verification works

The verification path is the same as in the calendar example,
intentionally so — the receipts are uniform across use cases.
The step-by-step is here so the property claim above is
reproducible, not aspirational.

1. **The bridge writes to its own local log file.** The example
   uses one log file per bridge, with path set via the
   `AIP_AUDIT_LOG_PATH` environment variable. The log is JSONL
   (one JSON object per line). It lives on the bridge's host
   filesystem. There is no remote server, no aggregator, no
   shared database, no consensus mechanism.
2. **Each entry in the log is signed and chained.** Per AIP
   spec §10, every entry contains:
   - `signature`: an Ed25519 signature over the canonical-JSON
     (RFC 8785) form of the entry body, made by the bridge's
     private key.
   - `previousHash`: the SHA-256 hex digest of the previous
     entry's canonical body, or `null` for the first entry in
     a session.
   - `entryHash`: the SHA-256 hex digest of *this* entry's
     canonical body (computed before signing).
   The chain is therefore a doubly-anchored structure: every
   link points back to the prior link's hash, and every link
   is signed by whoever wrote it.
3. **The log is self-contained.** No external state is needed
   to verify it. No sidecar database, no Merkle root anchored
   in a transparency log, no blockchain, no witness server.
   Everything required to verify any entry is in the entry
   itself plus the prior entries in the same log file.
4. **A verifier is anyone who has a copy of the log.** That
   can be the bridge's owner, a partner the owner shared the
   list with, a future auditor reading the file years later.
   The verifier needs:
   - the JSONL log file,
   - the bridge's public key (published in the bridge's
     `AgentDID` document per spec §5.1),
   - the ability to call `verifyChain(sessionId)` from
     `src/auditLog.js`.
5. **What the verifier checks.** The verifier walks the log
   from the first entry of a session (where `previousHash` is
   `null`) to the last entry, and for each entry confirms:
   - the `signature` is valid for the entry body, given the
     bridge's public key,
   - the `entryHash` matches a fresh SHA-256 of the canonical
     entry body,
   - the `previousHash` matches the previous entry's
     `entryHash` (or is `null` for the first entry).
   If any check fails, the chain is broken at that entry.
   `verifyChain` returns `false` and reports the first
   inconsistent entry.
6. **What the verifier learns.** After `verifyChain` returns
   `true`, the verifier knows, for every entry in the session:
   - *who* wrote it (the signature ties it to a specific
     bridge's Ed25519 key, bound to a specific `AgentDID`),
   - *what* the entry claims happened (the entry's `body`
     describes the event in plain JSON),
   - *that the chain has not been altered* since the entry
     was written.
   The verifier does **not** learn the chat message contents
   unless the bridge included them in the entry body. The
   example includes message hashes but not the raw message
   text, so the diary is provable without leaking the chat.
7. **What the verifier does *not* need.** No network
   connection. No trust in the bridge that wrote the log. No
   timestamp authority. No third-party witness. Verification
   is a pure function of the log file and the bridge's public
   key.
8. **What this does and does not protect against.** Same as
   the calendar example. Protects against retroactive
   tampering with a log someone has a copy of, and against
   forgery of entries. Does not protect against a bridge
   whose private key is compromised at the time of writing —
   that bridge can sign fraudulent entries and the chain will
   verify fine. Key rotation per spec §3.4 (DID stays stable,
   verification key changes, 30-day grace per §14.2) is the
   separate mechanism for that.
9. **Plain-language summary.** The bot keeps a tamper-evident
   diary of every action it took on the shopping list. The
   diary is signed and chained so any change breaks the chain.
   Anyone with a copy of the diary and the bot's public key
   can check the diary by themselves, on their own machine,
   without asking anyone's permission, without trusting the
   bot, and without revealing the chat contents to anyone they
   don't already share them with.

## Integration boundary (do not violate)

- **Do not modify** any file in `src/`, `tests/`, `circuits/`,
  `docs/`, or the root `package.json`.
- **Do not import** any file from `openclaw/...` (the calendar
  example is a sibling, not a dependency). This example is
  self-contained.
- **Do** import from `../../src/index.js`. This is the only
  sanctioned dependency for the example.
- **Do** write all example artifacts under
  `examples/openclaw/shopping-list/`.
- The OpenClaw Agent Protocol surface we exercise is documented
  at `https://openclaw-openclaw.mintlify.app/api/agent-protocol`
  and uses JSON-RPC 2.0 over WebSocket. The example does not
  need a real OpenClaw install to run — a stub of the relevant
  methods is part of the scaffold (see `src/openclawStub.js`).

## What the example does not claim

The README must state these explicitly:

- This is an integration alongside OpenClaw, not a fork, patch,
  or upstream contribution.
- Portable, signed, hash-chained action logs are not a documented
  OpenClaw feature. This example shows AIP providing that
  capability externally; it does not imply OpenClaw supports it
  natively.
- The example uses synthetic chat messages
  (`fixtures/messages.json`). No real WhatsApp or Telegram data,
  no real network calls to OpenClaw.
- The extraction regex, dedup heuristic, and category classifier
  are intentionally simple. The point of the example is the
  *audit log shape*, not the NLP. A real deployment would use a
  better classifier.
- ZK principal attestation is **not** exercised in this example.
  Ed25519 signatures on envelopes and audit entries are
  sufficient for the threat model above. The example explicitly
  uses the `LIGHTWEIGHT_HANDSHAKE` mode flag for the same reason.
- The "share with a partner" demo is a file copy plus a
  `verifyChain` call, not a live sync. Live multi-user sync is
  a separate product.

## Audit event types (locked, do not change)

The example emits exactly five event types into the AIP audit
log. Every one of them is registered in the spec §10.5 event
registry; no vendor-extension codes are used. The chain of
these five events, in this order, is the diary of how a single
chat message became a list entry.

| Order | Event type | Entry body shape | Purpose |
|---|---|---|---|
| 1 | `MESSAGE_OBSERVED` | `{ messageId, channel, sender, messageHash, observedAt }` | The bot saw a chat message. The raw text is NOT in the entry — only the SHA-256 of the message. The diary is provable without leaking the chat. |
| 2 | `KEYWORD_EXTRACTED` | `{ messageId, candidateItem, matchKind: "exact" \| "substring" \| "fuzzy", extractorVersion }` | The bot's regex/heuristic produced a candidate item from the message. |
| 3 | `ITEM_DEDUPLICATED` | `{ messageId, candidateItem, action: "kept" \| "merged" \| "dropped", mergedWith?: entryId, dedupRuleVersion }` | The bot decided whether the candidate was new, a duplicate, or a near-match. `mergedWith` references the prior entry that won the merge. |
| 4 | `CATEGORY_ASSIGNED` | `{ messageId, item, category, classifierVersion, confidence }` | The bot placed the item in an aisle. `confidence` is the classifier's self-assessed score, 0.0–1.0. |
| 5 | `LIST_ENTRY_WRITTEN` | `{ messageId, item, category, listRowHash }` | The bot wrote the final row to the list. `listRowHash` is the SHA-256 of the canonical row content. |

The five events share `sessionId = <listId>` (one session per
shopping list) and `actorAgentType = "SHOPPING"` (the bot's
agent type, per spec §5.1). They are linked by `previousHash`
chaining per spec §10.2.

A sixth event type, `SESSION_OPEN`, is emitted once at the
start of the session to mark the genesis entry (the one with
`previousHash: null`). After that, the five-event chain repeats
for every chat message the bot observes.

A seventh event type, `SESSION_CLOSE`, is emitted when the bot
shuts down, to mark the terminal entry. The example emits this
on SIGINT and at the end of the demo run.

## Manifest schema (locked)

The bot's manifest declares what it can do. The example ships
one manifest (`manifest.example.json`) that the bot publishes.

```json
{
  "did": "did:aip:SHOPPING:<base32>",
  "name": "ShoppingListBot",
  "version": "1.0.0",
  "skills": [
    {
      "name": "shopping.observe",
      "description": "Watch a chat channel for shopping-related messages and add items to a list.",
      "tags": ["shopping", "list", "grocery", "household"],
      "input": {
        "channel": "string",
        "messages": "array"
      },
      "output": {
        "listId": "string",
        "entriesWritten": "number"
      }
    },
    {
      "name": "shopping.audit",
      "description": "Return the signed, hash-chained audit log for a list.",
      "tags": ["audit", "receipts", "verify"],
      "input": {
        "listId": "string"
      },
      "output": {
        "sessionId": "string",
        "entryCount": "number",
        "chainValid": "boolean"
      }
    }
  ]
}
```

The manifest is signed by the bot's long-lived key (per spec
§5.2 `verificationMethod`). The signature is part of the
manifest, not a sidecar.

## Step-by-step (the agent's checklist)

1. **Confirm boundary.** Confirm `src/`, `tests/`, `docs/`
   exist and are untouched at start. Confirm
   `examples/openclaw/` (the calendar example) is also
   untouched. If anything outside `examples/openclaw/shopping-list/`
   is dirty, stop and report.
2. **Scaffold files.** Create the artifact list with empty or
   placeholder content where needed. Do not implement yet.
3. **Implement `src/extractor.js`.** The keyword/phrase
   extractor. Pure function: `extract(messageText) ->
   string[]`. Simple regex on a small list of shopping verbs
   ("need", "get", "grab", "pick up", "add") followed by a
   noun phrase. Returns the candidate item strings.
4. **Implement `src/dedup.js`.** The deduplicator. Pure
   function: `dedupe(candidate, existingItems) -> { action,
   mergedWith? }`. Case-insensitive match first; if no match,
   trim-trailing-s match; if no match, fuzzy match with a
   threshold. Returns one of `kept`, `merged` (with the
   matched existing item), or `dropped` (case-insensitive
   exact match — fully duplicate).
5. **Implement `src/categorizer.js`.** The category
   classifier. Pure function: `categorize(item) -> { category,
   confidence }`. Lookup table first (`{eggs: produce, milk:
   dairy, bread: bakery, ...}`); if no match, return
   `{ category: "unassigned", confidence: 0.0 }`. The lookup
   table is small and lives in the same file.
6. **Implement `src/audit.js`.** Thin wrapper around
   `writeAuditEntry` from `src/auditLog.js`. Exposes one
   function per event type, each with the locked entry body
   shape above. The wrapper is the *only* place in the
   example that constructs an audit entry — every state-
   changing path goes through it.
7. **Implement `src/manifest.js`.** Manifest schema, sign,
   verify. Reuses `sign`/`verify` from `src/agentDid.js`.
8. **Implement `src/openclawStub.js`.** Minimal WebSocket
   server that responds to the OpenClaw JSON-RPC methods the
   example uses: `agent` (echoes a synthetic reply),
   `agent.identity.get` (returns the bot's DID document),
   `agents.list` (returns the bot's manifest). Documented as
   a stub, not as OpenClaw.
9. **Implement `src/bridge.js`.** The single process that
   owns the bot's key, watches the chat, runs the three
   pure-function stages in order, and writes the five
   audit entries per message. Also handles the
   `shopping.audit` skill — on request, returns the
   current chain status. Also handles SIGINT to emit
   `SESSION_CLOSE`.
10. **Implement tests.** Five test files per the acceptance
    criteria below. Use `node --test` (no Jest, no Mocha).
11. **Write `manifest.example.json` and
    `fixtures/messages.json`.** One manifest as above. One
    fixture of 8–12 synthetic chat messages covering:
    clear add ("we need milk"), clear drop ("we don't need
    milk"), ambiguous ("the milk thing is fine"),
    duplicate (two messages both saying "eggs"),
    near-duplicate ("egg" vs "eggs"), and an unassigned
    item ("kale").
12. **Run `npm test`.** All five suites must pass. If any
    fail, fix; do not paper over.
13. **Run `npm run demo`.** Generates `transcript.txt`
    showing the run: each fixture message, the candidate
    items extracted, the dedup decisions, the category
    assignments, the final list, the audit log location,
    and the `verifyChain` result.
14. **Run the chain verification.** The demo script must
    call `verifyChain(listId)` and print the result. It
    must return true.
15. **Print summary.** A 10-line summary of what was built,
    what tests pass, and a list of files written.

## Acceptance criteria (binary, automatable)

All of the following must be true at end of execution:

1. `examples/openclaw/shopping-list/package.json` exists and
   is valid; running `npm test` from inside the directory
   exits 0.
2. `examples/openclaw/shopping-list/PDLC.md` (this file)
   exists and is unchanged.
3. `examples/openclaw/shopping-list/README.md` exists and
   contains: the receipts/proof-of-work framing (not a
   handshake-first framing), the integration boundary, the
   run command, the demo transcript path, and a "what this
   does and does not claim" paragraph.
4. `examples/openclaw/shopping-list/manifest.example.json`
   exists with the locked schema above.
5. The test suite contains **at least** the following five
   `node --test` cases, all passing:
   - `tests/extractor.test.js` — given a set of fixture
     messages, the extractor returns the expected candidate
     items. Includes sub-cases for each match kind
     (exact, substring, fuzzy).
   - `tests/dedup.test.js` — given a candidate and a set
     of existing items, the dedup decision is correct.
     Includes sub-cases for `kept`, `merged`, and `dropped`.
   - `tests/categorizer.test.js` — known items land in
     the right aisle with confidence 1.0; unknown items
     return `unassigned` with confidence 0.0.
   - `tests/auditChain.test.js` — after a full run
     through the fixture, `verifyChain(listId)` from
     `src/auditLog.js` returns true. A tampered entry
     (modify one byte of one entry) is detected.
   - `tests/receipt.test.js` — the **proof-of-work** test.
     The bridge writes the five-entry chain for a fixture
     message. The test then reads the log file directly
     (no bridge instance, no openclawStub, just `fs` and
     `verifyChain`), and confirms that a third party
     with only the log file and the bot's public key
     can verify the chain and answer the question
     "where did `eggs` come from?" with a single
     `verifyChain` call and a linear walk. This is the
     test that demonstrates the property the rest of
     the example is built around.
6. `examples/openclaw/shopping-list/transcript.txt` exists,
   generated by running `npm run demo`, and shows a human-
   readable run: each fixture message, the candidate items
   extracted, the dedup decisions, the category assignments,
   the final list, the audit log location, the chain length,
   and the `verifyChain` result. The transcript must include
   the bot's `AgentDID` and the `sessionId` (= `listId`).
7. No secrets, no real chat data, no real OpenClaw. The
   chat input is the committed `fixtures/messages.json`
   fixture. The OpenClaw surface is the stub.
8. The example uses the `lightweight: true` flag in the
   `HandshakeStateMachine` constructor (or, if the example
   doesn't trigger a full handshake because it's single-
   process, the example README must note this and explain
   that the same flag would be used in a multi-process
   deployment). The example does NOT exercise ZK
   attestation.

## Artifact list (what to write)

The example must write the following files (paths are
relative to `examples/openclaw/shopping-list/`):

```
PDLC.md                   (this file, already present at start)
README.md
package.json
transcript.txt            (produced by npm run demo)
manifest.example.json
fixtures/messages.json
src/bridge.js             (single-process bot, owns key + audit log)
src/extractor.js
src/dedup.js
src/categorizer.js
src/audit.js              (thin wrapper around writeAuditEntry)
src/manifest.js           (manifest schema, sign/verify)
src/openclawStub.js       (minimal OpenClaw JSON-RPC surface, documented as stub)
tests/extractor.test.js
tests/dedup.test.js
tests/categorizer.test.js
tests/auditChain.test.js
tests/receipt.test.js     (the proof-of-work test)
```

No other files. No `Dockerfile`, no `docker-compose.yml`, no
Python, no `policies.yaml`, no separate SQLite database. The
audit log uses AIP's existing JSONL format from
`src/auditLog.js`.

## What the README must contain

A successful README has these sections, in this order, none
optional:

1. **The receipts story** (4–8 lines): lead with the audit
   log, not the handshake. State the property the example
   demonstrates: "OpenClaw produces a list. With AIP
   alongside it, OpenClaw also produces a signed diary of
   how the list was built. The diary is the receipts. The
   receipts are the product."
2. **What this is and is not** (5–10 lines): an explicit
   statement that this is an integration alongside OpenClaw,
   not a fork or patch; a statement that portable action
   logs are not a documented OpenClaw feature and that this
   example demonstrates AIP filling that gap, not OpenClaw
   providing it.
3. **Run** (copy-pastable commands): install, test, demo.
4. **The diary** (3–5 lines + sample): a small excerpt of
   the actual audit log, with annotations pointing at each
   of the five event types. The reader should be able to
   see the diary shape before they read the code.
5. **Limitations** (5–10 lines): stubbed OpenClaw, synthetic
   fixture, simple regex/classifier (not production NLP), no
   ZK attestation (intentional), no real chat integration,
   the `share-with-partner` flow is a file copy (not a live
   sync).

## Out of scope (explicit)

- Editing `src/`, `tests/` (the protocol tests), `circuits/`,
  `docs/`, or the root `package.json`.
- Importing any `openclaw/...` (calendar example) file.
- Importing any `openclaw/...` package — OpenClaw is **not**
  a dependency. The example simulates the parts of OpenClaw
  it touches via the stub.
- Any new dependency beyond what `package.json` already
  declares at the repo root.
- Python, Docker, Docker Compose, OPA, separate SQLite, or
  any `policies.yaml` file.
- Cycle / rhythm bookkeeping files (`cycle_status.json`,
  `CYCLE.md`, resume tokens, wall-clock budgets). Those are
  separate from this example.
- A real chat-message integration (WhatsApp / Telegram /
  Signal). The example takes a JSON file of synthetic
  messages as input.
- A real multi-bridge collaboration. The calendar example
  is the multi-bridge case; this example is the single-
  bridge case.
- Any change to the AIP spec, the AIP source, or the AIP
  test suite. The example uses AIP as-is.

## Notes for the agent (non-binding)

- If you find yourself about to edit `src/` or any other
  file outside `examples/openclaw/shopping-list/`, stop.
  That's a different task.
- If you find yourself writing a Dockerfile, stop. Out of
  scope.
- If you find yourself writing more than ~500 lines of code
  total across the example, stop and surface that. The
  example is meant to be small.
- The point of the example is the *receipts*, not the
  extraction logic. If you're spending more than 30% of
  your time on the regex / fuzzy match / classifier, you're
  spending too much time on it. A lookup table of 10 items
  and a 5-line regex is enough.
- The proof-of-work test (`tests/receipt.test.js`) is the
  most important test in the example. It is the test that
  demonstrates the property the rest of the example exists
  to demonstrate. Write it last, after the other tests
  pass, and make it the cleanest test in the file.
- If the OpenClaw docs you've internalized turn out to be
  wrong, document the divergence in the README under
  "Limitations" — don't paper over it. The example is
  honest about what it actually does.
