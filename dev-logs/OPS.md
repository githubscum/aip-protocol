<!--
  SPDX-License-Identifier: Apache-2.0
  Copyright (c) 2026 AIP Protocol contributors

  dev-logs/OPS.md  -  Operational procedures for priority proof.

  This document is the playbook for establishing priority and
  distribution for the AIP work without depending on arXiv
  endorsement. It is the "what to do this week" companion to
  SELECTIVE-DISCLOSURE.md (which is the "what AIP makes possible"
  document).
-->

# OPS  -  Priority proof, distribution, and arXiv outreach

**Version 1.1.0 · 2026-07-08**

This document is the operational playbook for the AIP work's
priority proof, distribution, and arXiv outreach. It assumes the
dual-log scaffold in `dev-logs/` is in place.

## The 30-minute priority proof (do this morning)

The following three actions give you cryptographic proof that the
AIP v1.1.0 artifacts existed by 2026-07-08. None of them require
anyone else's permission.

### 1. OpenTimestamps (5 minutes)

OpenTimestamps (OTS) anchors a file's hash in the Bitcoin
blockchain. Anyone can verify the timestamp by checking the
Bitcoin block at the height the OTS proof references.

For each of these files:
- `docs/AIP-whitepaper.pdf`
- `docs/aip-v1.0-spec.md`
- `docs/AIP-whitepaper.md`
- `docs/AIP-LAUNCH.md`
- `aip-protocol-v1.1.0.tar.gz` (the release tarball)
- The SHA-256 of the v1.1.0 release commit

Run:

```bash
# Install
pip install opentimestamps-client

# For each file
ots stamp docs/AIP-whitepaper.pdf
ots stamp docs/aip-v1.0-spec.md
ots stamp docs/AIP-whitepaper.md
ots stamp docs/AIP-LAUNCH.md
ots stamp aip-protocol-v1.1.0.tar.gz
# Commit SHA: see `git rev-parse v1.1.0`
ots stamp <(echo -n "<commit-sha>" | sha256sum | awk '{print $1}')
```

This produces `.ots` files. Commit them to the repo (they're
small). For higher assurance, run `ots upgrade` to upgrade the
proofs to on-chain Bitcoin (waits for the next Bitcoin block;
free; takes 10–60 minutes).

```bash
ots upgrade docs/AIP-whitepaper.pdf.ots
# ... repeat for each
```

Then commit the upgraded `.ots` files. The repo now contains
cryptographic timestamps anchored in the Bitcoin blockchain.

The Bitcoin overlap concern: this is a feature, not a bug. OTS is
the most battle-tested public timestamping system on Earth. The
trust model is identical to AIP's: no third party, math is the
witness.

### 2. GitHub release (5 minutes)

If you haven't already:

1. Tag the v1.1.0 commit: `git tag -s v1.1.0 <commit-sha>`
   (the `-s` flag signs the tag with your GPG/SSH key)
2. Push the tag: `git push origin v1.1.0`
3. Create a release on GitHub: `gh release create v1.1.0` with
   crisp release notes

A signed tag is a cryptographic commitment to a specific version
of the artifact at a specific date. GitHub shows a "Verified"
badge. Anyone can verify the signature against your public key.

### 3. Zenodo DOI (5 minutes)

Zenodo gives every GitHub release a DOI for free. This is a
citable, persistent identifier that arXiv endorsers and journal
editors will recognize.

1. Go to https://zenodo.org/account/settings/github/
2. Link your GitHub account
3. Enable the `aip-protocol` repository
4. Zenodo will automatically create a DOI for the next release
5. The DOI appears in your Zenodo profile and is also visible
   in the GitHub release's sidebar

Total time: 15 minutes. You now have:
- Bitcoin-anchored timestamps (OTS)
- A signed tag (GitHub)
- A citable DOI (Zenodo)

## The dev-logs bootstrap (15 minutes)

Now wire the dev-logs scaffold:

```bash
cd aip-protocol
npm install
node dev-logs/scripts/init-keys.mjs
node dev-logs/scripts/init-logs.mjs
node dev-logs/scripts/dev-timeline.mjs
node dev-logs/scripts/verify.mjs
```

The public log now contains a signed, chained record of AIP's
development timeline, with the OTS / Zenodo / GitHub anchors
referenced in the entries.

## The ORCID iD (5 minutes)

ORCID is a free persistent identifier for researchers. It's the
thing arXiv endorsers check, and increasingly the thing journal
editors check. Five minutes to set up:

1. Go to https://orcid.org/register
2. Create an account
3. Link your GitHub and Zenodo profiles
4. Add a "Works" entry for the AIP v1.1.0 release (the Zenodo
   DOI makes this a one-click operation)

## The arXiv outreach (in parallel, not blocking)

The arXiv endorsement work continues. With ORCID + Zenodo + signed
release + OTS anchors + the dev-logs public timeline, the
endorser's friction is much lower. The email template:

---

Subject: AIP v1.1.0  -  endorsement request for cs.CR / cs.MA

> Dear Professor [LastName],
>
> I am writing to request endorsement for a paper submission to
> arXiv in the cs.CR (and/or cs.MA / cs.OS) category. The work is
> AIP (Agent Interoperability Protocol) v1.1.0, a wire-level
> protocol for signed, hash-chained, locally-held audit logs of
> agent actions.
>
> The endorsement request:
> - **ORCID:** https://orcid.org/[your-orcid]
> - **Zenodo DOI:** https://doi.org/[your-zenodo-doi]
> - **GitHub release:** https://github.com/githubscum/aip-protocol/releases/tag/v1.1.0
> - **Spec:** https://github.com/githubscum/aip-protocol/blob/v1.1.0/docs/aip-v1.0-spec.md
> - **Whitepaper:** https://github.com/githubscum/aip-protocol/blob/v1.1.0/docs/AIP-whitepaper.md
> - **OpenTimestamps anchors:** https://github.com/githubscum/aip-protocol/tree/v1.1.0/dev-logs/ots/
> - **Public development log:** https://github.com/githubscum/aip-protocol/blob/v1.1.0/dev-logs/public/README.md
>
> I am the sole author; AIP was developed independently, without
> institutional affiliation. The development log is a
> cryptographically-signed, hash-chained, selectively-disclosed
> audit log  -  see dev-logs/SELECTIVE-DISCLOSURE.md.
>
> The protocol is Apache 2.0 (the spec is CC BY 4.0). I would be
> happy to provide any additional material you need to evaluate
> the submission.
>
> Thank you for your time.
>
> [Your Name]
> [Your ORCID]

---

Send to 10 endorsers. Expect 2–3 responses, 1 endorsement.
The first one to respond is the one. Don't wait for all 10.

## The blog post (the marketing win)

Once the dev-logs are bootstrapped and verified, write a blog post
on ikeanalytics.com titled:

> *"Selective disclosure with the protocol I built: how I'm using
> AIP to claim priority for AIP without exposing the host product"*

The post should:
- Explain the priority problem in 2 paragraphs
- Walk through the dual-log pattern in 3 paragraphs
- Show the public log's `SESSION_OPEN` and a few entries
- Link to the OTS anchors, the Zenodo DOI, the ORCID iD
- Discuss why selective disclosure is the most under-documented
  property of AIP
- End with "if you want to do this with your own work, the
  scaffold is at [github URL]"

This post is the document any future endorser, journal editor,
collaborator, or journalist can read in 5 minutes. It's the
shortest path to "I understand what you built and why it matters."

## Summary

| Action | Time | What it proves |
|---|---|---|
| OpenTimestamps | 5 min + 10–60 min upgrade | Bitcoin-anchored timestamp of the artifacts |
| Signed GitHub tag | 5 min | Cryptographic commitment to a specific version |
| Zenodo DOI | 5 min | Citable persistent identifier |
| dev-logs scaffold | 15 min | Signed, chained, selectively-disclosed development log |
| ORCID iD | 5 min | Persistent identifier for the author |
| arXiv outreach | 30 min/week | Endorsement in cs.CR / cs.MA / cs.OS |
| Blog post | 1–2 hours | Marketing + credibility for all of the above |

Total first-day investment: ~45 minutes for cryptographic
priority, ~1 week for arXiv endorsement, ~2 hours for the
marketing win.

## What this buys you

The advantage you mentioned ("ill miss my advantage") is preserved
by the cryptographic priority proof. The OTS anchor in the Bitcoin
blockchain is dated to 2026-07-08; that date cannot be forged.
The signed GitHub tag and the Zenodo DOI reinforce it. The
arXiv endorsement becomes a *nice-to-have* (journal credibility)
rather than a *blocker* (priority proof).

If the arXiv endorsement takes 3 more months, your priority is
already established and the AIP work is already distributed. The
arXiv paper is a research-accreditation event, not a release
event.
