#!/usr/bin/env node
/**
 * Ask before you pay — the smallest useful integration.
 * ===========================================================================
 * Node 18+ (built-in fetch). No dependencies. No API key. No signup. Run it:
 *
 *   node quickstart.mjs                              # two sample addresses
 *   node quickstart.mjs 0xSomePayeeAddress [network]
 *
 * Decision only — this script moves no funds. It prints what your agent
 * should do. With one address, the exit code is 0 only when the answer is
 * "would pay", and 1 otherwise.
 *
 * The rule: continue only when the response is an object with
 * decision === "allow" and allow === true. Treat "review", "decline", a
 * missing or conflicting answer, an HTTP error and a timeout the same way:
 * do not pay. A check that fails open is theatre.
 *
 * Use `reason_code` and `signal_keys` to explain the answer and to route a
 * review, not to authorise a payment yourself. They are language-independent;
 * the prose is localised (add `&lang=zh` and it comes back in Chinese).
 *
 * An allow means this payee passed the check. It does not approve the whole
 * payment: keep enforcing your own limits (amount, daily cap, payee allowlist,
 * network, purpose). Pass the network you will actually pay on.
 *
 * Docs: https://oceanalt.com/en/api-docs   Standard: https://oceanalt.com/en/rap
 * License: MIT
 * ===========================================================================
 */
import { pathToFileURL } from "node:url";

const BASE = "https://oceanalt.com";

/** One call: allow | review | decline, with reasons and click-through evidence. */
export async function check(to, { network, lang = "en", timeoutMs = 8000 } = {}) {
  const url = new URL("/api/decide", BASE);
  url.searchParams.set("to", to);
  // EVM (0x) addresses exist on many chains, so name the chain you pay on (default ethereum).
  // TRON, Solana, Bitcoin and XRPL addresses are recognised from their format when no network is given.
  const net = network || (/^0x/i.test(to) ? "ethereum" : undefined);
  if (net) url.searchParams.set("network", net);
  url.searchParams.set("lang", lang);
  const res = await fetch(url, { headers: { accept: "application/json" }, signal: AbortSignal.timeout(timeoutMs) });
  if (!res.ok) throw new Error(`check failed: HTTP ${res.status}`);
  return res.json();
}

/** Continue only on an unambiguous allow. Everything else, including errors, does not. */
export function shouldPay(result) {
  if (!result || typeof result !== "object" || Array.isArray(result)) return { pay: false, why: "no usable answer — fail closed" };
  if (result.decision === "allow" && result.allow === true) return { pay: true, why: "allow: this payee passed the check (enforce your own limits too)" };
  if (result.decision === "allow") return { pay: false, why: "conflicting answer (decision allow, allow not true) — fail closed" };
  return { pay: false, why: `${result.decision || "no decision"}: ${result.reason_code || "see signal_keys"}` };
}

async function main() {
  const SAMPLES = [
    ["0xd90e2f925DA726b50C4Ed8D0Fb90Ad053324F31b", "a known mixer (Tornado Cash Router)", "ethereum"],
    ["0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045", "an ordinary address", "ethereum"],
  ];
  const [arg, argNet] = process.argv.slice(2);
  const targets = arg ? [[arg, "your address", argNet || (/^0x/i.test(arg) ? "ethereum" : undefined)]] : SAMPLES;
  console.log("Decision only — no funds moved.");
  let lastPay = false;
  for (const [addr, label, network] of targets) {
    const r = await check(addr, { network }).catch((e) => { console.error(`  ${e.message}`); return null; });
    const d = shouldPay(r);
    lastPay = d.pay;
    console.log(`\n${label}\n  ${addr} (${network || "network from address format"})`);
    if (r && typeof r === "object") {
      console.log(`  decision    ${r.decision}  (reason_code ${r.reason_code})`);
      console.log(`  signal_keys ${JSON.stringify(r.signal_keys || [])}   <- explain and route on these, not on prose`);
      if (r.evidence?.length) console.log(`  evidence    ${r.evidence.length} item(s), e.g. ${r.evidence[0].url || r.evidence[0].label}`);
    }
    console.log(`  ACTION      ${d.pay ? "WOULD PAY" : "DO NOT PAY"} — ${d.why}`);
  }
  console.log(`
Next steps
  SDK   npm i oceanalt-aml
  MCP   https://oceanalt.com/api/mcp   (remote, no key)  or  npx oceanalt-aml-mcp
  Spec  https://oceanalt.com/en/rap   — and the conformance suite in this repo,
        which you can run against any implementation, including OceanAlt's own.
`);
  if (arg) process.exitCode = lastPay ? 0 : 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
