import { describe, expect, it } from "vitest";
import { base64, buildMessage } from "~/modules/auth/smtp";

describe("SMTP message builder", () => {
  it("includes required RFC headers", () => {
    const msg = buildMessage({
      from: "me@gmail.com",
      to: "vendor@example.com",
      subject: "Your sign-in link",
      text: "Hello!\n\nhttps://example.com/auth/verify?token=abc",
    });
    expect(msg).toContain("From: <me@gmail.com>");
    expect(msg).toContain("To: <vendor@example.com>");
    expect(msg).toContain("Subject: Your sign-in link");
    expect(msg).toContain('Content-Type: text/plain; charset="utf-8"');
    expect(msg).toContain("\r\n\r\n"); // header/body separator
    expect(msg).toContain("https://example.com/auth/verify?token=abc");
  });

  it("dot-stuffs body lines starting with a period", () => {
    const msg = buildMessage({
      from: "a@b.c",
      to: "d@e.f",
      subject: "s",
      text: ".hidden\nnormal",
    });
    expect(msg).toContain("\r\n..hidden\r\nnormal");
    expect(msg).not.toContain("\r\n.hidden");
  });

  it("encodes credentials as base64 for AUTH LOGIN", () => {
    expect(base64("user@gmail.com")).toBe("dXNlckBnbWFpbC5jb20=");
    expect(base64("secret")).toBe("c2VjcmV0");
  });
});
