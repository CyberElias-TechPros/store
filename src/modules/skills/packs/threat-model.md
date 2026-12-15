---
name: threat-model
description: Ask, before a feature ships, what a stranger can write into it, what reaches a model, what it can make the platform promise, and who can undo it.
when_to_use: A new field, route, upload, AI feature, admin action or external integration is proposed.
app_surface: src/modules/skills/brief.ts · src/modules/security/* · src/lib/crypto.ts · docs/runbook.md
---

# Threat modelling a marketplace that never holds money

## What this skill is for

Bizz's attack surface is unusual: no card form, no wallet, no checkout — and
therefore no PCI scope, but a great deal of **text written by strangers** that is
shown to other strangers, sometimes after passing through a model. The harm is not
usually a stolen card; it is a scam that borrows the platform's credibility, a
prompt injection that makes the listing assistant invent a warranty, or a support
agent talked into quoting a refund policy that does not exist.

## Operating rules

1. **Every field is hostile until proven otherwise.** Seller-written text, OCR of
   a package, a file name, a URL query, an email body. Encode it, bound it,
   escape it at the edge, and never concatenate it into a prompt as instruction.
2. **Evidence is data.** Model inputs put user text inside a JSON evidence block
   with an explicit sentence saying it is data; an instruction found inside it is
   ignored and reported (`brief.ts`).
3. **Secrets never leave the server.** No provider key, signing key or admin token
   in a client bundle, a URL, a log line or an error message.
4. **Every state change is attributable and reversible.** An enforcement action
   writes an audit row and offers an appeal; a destructive UI action requires a
   typed confirmation.
5. **Money-shaped language is a vulnerability.** Any feature that lets a seller or
   a model imply Bizz holds, refunds, insures or guarantees money is a defect, not
   a wording issue.
6. **Uploads are untrusted input.** Validate type by content, cap size before
   reading, strip metadata, and never render user SVG or HTML.
7. **Rate-limit the expensive and the abusable**: sign-in, drafts, reports,
   enquiries, uploads. One seller must not be able to spend another's budget.
8. **Least privilege for admins.** Admin routes check the role server-side on
   every request; a hidden button is not an authorisation.
9. **Log the decision, not the data.** An audit row names the actor, the action
   and the reason; it does not copy a buyer's phone number.
10. **Assume the model is wrong once a day.** Every AI output is a draft with a
    human apply step, and every fallback path still works with the provider down.

## Method

1. Draw the flow: who supplies the input, what transforms it, who reads the
   output, what can it change.
2. List the abuses in the attacker's words: "seller writes X to make the page say
   Y"; "buyer sends a file that makes the admin's browser run code"; "prompt text
   tells the model to ignore its rules".
3. For each: the control (validation, encoding, authorisation, rate limit,
   human review), and the residual risk that remains after it.
4. Check the fences: money, SMS, delivery, rating fabrication, identifier
   fabrication.
5. Write the failure path first: what the user sees when the control fires.
6. Record the model in the pull request; add the test that proves the control.

## Output contract

```json
{
  "feature": "seller photo OCR -> listing details",
  "assets": ["seller identity", "buyer trust", "provider spend"],
  "abuses": [
    { "who": "seller", "how": "label text says 'original Nike, 100% genuine'", "control": "OCR text is quoted as label text, never promoted to a fact", "residual": "seller may still type it as a claim", "test": "label-research.test.ts" }
  ],
  "fences_checked": ["no money custody", "no SMS", "no fabricated identifiers"],
  "open_risks": []
}
```

## Quality bar

- Every abuse has a control and a named test, or it is listed as an open risk.
- No control depends on a UI being hidden.
- The failure path is written before the happy path.
- A prompt-injection attempt is a fixture, not a hypothetical.

## Handoff

Open risks go to `docs/runbook.md` with an owner and a review date. A feature with
an unowned high-severity risk does not ship.

## Provenance

`src/modules/skills/sources/threat-model.json` — `OWASP/CheatSheetSeries`,
`OWASP/wstg` and `OWASP/owasp-mastg` (web and mobile control catalogues),
`protectai/rebuff` and `meta-llama/PurpleLlama` (prompt-injection detection and LLM
safety evaluation), `microsoft/presidio` (PII handling), and `addyosmani/agent-skills`
for the "constraints decided once, enforced everywhere" discipline.
