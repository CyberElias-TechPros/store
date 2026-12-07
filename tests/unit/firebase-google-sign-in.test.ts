import { expect, it, vi } from "vitest";
import { signInWithGoogle } from "../../app/lib/firebase-client";

const { initializeApp, signInWithPopup } = vi.hoisted(() => ({
  initializeApp: vi.fn(),
  signInWithPopup: vi.fn(),
}));

vi.mock("firebase/app", () => ({ getApps: () => [], initializeApp }));
vi.mock("firebase/auth", () => ({
  GoogleAuthProvider: class {
    setCustomParameters() {}
  },
  getAuth: () => ({}),
  signInWithPopup,
}));

it("returns an error when SDK setup fails and retries setup on the next click", async () => {
  const config = { apiKey: "test-key", projectId: "test", authDomain: "test.firebaseapp.com" };
  initializeApp.mockImplementationOnce(() => {
    throw new Error("Firebase initialization failed");
  });
  signInWithPopup.mockRejectedValueOnce({ code: "auth/popup-blocked" });

  await expect(signInWithGoogle(config)).resolves.toMatchObject({
    ok: false,
    code: "GOOGLE_FAILED",
  });
  expect(signInWithPopup).not.toHaveBeenCalled();
  await expect(signInWithGoogle(config)).resolves.toMatchObject({
    ok: false,
    code: "POPUP_BLOCKED",
  });
  expect(initializeApp).toHaveBeenCalledTimes(2);
});
