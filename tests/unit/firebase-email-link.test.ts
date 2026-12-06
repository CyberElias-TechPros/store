import { describe, expect, it } from "vitest";
import { EMAIL_LINK_CONTINUE_PATH, EMAIL_FOR_SIGN_IN_KEY } from "../../app/lib/firebase-client";

/**
 * These are the two things that broke emailed sign-in in production, pinned so
 * they cannot come back quietly.
 */
describe("email link contract", () => {
  it("the continue path is the route that completes the exchange", () => {
    // The link Firebase mails must land on the page that calls
    // `completeEmailLinkSignIn`; anything else leaves the oobCode unspent.
    expect(EMAIL_LINK_CONTINUE_PATH).toBe("/sign-in-email-link");
  });

  it("remembers the address under Firebase's documented key", () => {
    // Firebase's docs specify this key. Changing it means a link opened in the
    // same browser is treated as "opened elsewhere" and asks for the address.
    expect(EMAIL_FOR_SIGN_IN_KEY).toBe("emailForSignIn");
  });
});
