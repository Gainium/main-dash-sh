/**
 * Cloudflare Turnstile for the logged-out requests that send email
 * (sign-in / sign-up link, password reset). The server checks the token
 * before it sends anything, so a script calling the API directly is refused.
 *
 * Invisible for almost everyone: the widget runs in `execute` mode with
 * `interaction-only` appearance and only shows a small box when Cloudflare
 * needs an interaction. Cloud build only; self-hosted has no site key, sends
 * no token, and its server does not ask for one.
 */
import { IS_CLOUD } from "@/config/mode";

// Public site key (also served on gainium.io's contact form); overridable.
const CLOUD_SITE_KEY = "0x4AAAAAAErBhJeM2Co_1Gbk";
// Dev builds (npm run dev, local e2e) skip the check unless a key is set on
// purpose, e.g. Cloudflare's always-pass test key 1x00000000000000000000AA.
export const TURNSTILE_SITE_KEY: string =
  (import.meta.env["VITE_TURNSTILE_SITE_KEY"] as string | undefined) ||
  (IS_CLOUD && import.meta.env.PROD ? CLOUD_SITE_KEY : "");

/** Must match TURNSTILE_ACTION on the server. */
const ACTION = "auth";
const SCRIPT_SRC =
  "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
const CONTAINER_ID = "gainium-auth-turnstile";
const TOKEN_TIMEOUT_MS = 120_000;

interface TurnstileApi {
  render: (el: HTMLElement, opts: Record<string, unknown>) => string;
  execute: (widgetId: string) => void;
  remove: (widgetId: string) => void;
}

declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

let scriptPromise: Promise<TurnstileApi> | null = null;

function loadTurnstile(): Promise<TurnstileApi> {
  if (window.turnstile) return Promise.resolve(window.turnstile);
  if (scriptPromise) return scriptPromise;
  scriptPromise = new Promise<TurnstileApi>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = SCRIPT_SRC;
    script.async = true;
    script.onload = () =>
      window.turnstile
        ? resolve(window.turnstile)
        : reject(new Error("Turnstile did not initialise"));
    script.onerror = () => reject(new Error("Turnstile failed to load"));
    document.head.appendChild(script);
  }).catch((err) => {
    scriptPromise = null;
    throw err;
  });
  return scriptPromise;
}

function container(): HTMLElement {
  let el = document.getElementById(CONTAINER_ID);
  if (!el) {
    el = document.createElement("div");
    el.id = CONTAINER_ID;
    // Empty (0×0) unless Cloudflare asks for an interaction.
    Object.assign(el.style, {
      position: "fixed",
      left: "50%",
      bottom: "1.5rem",
      transform: "translateX(-50%)",
      zIndex: "2147483000",
    });
    document.body.appendChild(el);
  }
  return el;
}

/**
 * One single-use token for an auth request, or undefined when Turnstile is
 * not configured (self-hosted). Throws if a token could not be obtained; the
 * caller shows the error.
 */
export async function getAuthCaptchaToken(): Promise<string | undefined> {
  if (!TURNSTILE_SITE_KEY || typeof window === "undefined") return undefined;
  const turnstile = await loadTurnstile();
  return new Promise<string>((resolve, reject) => {
    let widgetId = "";
    const done = (fn: () => void) => {
      clearTimeout(timer);
      try {
        if (widgetId) turnstile.remove(widgetId);
      } catch {
        // already gone
      }
      fn();
    };
    const timer = setTimeout(
      () =>
        done(() => reject(new Error("Security check timed out. Try again."))),
      TOKEN_TIMEOUT_MS,
    );
    widgetId = turnstile.render(container(), {
      sitekey: TURNSTILE_SITE_KEY,
      action: ACTION,
      execution: "execute",
      appearance: "interaction-only",
      callback: (token: string) => done(() => resolve(token)),
      "error-callback": () =>
        done(() =>
          reject(
            new Error("Security check failed. Refresh the page and try again."),
          ),
        ),
    });
    turnstile.execute(widgetId);
  });
}
