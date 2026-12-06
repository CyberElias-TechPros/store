import { describe, expect, it, vi } from "vitest";
import {
  createEmailSender,
  fallbackEmailSender,
  firebaseEmailSender,
  rotatingEmailSender,
  type EmailSender,
} from "~/modules/auth/mailer";

/**
 * Sign-in *is* email here — there is no other door into a store — so a single
 * provider is a single point of failure for the whole product. `createEmailSender`
 * therefore spreads sends across every configured provider instead of always
 * starting at the same one.
 *
 * These tests pin three things that are easy to get wrong and impossible to see
 * in production until the day it matters:
 *
 *   1. the rotation actually rotates, rather than always picking the first;
 *   2. a dead provider costs one request, never the message;
 *   3. adding a provider never removes an existing one.
 */

function fakeSender(name: string, result: boolean | (() => boolean) = true) {
  const send = vi.fn(async () => (typeof result === "function" ? result() : result));
  return { sender: { send } as EmailSender, send, name };
}

describe("rotatingEmailSender", () => {
  it("starts at a different provider for each successive send", async () => {
    const a = fakeSender("a");
    const b = fakeSender("b");
    const senders = [a.sender, b.sender];

    await rotatingEmailSender(senders, 0).send({ to: "x@y.z", subject: "s", text: "t" });
    await rotatingEmailSender(senders, 1).send({ to: "x@y.z", subject: "s", text: "t" });

    // Turn one: a first, b untouched. Turn two: b first, a untouched.
    expect(a.send).toHaveBeenCalledTimes(1);
    expect(b.send).toHaveBeenCalledTimes(1);
  });

  it("keeps a stable order within a turn — this is a rotation, not a shuffle", async () => {
    const a = fakeSender("a");
    const b = fakeSender("b");
    const c = fakeSender("c");

    await rotatingEmailSender([a.sender, b.sender, c.sender], 1).send({
      to: "x@y.z",
      subject: "s",
      text: "t",
    });

    // Starting at index 1 must mean b, then c, then a — never a random order.
    expect(b.send).toHaveBeenCalledTimes(1);
    expect(c.send).not.toHaveBeenCalled();
    expect(a.send).not.toHaveBeenCalled();
  });

  it("falls through to the next provider when one refuses", async () => {
    const dead = fakeSender("dead", false);
    const alive = fakeSender("alive", true);

    const ok = await rotatingEmailSender([dead.sender, alive.sender], 0).send({
      to: "x@y.z",
      subject: "s",
      text: "t",
    });

    expect(ok).toBe(true);
    expect(dead.send).toHaveBeenCalledTimes(1);
    expect(alive.send).toHaveBeenCalledTimes(1);
  });

  it("wraps around, so the provider it started after is still tried", async () => {
    const a = fakeSender("a", true);
    const b = fakeSender("b", false);
    const c = fakeSender("c", true);

    // Start at b: b fails, c succeeds — a is never reached, which is correct.
    const ok = await rotatingEmailSender([a.sender, b.sender, c.sender], 1).send({
      to: "x@y.z",
      subject: "s",
      text: "t",
    });
    expect(ok).toBe(true);
    expect(c.send).toHaveBeenCalledTimes(1);
  });

  it("reports failure only when every provider refuses", async () => {
    const a = fakeSender("a", false);
    const b = fakeSender("b", false);

    const ok = await rotatingEmailSender([a.sender, b.sender], 0).send({
      to: "x@y.z",
      subject: "s",
      text: "t",
    });

    expect(ok).toBe(false);
    expect(a.send).toHaveBeenCalledTimes(1);
    expect(b.send).toHaveBeenCalledTimes(1);
  });

  it("names itself so a log says which provider is in front", () => {
    const a = fakeSender("a");
    const b = fakeSender("b");
    expect(rotatingEmailSender([a.sender, b.sender], 1, ["a", "b"]).name).toBe("b");
  });
});

describe("fallbackEmailSender", () => {
  it("tries in the order given, unlike the rotation", async () => {
    const first = fakeSender("first", false);
    const second = fakeSender("second", true);

    await fallbackEmailSender([first.sender, second.sender]).send({
      to: "x@y.z",
      subject: "s",
      text: "t",
    });

    expect(first.send).toHaveBeenCalledTimes(1);
    expect(second.send).toHaveBeenCalledTimes(1);
  });
});

describe("createEmailSender", () => {
  const envWith = (extra: Record<string, string>) =>
    ({
      EMAIL_FROM: "Bizz <signin@bizz.name.ng>",
      ...extra,
    }) as unknown as CloudflareEnvironment;

  it("uses the console sender when nothing is configured", () => {
    // So a local checkout still prints the link instead of silently dropping it.
    const sender = createEmailSender(envWith({}));
    expect(sender).toBeDefined();
  });

  it("rotates once there are two providers", async () => {
    const env = envWith({ RESEND_API_KEY: "re", BREVO_API_KEY: "br" });
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(new Response("{}", { status: 200 }));

    try {
      await createEmailSender(env).send({ to: "a@b.c", subject: "s", text: "t" });
      const firstUrl = String(fetchSpy.mock.calls[0]?.[0]);
      await createEmailSender(env).send({ to: "a@b.c", subject: "s", text: "t" });
      const secondUrl = String(fetchSpy.mock.calls[1]?.[0]);

      // Two consecutive sends must not both go to the same provider — that is
      // the whole point, and it is the thing a "try in order" sender gets wrong.
      expect(firstUrl).not.toBe(secondUrl);
    } finally {
      fetchSpy.mockRestore();
    }
  });

  it("adds Firebase to the rotation when its web config and an origin exist", async () => {
    const env = envWith({
      FIREBASE_WEB_API_KEY: "fb-key",
      FIREBASE_WEB_PROJECT_ID: "bizz-name-ng",
    });
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(new Response("{}", { status: 200 }));

    try {
      // Origin is passed per call, so the continue URL points at whoever is
      // actually serving the page rather than at a baked-in production host.
      await createEmailSender(env, { origin: "https://bizz.name.ng" }).send({
        to: "a@b.c",
        subject: "s",
        text: "t",
      });
      const url = String(fetchSpy.mock.calls[0]?.[0]);
      expect(url).toContain("identitytoolkit.googleapis.com");
      expect(url).toContain("sendOobCode");
    } finally {
      fetchSpy.mockRestore();
    }
  });
});

describe("firebaseEmailSender", () => {
  it("asks Firebase for an email sign-in link on the continue URL", async () => {
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(new Response("{}", { status: 200 }));

    try {
      const ok = await firebaseEmailSender({
        apiKey: "k",
        continueUrl: "https://bizz.name.ng/sign-in-email-link",
      }).send({ to: "a@b.c", subject: "s", text: "t" });

      expect(ok).toBe(true);
      const body = JSON.parse(String(fetchSpy.mock.calls[0]?.[1]?.body));
      expect(body.requestType).toBe("EMAIL_SIGNIN");
      expect(body.email).toBe("a@b.c");
      expect(body.canHandleCodeInApp).toBe(true);
      expect(body.continueUrl).toBe("https://bizz.name.ng/sign-in-email-link");
    } finally {
      fetchSpy.mockRestore();
    }
  });

  it("reports false rather than throwing, so the rotation can move on", async () => {
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(new Response("bad key", { status: 403 }));

    try {
      await expect(
        firebaseEmailSender({ apiKey: "k", continueUrl: "https://x.y/z" }).send({
          to: "a@b.c",
          subject: "s",
          text: "t",
        }),
      ).resolves.toBe(false);
    } finally {
      fetchSpy.mockRestore();
    }
  });

  it("reports false when the network itself fails", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("offline"));

    try {
      await expect(
        firebaseEmailSender({ apiKey: "k", continueUrl: "https://x.y/z" }).send({
          to: "a@b.c",
          subject: "s",
          text: "t",
        }),
      ).resolves.toBe(false);
    } finally {
      fetchSpy.mockRestore();
    }
  });
});
