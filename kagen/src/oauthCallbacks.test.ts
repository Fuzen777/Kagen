import { describe, expect, it } from "vitest";
import {
  createOAuthLinkClaimer,
  describeSignInFailure,
  LAST_OAUTH_STATE_KEY,
  subscribeToOAuthLinks,
} from "./oauthCallbacks.ts";

const FIRST_LINK = "com.googleusercontent.apps.1-a:/oauth2redirect?state=first&code=code-1";
const SECOND_LINK = "com.googleusercontent.apps.1-a:/oauth2redirect?state=second&code=code-2";

function createMemoryStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => {
      map.set(key, value);
    },
  };
}

/** Like the Android plugin: keeps returning the last link after it was handled. */
function createLinkSource(initialLink: string | null = null) {
  let currentLink = initialLink;
  const handlers = new Set<(urls: string[]) => void>();
  return {
    getCurrent: async () => (currentLink ? [currentLink] : null),
    onOpenUrl: async (handler: (urls: string[]) => void) => {
      handlers.add(handler);
      return () => {
        handlers.delete(handler);
      };
    },
    open: (url: string) => {
      currentLink = url;
      for (const handler of [...handlers]) handler([url]);
    },
  };
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

describe("oauthCallbacks", () => {
  it.each([null, "Token exchange failed"])(
    "makes one attempt and one notification per link when notifying resubscribes (error: %s)",
    async (failure) => {
      const source = createLinkSource();
      const claimLink = createOAuthLinkClaimer(createMemoryStorage());
      const attempts: string[] = [];
      const notifications: string[] = [];
      let unlisten: () => void = () => {};

      const subscribe = async () => {
        unlisten = await subscribeToOAuthLinks(source, claimLink, (url) => {
          attempts.push(url);
          notifications.push(failure ? describeSignInFailure(failure).title : "Signed In");
          // The original bug: each notification restarted the subscription.
          if (notifications.length < 10) {
            unlisten();
            void subscribe();
          }
        });
      };

      await subscribe();
      source.open(FIRST_LINK);
      await settle();
      expect(attempts).toEqual([FIRST_LINK]);
      expect(notifications).toHaveLength(1);

      source.open(SECOND_LINK);
      await settle();
      expect(attempts).toEqual([FIRST_LINK, SECOND_LINK]);
      expect(notifications).toHaveLength(2);
    },
  );

  it("handles a link that started the app, but not again after a restart", async () => {
    const storage = createMemoryStorage();
    const attempts: string[] = [];
    for (let run = 0; run < 2; run += 1) {
      await subscribeToOAuthLinks(
        createLinkSource(FIRST_LINK),
        createOAuthLinkClaimer(storage),
        (url) => attempts.push(url),
      );
    }
    expect(attempts).toEqual([FIRST_LINK]);
    expect(storage.getItem(LAST_OAUTH_STATE_KEY)).toBe("first");
  });

  it("ignores links that aren't sign-in links", async () => {
    const attempts: string[] = [];
    const source = createLinkSource("com.example:/other?state=a");
    await subscribeToOAuthLinks(source, createOAuthLinkClaimer(), (url) => attempts.push(url));
    expect(attempts).toEqual([]);
  });

  it("tells an interrupted sign-in from other failures", () => {
    expect(
      describeSignInFailure(
        "No pending Android sign-in session. Start sign-in from Kagen first.",
      ),
    ).toMatchObject({ title: "Sign-In Interrupted", interrupted: true });
    expect(describeSignInFailure("OAuth provider returned an error: access_denied")).toEqual({
      title: "Google Sign-In Failed",
      message: "OAuth provider returned an error: access_denied",
      interrupted: false,
    });
  });
});
