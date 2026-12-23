import { readdirSync, readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { deployedRevision } from "~/lib/build-info";
import { sharingRoundTrips, tursoD1 } from "../../workers/turso";
import { answerPipeline, type PipelineRequest } from "../helpers/turso-pipeline";
// @ts-expect-error -- plain JavaScript shared with the workflow
import { pickSecrets, WORKER_SECRETS } from "../../scripts/production-secrets.mjs";

/**
 * Against a stand-in for Turso's endpoint over real SQLite. The adapter was also
 * run against the protocol's reference server (github.com/libsql/hrana-test-server).
 */
describe("the D1 interface over Turso's HTTP API", () => {
  let turso: DatabaseSync;
  let sent: PipelineRequest[] = [];
  const db = tursoD1("libsql://bizz-test.turso.io/", "token");

  beforeAll(() => {
    turso = new DatabaseSync(":memory:");
    turso.exec("CREATE TABLE t (id TEXT PRIMARY KEY, n REAL)");
  });
  afterAll(() => turso.close());
  beforeEach(() => {
    turso.exec("DELETE FROM t");
    sent = [];
    vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
      expect(url).toBe("https://bizz-test.turso.io/v2/pipeline");
      const { requests } = JSON.parse(String(init.body)) as { requests: PipelineRequest[] };
      sent.push(...requests);
      return answerPipeline(turso, requests);
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  const insert = (id: string, n: unknown = null) =>
    db.prepare("INSERT INTO t VALUES (?, ?)").bind(id, n);
  const ids = async () =>
    (await db.prepare("SELECT id FROM t ORDER BY id").raw<[string]>()).map(([id]) => id);

  it("answers the way D1 does", async () => {
    expect((await insert("a", 1.5).run()).meta.changes).toBe(1);
    await insert("b", true).run();
    await insert("c", undefined).run();
    expect((await db.prepare("SELECT * FROM t ORDER BY id").all()).results).toEqual([
      { id: "a", n: 1.5 },
      { id: "b", n: 1 },
      { id: "c", n: null },
    ]);
    expect(await db.prepare("SELECT n FROM t WHERE id = ?").bind("a").first("n")).toBe(1.5);
    expect(await db.prepare("SELECT n FROM t WHERE id = ?").bind("z").first()).toBeNull();
    await expect(db.prepare("SELECT * FROM nope").all()).rejects.toThrow(/nope/);
  });

  it("commits a batch in one round trip", async () => {
    const results = await db.batch([insert("a"), insert("b"), db.prepare("UPDATE t SET n = 2")]);
    expect(results.map((result) => result.meta.changes)).toEqual([1, 1, 2]);
    expect(sent.map((request) => request.type)).toEqual(["batch", "close"]);
    expect(await ids()).toEqual(["a", "b"]);
  });

  it("keeps nothing from a batch that fails, and says why", async () => {
    await insert("a").run();
    await expect(db.batch([insert("b"), insert("a"), insert("c")])).rejects.toThrow(/UNIQUE/);
    expect(await ids()).toEqual(["a"]);
    // The connection is usable again, so the transaction really closed.
    await db.batch([insert("d")]);
    expect(await ids()).toEqual(["a", "d"]);
  });
});

describe("sharing round trips", () => {
  let turso: DatabaseSync;
  let trips: string[][] = [];
  const db = tursoD1("libsql://bizz-test.turso.io/", "token");
  const value = (n: number) => db.prepare("SELECT ? AS n").bind(n).first("n");

  beforeAll(() => {
    turso = new DatabaseSync(":memory:");
  });
  afterAll(() => turso.close());
  beforeEach(() => {
    trips = [];
    vi.stubGlobal("fetch", async (_url: string, init: RequestInit) => {
      const { requests } = JSON.parse(String(init.body)) as { requests: PipelineRequest[] };
      trips.push(requests.map((request) => request.type));
      return answerPipeline(turso, requests);
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  it("sends what is asked together in one trip, and gives each its own answer", async () => {
    const answers = await sharingRoundTrips(async () => {
      const together = await Promise.all([value(1), value(2), value(3)]);
      return [...together, await value(4)];
    });
    expect(answers).toEqual([1, 2, 3, 4]);
    expect(trips).toEqual([
      ["execute", "execute", "execute", "close"],
      ["execute", "close"],
    ]);
  });

  it("fails only the statement that was wrong", async () => {
    const [bad, good] = await sharingRoundTrips(() =>
      Promise.allSettled([db.prepare("SELECT * FROM nope").all(), value(2)]),
    );
    expect(bad.status).toBe("rejected");
    expect(good).toEqual({ status: "fulfilled", value: 2 });
  });

  it("never puts two visitors in one trip", async () => {
    await Promise.all([sharingRoundTrips(() => value(1)), sharingRoundTrips(() => value(2))]);
    expect(trips).toHaveLength(2);
  });

  it("fails everyone waiting when Turso cannot be reached", async () => {
    vi.stubGlobal("fetch", async () => new Response("", { status: 502 }));
    const results = await sharingRoundTrips(() => Promise.allSettled([value(1), value(2)]));
    expect(results.map((result) => result.status)).toEqual(["rejected", "rejected"]);
  });
});

describe("the production Worker's settings", () => {
  const toml = readFileSync("wrangler.production.toml", "utf8");

  it("carries every setting the Vercel build passes to the app", () => {
    const shim = readFileSync("server/env.ts", "utf8");
    const forwarded = [...shim.matchAll(/(?:scoped|secret)\("([A-Z0-9_]+)"\)/g)].map((m) => m[1]!);
    expect(forwarded.length).toBeGreaterThan(30);
    // The first admin is a development shortcut that production ignores.
    const missing = forwarded.filter(
      (name) =>
        name !== "ADMIN_EMAIL" &&
        !WORKER_SECRETS.includes(name) &&
        !new RegExp(`^${name} = `, "m").test(toml),
    );
    expect(missing).toEqual([]);
    expect(WORKER_SECRETS).toContain("PAYSTACK_SECRET_KEY");
  });

  it("never names a setting both as a public value and as a secret", () => {
    const vars = [...toml.matchAll(/^([A-Z0-9_]+) = /gm)].map((m) => m[1]!);
    expect(vars.filter((name) => WORKER_SECRETS.includes(name))).toEqual([]);
  });

  it("is given its secrets by name, never the whole repository's", () => {
    const folder = ".github/workflows";
    for (const file of readdirSync(folder)) {
      const text = readFileSync(`${folder}/${file}`, "utf8");
      expect(text, file).not.toMatch(/toJSON\(\s*secrets\s*\)/i);
    }
    const workflow = readFileSync(`${folder}/production-worker.yml`, "utf8");
    const step = workflow.split("- name: ").find((part) => part.startsWith("Collect"))!;
    const named = [...step.matchAll(/^ +([A-Z0-9_]+): \$\{\{ secrets\.\1 \}\}$/gm)].map(
      (m) => m[1]!,
    );
    const deployOnly = ["CLOUDFLARE_API_TOKEN", "CLOUDFLARE_ACCOUNT_ID", "R2_BUCKET_NAME"];
    expect(named.sort()).toEqual([...WORKER_SECRETS, ...deployOnly].sort());
  });

  it("sends only the Worker's own secrets, and stops without the database", () => {
    const core = {
      TURSO_DATABASE_URL: "libsql://x",
      TURSO_AUTH_TOKEN: "t",
      TOKEN_SIGNING_KEY: "k",
    };
    const { secrets, errors, warnings } = pickSecrets({
      ...core,
      CLOUDFLARE_API_TOKEN: "never",
      GITHUB_TOKEN: "never",
      BREVO_API_KEY: "b",
      TURNSTILE_SITE_KEY: "only half",
      EMAIL_FROM: " ",
    });
    expect(secrets).toEqual({ ...core, BREVO_API_KEY: "b", TURNSTILE_SITE_KEY: "only half" });
    expect(errors).toEqual([]);
    expect(warnings.join()).not.toContain("sign in by email");
    expect(warnings.join()).toContain("TURNSTILE_SITE_KEY + TURNSTILE_SECRET_KEY");
    expect(pickSecrets({}).errors.join()).toContain("TURSO_DATABASE_URL");
  });

  it("reports the release it was built from", () => {
    expect(deployedRevision({ RELEASE_SHA: "abcdef1234567" })).toBe("abcdef1");
  });
});
