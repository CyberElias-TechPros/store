import { describe, expect, it } from "vitest";
import { buildMessage, sendGmail } from "~/modules/auth/smtp";

describe("Gmail SMTP sign-in email", () => {
  const link = "https://bizz.name.ng/verify/app?token=bizz-one-time-token";
  const message = {
    from: "sender@gmail.com",
    to: "buyer@example.test",
    subject: "Sign in to Bizz",
    text: `Open this link:\n${link}\n.`,
  };

  it("keeps the direct link even when the From address is not on bizz.name.ng", () => {
    expect(buildMessage(message)).toContain(`\r\n${link}\r\n..`);
    expect(buildMessage(message)).toContain("From: <sender@gmail.com>");
  });

  it("rejects malformed SMTP envelope addresses before connecting", async () => {
    await expect(
      sendGmail({
        ...message,
        from: "sender@gmail.com\r\nRCPT TO:<other@example.test>",
        user: "sender@gmail.com",
        pass: "test-pass",
      }),
    ).rejects.toThrow("Invalid SMTP address");
  });
});
