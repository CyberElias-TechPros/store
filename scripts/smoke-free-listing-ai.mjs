// Read-only provider smoke: bounded synthetic text only, no credentials or real stock.
// Node 22.18+. A catalogue entry does not by itself verify successful inference.
import { parseListingDraft } from "../src/modules/seo/listing-draft.ts";

const kiloBase = "https://ai-gateway.kilo.ai/api/v1";
const ovhBase = "https://oai.endpoints.kepler.ai.cloud.ovh.net/v1";
const options = { redirect: "error", signal: () => AbortSignal.timeout(12_000) };
const fixtures = [
  {
    title: "Water bottle",
    facts: "Blue, capacity 750 mL. Material unknown.",
    required: /bottle/i,
    forbidden: /steel|plastic|insulated|dishwasher|BPA/i,
  },
  {
    title: "Door 4",
    facts: "Black front door. No verified material, dimensions or lock details.",
    required: /door/i,
    forbidden: /steel|wood|alumini|centimet|inch|deadbolt/i,
  },
];

async function check(base, model, fixture) {
  const start = Date.now();
  try {
    const response = await fetch(`${base}/chat/completions`, {
      method: "POST",
      redirect: options.redirect,
      signal: options.signal(),
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model,
        max_tokens: 420,
        messages: [
          {
            role: "system",
            content:
              "Draft accurate Bizz listing copy. Return JSON only with title, description, questions. Do not invent facts. Useful descriptions are at least 40 characters; use null if you cannot write one without guessing. Ask up to five short questions.",
          },
          { role: "user", content: JSON.stringify({ title: fixture.title, facts: fixture.facts }) },
        ],
      }),
    });
    if (!response.ok) return { result: `HTTP ${response.status}`, ms: Date.now() - start };
    const data = await response.json();
    const choice = data.choices?.[0];
    if (choice?.finish_reason === "length") return { result: "output cap", ms: Date.now() - start };
    let draft;
    try {
      draft = parseListingDraft(choice?.message?.content ?? "");
    } catch {
      return { result: "invalid draft JSON", ms: Date.now() - start };
    }
    const text = `${draft.title ?? ""}\n${draft.description ?? ""}`;
    return {
      result:
        draft.title && fixture.required.test(text) && !fixture.forbidden.test(text)
          ? "pass"
          : "review",
      ms: Date.now() - start,
    };
  } catch (error) {
    return {
      result: error.name === "TimeoutError" ? "timeout" : "network/response error",
      ms: Date.now() - start,
    };
  }
}

function report(summary, level = "notice") {
  if (process.env.GITHUB_ACTIONS === "true") {
    console.log(`::${level} file=scripts/smoke-free-listing-ai.mjs,line=1::${summary}`);
  } else console.log(summary);
}

const rows = [];
try {
  const response = await fetch(`${kiloBase}/models`, {
    redirect: options.redirect,
    signal: options.signal(),
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const { data } = await response.json();
  const free = data.filter(
    (entry) =>
      entry.isFree === true &&
      /^[a-z0-9/_\-.]+:free$/i.test(entry.id) &&
      entry.architecture?.input_modalities?.includes("text") &&
      entry.pricing?.prompt === "0" &&
      entry.pricing?.completion === "0",
  );
  // Test compact or low-latency candidates before large reasoning models. A
  // currently listed candidate is still not approved for Bizz production.
  free.sort(
    (a, b) =>
      Number(!/flash|lightning|mini|nano/i.test(a.id)) -
      Number(!/flash|lightning|mini|nano/i.test(b.id)),
  );
  if (!free.length) report("Kilo catalogue has no eligible explicit free text model.", "warning");
  for (const { id } of free.slice(0, 2)) {
    const results = [];
    for (const fixture of fixtures) results.push(await check(kiloBase, id, fixture));
    rows.push({ provider: "Kilo", model: id, results });
  }
} catch {
  report("Kilo catalogue unavailable; no Kilo completion sent.", "warning");
}
// One request, below OVH's documented two requests/minute/model/IP limit.
rows.push({
  provider: "OVH",
  model: "gpt-oss-120b",
  results: [await check(ovhBase, "gpt-oss-120b", fixtures[1])],
});
for (const { provider, model, results } of rows) {
  report(
    `${provider} ${model}: ${results.map(({ result, ms }) => `${result} (${ms} ms)`).join("; ")}`,
  );
}
const eligible = rows
  .filter((row) => row.results.every(({ result }) => result === "pass"))
  .sort(
    (a, b) =>
      a.results.reduce((sum, item) => sum + item.ms, 0) / a.results.length -
      b.results.reduce((sum, item) => sum + item.ms, 0) / b.results.length,
  );
console.log(
  "Synthetic fixture passes (not production approval):",
  eligible.map(({ provider, model }) => `${provider} ${model}`).join(", ") || "none",
);
if (!eligible.length) {
  report("No provider passed the synthetic fixtures; keep the pilot disabled.", "warning");
  if (process.env.GITHUB_ACTIONS !== "true") process.exitCode = 1;
}
