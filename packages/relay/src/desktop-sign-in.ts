import { randomBytes } from "node:crypto";
import { challengeOf, safeEqual, sha256 } from "./crypto.js";
import type { RelayStore, UserDoc } from "./store.js";

/** Long enough for the browser to hand the code to the app, which trades it at once. */
export const SIGN_IN_CODE_TTL_MS = 60_000;

/**
 * Signing in the desktop app from the system's browser. The browser only carries a code to the app: it works once, for a minute, and only
 * for who holds the verifier behind the challenge, which never left the app. Only its hash is stored.
 */
export class DesktopCodes {
  constructor(private readonly store: RelayStore, private readonly now: () => number = Date.now) {}

  /** The person said yes: a code for the app that showed this challenge. */
  async issue(userId: string, challenge: string): Promise<string> {
    const code = randomBytes(32).toString("base64url");
    await this.store.createSignInCode({ hash: sha256(code), userId, challenge, expiresAt: this.now() + SIGN_IN_CODE_TTL_MS });
    return code;
  }

  /** Who the code signs in. It is spent by the first try, right or wrong. */
  async redeem(code: string, verifier: string): Promise<UserDoc | undefined> {
    const taken = await this.store.takeSignInCode(sha256(code));
    if (!taken || taken.expiresAt <= this.now() || !safeEqual(taken.challenge, challengeOf(verifier))) return undefined;
    return this.store.user(taken.userId);
  }
}
