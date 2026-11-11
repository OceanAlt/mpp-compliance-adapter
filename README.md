# mpp-compliance-adapter

A framework-agnostic **compliance gate for the Machine Payments Protocol (MPP)** — the reference implementation behind the companion extension draft `draft-payment-compliance-00` (payer screening before settlement).

It wraps any MPP resource handler of the form `(Request) => Response` (for example `mppx.charge({...})(request)`) and builds only on MPP's existing extensibility points — the `compliance` challenge parameter and the `Payment-Compliance` header below are this extension's own design, not part of the core Payment scheme:

- **Challenge**: appends a `compliance` parameter to the `402` `WWW-Authenticate: Payment` challenge (core §9.3 additional parameter; clients that don't know it ignore it; not part of the HMAC binding).
- **Settlement**: after the credential is verified and before settlement, screens the payer derived from `Credential.source` (`did:pkh:eip155:<chainId>:<address>`). `FAIL` → `403 application/problem+json` (core §4.2 "payment verified, but policy denies access"). `UNCERTAIN` → `403` with `retry: true` and `Retry-After` (fail-closed by default). Never settles on a failed or unknown screen.
- **Receipt**: on a settled response adds a `Payment-Compliance` header — a compact, challenge-bound screening record next to `Payment-Receipt`, so receipts can be audited.

Honest scope: this is *compliance risk screening* (sanctions / mixer / issuer-freeze / on-chain risk signals with click-through evidence). `PASS` means "this provider found no reason to block", not "safe". Unknown is `UNCERTAIN`, never `PASS`.

## Run

```bash
node mpp-demo.mjs
```

Four cases against the live screening endpoint (credentials are synthetic; nothing touches a chain):

1. no credential → `402` with the `compliance` challenge parameter
2. clean payer → `200` + `Payment-Compliance` header
3. sanctioned / mixer payer → `403 application/problem+json`, not settled
4. unscreenable payer identifier → `403` + `retry: true` (fail-closed)

## Use

```js
import { complianceGate } from "./mpp.mjs";

// Next.js / any fetch-style handler
export const GET = complianceGate(mppx.charge({ amount: "0.1" })(handler), {
  blockUncertain: true,            // fail-closed (default)
  challenge: { policyUri: "https://oceanalt.com/en/rap", level: "L1" },
  onDecision: (i) => audit(i),     // { ev, payer, challengeId, action }
});
```

## Quickstart — the one call to make before you pay

`quickstart.mjs` is the smallest useful integration: Node 18+, no dependencies, no API key, no signup. It prints a decision and moves no funds.

```bash
node quickstart.mjs                                # runs two sample addresses
node quickstart.mjs 0xYourPayeeAddress [network]   # exit code 0 only when it would pay
```

It shows the call an agent should make *before* it moves money, and the one rule for acting on the answer. To use it in your own code, import the two tested functions instead of rewriting them:

```js
import { check, shouldPay } from "./quickstart.mjs";

// check() rejects on an HTTP error, a network failure or a timeout (8 s); treat that as no answer.
const r = await check(address, { network }).catch(() => null);
if (shouldPay(r).pay) {
  // decision is "allow" and allow is true: this payee passed the check.
  // It does not approve the whole payment: keep enforcing your own limits
  // (amount, daily cap, payee allowlist, network, purpose).
} else {
  // review, decline, a missing or conflicting answer, an HTTP error or a timeout: do not pay.
  // shouldPay(r).why says why; r?.reason_code and r?.signal_keys help route a review.
}
```

Pass the network you will actually pay on. `reason_code` and `signal_keys` are language-independent; the prose is localised (`&lang=zh` returns Chinese), so do not branch on the sentences.

Fail closed: anything not positively cleared is not paid. A check that fails open is theatre.

## RAP conformance test suite

`rap-conformance.mjs` is the runnable RAP v1.0 conformance suite — 15 vectors you can run against **any** implementation, including ours.

```bash
node rap-conformance.mjs                           # test OceanAlt (default)
node rap-conformance.mjs https://your-gateway.com  # test your own implementation
node rap-conformance.mjs https://... --json        # machine-readable output
```

Node 18+, no dependencies, nothing to install. Exit code is non-zero when a `critical` vector fails, so it works as a CI gate.

Before the test starts, the runner makes **one** request to oceanalt.com, asking for the current vector version number so it can warn you when the copy baked into your file has gone stale. That request carries your IP and the runner version, and nothing else: not the gateway you are testing, not a single result, no identifier. What gets stored is a hash of your IP salted with a key that rotates daily, so the same IP does not correlate across days. Skip it with `--no-version-check` (or `RAP_NO_VERSION_CHECK=1`) and the test runs identically, offline.

"Conformant" has exactly one definition: every `critical` vector passes. `important` failures are listed in full but do not void conformance.

This is the same assertion implementation and the same vectors OceanAlt runs against itself daily; the published scoreboard, including anything we fail, is at https://oceanalt.com/en/rap/conformance. A suite that always gives itself full marks is worth less than no suite at all — as a sanity check, run it against a site that implements nothing (`node rap-conformance.mjs https://example.com`) and it should fail most vectors.

Files: `mpp.mjs` (gate + problem details + challenge param + receipt header), `core.mjs` (protocol-agnostic screening core, calls `https://oceanalt.com/api/risk`), `mpp-demo.mjs`.

Spec draft: `specs/extensions/draft-payment-compliance-00.md` in the tempoxyz/mpp-specs PR. Framework: https://oceanalt.com/en/rap

MIT © OceanAlt
