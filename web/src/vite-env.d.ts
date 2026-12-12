/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Absolute server origin, or empty/undefined for same-origin via the dev proxy. */
  readonly VITE_SERVER_URL?: string;
  /**
   * Origin the art (`/assets`, `/gamestage`, `/templates`) is fetched from, e.g.
   * `https://cdn.bymrevamped.com`; empty/undefined for the page's own origin
   * (`artUrl.ts`).
   */
  readonly VITE_ART_URL?: string;
  /** Client build string used as the `:apiVersion` path segment. */
  readonly VITE_API_VERSION?: string;
  /**
   * Cloudflare Turnstile site key for the sign-up form's bot check, or empty for
   * none. Exposed without the VITE_ prefix by `envPrefix` in vite.config.ts.
   */
  readonly TURNSTILE_SITE_KEY?: string;
  /**
   * Cloudflare Turnstile site key of the invisible widget the game runs while
   * it is open (record only, `game/presence/playTurnstile.ts`), or empty for none.
   */
  readonly VITE_TURNSTILE_INVISIBLE_SITE_KEY?: string;
  /** Where the sign-up form's Terms link goes. */
  readonly VITE_TERMS_URL?: string;
  /** Where the sign-up form's Privacy Policy link goes. */
  readonly VITE_PRIVACY_URL?: string;
  /** "1" in the layout check's own build: installs its window openers (web/e2e/layout). */
  readonly VITE_LAYOUT_CHECK?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
