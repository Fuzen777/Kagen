export const LAST_OAUTH_STATE_KEY = "kagen-last-oauth-state";

type OAuthStorage = Pick<Storage, "getItem" | "setItem">;

export interface OAuthLinkSource {
  getCurrent: () => Promise<string[] | null>;
  onOpenUrl: (handler: (urls: string[]) => void) => Promise<() => void>;
}

export interface SignInFailure {
  title: string;
  message: string;
  interrupted: boolean;
}

function readOAuthState(url: string): string | null {
  try {
    return new URL(url).searchParams.get("state");
  } catch {
    return null;
  }
}

/**
 * Returns a function that is true only the first time it sees a sign-in link.
 * Android keeps handing back the last link, even after a restart, so the last link's `state`
 * is also remembered on the device. The link itself is never stored: it holds the sign-in code.
 */
export function createOAuthLinkClaimer(storage?: OAuthStorage): (url: string) => boolean {
  const claimedUrls = new Set<string>();
  return (url) => {
    if (claimedUrls.has(url)) return false;
    claimedUrls.add(url);
    const state = readOAuthState(url);
    if (!state) return true;
    try {
      if (storage?.getItem(LAST_OAUTH_STATE_KEY) === state) return false;
      storage?.setItem(LAST_OAUTH_STATE_KEY, state);
    } catch {
      // Without storage, links are still handled once per run.
    }
    return true;
  };
}

/** Passes each new sign-in link to `onCallbackUrl` once, however often the app subscribes. */
export async function subscribeToOAuthLinks(
  source: OAuthLinkSource,
  claimLink: (url: string) => boolean,
  onCallbackUrl: (url: string) => void,
): Promise<() => void> {
  const dispatch = (urls: string[] | null | undefined) => {
    for (const url of urls ?? []) {
      if (url.includes("/oauth2redirect") && claimLink(url)) onCallbackUrl(url);
    }
  };

  // Listen before reading the current link, so one arriving in between isn't missed.
  const unlisten = await source.onOpenUrl(dispatch);
  try {
    dispatch(await source.getCurrent());
  } catch {
    // Desktop startup does not use deep-link intents.
  }
  return unlisten;
}

/**
 * Describes a failed sign-in. The app has no pending sign-in when Android closed it during the
 * browser step, or when the link opened Kagen instead of Kagen Dev (or the reverse).
 */
export function describeSignInFailure(error: unknown): SignInFailure {
  const message = String(error);
  // Matches the error returned by `complete_android_oauth`.
  if (message.includes("No pending Android sign-in session")) {
    return {
      title: "Sign-In Interrupted",
      message: "Try again, or return to the app where you started signing in.",
      interrupted: true,
    };
  }
  return { title: "Google Sign-In Failed", message, interrupted: false };
}
