import { trialButton, vanillaMr3Enabled } from "./VanillaMr3Scene";
import {
  fetchSignUpOptions,
  login,
  loginWithToken,
  logout,
  pauseSession,
  register,
  requestPasswordReset,
  resetPassword,
  restoreStoredSession,
} from "@/api/auth";
import { fetchMaintenance, maintenanceRefusal, type MaintenanceNotice, type MaintenanceRefusal } from "@/api/maintenance";
import { maintenanceBlock, onMaintenanceBlock, setMaintenanceBlock } from "@/app/maintenanceBlock";
import { MaintenanceCard } from "@/ui/MaintenanceCard";
import { ApiError, get, NetworkError } from "@/api/http";
import { unlockInbox } from "@/game/achievements/unlockInbox";
import { clearTestHistory } from "@/game/baiter/testHistory";
import { worldChat } from "@/game/chat/chatSession";
import { banRefusal, showRefusal } from "@/api/moderation";
import { takeSignInNotice } from "@/app/signInNotice";
import { CREDITS_URL, DISCORD_URL, PATREON_URL, PRIVACY_URL, TERMS_URL, TURNSTILE_SITE_KEY } from "@/config";
import { openBugReport } from "@/ui/bugReport/BugReportDialog";
import { modalLayer } from "@/ui/events/WhatsNewDialog";
import { formatAmount } from "@/ui/format";
import { gameIcon } from "@/ui/gameIcon";
import { icon } from "@/ui/icons";
import { infoKey } from "@/ui/infoKey";
import { Panel } from "@/ui/Panel";
import type { Scene, SceneContext } from "../SceneManager";
import { SceneName } from "../sceneName";
import {
  BOT_CHECK_PENDING,
  SANDBOX_START_LABEL,
  SANDBOX_START_TITLE,
  SIGN_UP_FIELDS,
  SIGN_UP_HINTS,
  SIGN_UP_PLACEHOLDERS,
  describeSignUpFailure,
  isDefiniteProblem,
  signUpProblems,
  signUpRequest,
  type SignUpField,
  type SignUpValues,
} from "./signUp";
import { BotCheck } from "./turnstile";
import {
  FORGOT_INTRO,
  RESET_DONE,
  RESET_EXPIRED,
  clearResetLink,
  resetProblem,
  resetTokenFromLocation,
} from "./passwordReset";

interface FieldOptions {
  id: string;
  label: string;
  type: string;
  /** "nickname" is a standard autofill token that TypeScript's AutoFill type leaves out. */
  autocomplete: AutoFill | "nickname";
  /** The form field's name, when it should differ from the id. */
  name?: string;
  /** A line under the input, tied to it with aria-describedby. */
  hint?: string;
  /**
   * The rule in a few words inside the empty box (batch 9: the full rule
   * waits behind the label's "?" key, the line under the box shows only a
   * problem).
   */
  placeholder?: string;
  /** The label's "?" key shows the hint on a tap (`infoKey.ts`); the line under the box then shows only a problem. */
  hintKey?: boolean;
  /** The line under the box shows only a problem, with no key (its rule is the label's own words). */
  tucked?: boolean;
}

interface Field {
  wrapper: HTMLElement;
  input: HTMLInputElement;
  hint: HTMLElement | null;
}

/** Builds a labelled input row. */
const field = (options: FieldOptions): Field => {
  const wrapper = document.createElement("div");
  wrapper.className = "field";

  const labelElement = document.createElement("label");
  labelElement.className = "field__label";
  labelElement.htmlFor = options.id;
  labelElement.textContent = options.label;

  const input = document.createElement("input");
  input.className = "field__input";
  input.id = options.id;
  input.name = options.name ?? options.id;
  input.type = options.type;
  input.setAttribute("autocomplete", options.autocomplete);
  input.required = true;

  if (options.placeholder) input.placeholder = options.placeholder;

  if (options.hintKey && options.hint !== undefined) {
    // The label and its "?" on one row; the key reads the rule, not the line
    // under the box (which turns into a problem as the player types).
    const rule = options.hint;
    const row = document.createElement("div");
    row.className = "field__label-row";
    row.append(labelElement, infoKey(() => rule, options.label));
    wrapper.append(row, input);
  } else wrapper.append(labelElement, input);

  let hint: HTMLElement | null = null;
  if (options.hint !== undefined) {
    hint = document.createElement("p");
    // With a "?" key the rule is not repeated under the box: the line shows
    // only a problem (kit-doors.css), and still describes the box to a
    // screen reader.
    hint.className = options.hintKey || options.tucked ? "field__hint field__hint--tucked" : "field__hint";
    hint.id = `${options.id}-hint`;
    hint.setAttribute("aria-live", "polite");
    hint.textContent = options.hint;
    input.setAttribute("aria-describedby", hint.id);
    wrapper.append(hint);
  }

  return { wrapper, input, hint };
};

/** A name or email field: no capitals, corrections or spell checking forced on it. */
const plainText = (input: HTMLInputElement): void => {
  input.autocapitalize = "none";
  input.spellcheck = false;
  input.setAttribute("autocorrect", "off");
};

const addPasswordToggle = (input: HTMLInputElement): void => {
  const control = document.createElement("div");
  control.className = "login-password";
  const toggle = document.createElement("button");
  toggle.type = "button";
  toggle.className = "btn btn--ghost login-password__toggle";
  toggle.setAttribute("aria-controls", input.id);

  const setVisible = (visible: boolean): void => {
    input.type = visible ? "text" : "password";
    const action = visible ? "Hide password" : "Show password";
    toggle.setAttribute("aria-label", action);
    toggle.title = action;
    toggle.replaceChildren(icon(visible ? "eyeOff" : "eye", 18));
  };
  setVisible(false);
  toggle.addEventListener("click", () => setVisible(input.type === "password"));
  input.before(control);
  control.append(input, toggle);
};

/** The line under the form that swaps between signing in and signing up. */
const switchRow = (question: string, action: string, onClick: () => void): HTMLElement => {
  const row = document.createElement("p");
  row.className = "login-form__switch";

  const button = document.createElement("button");
  button.type = "button";
  button.className = "btn btn--outline login-form__switch-button";
  button.textContent = action;
  button.addEventListener("click", onClick);

  if (question) {
    const words = document.createElement("span");
    words.textContent = question;
    row.append(words);
  }
  row.append(button);
  return row;
};

/**
 * The short "Have an account? Sign in" line at the top of the sign-up form, so
 * a player who pressed Create account by mistake sees the way back at once.
 */
const backToSignInLine = (onClick: () => void): HTMLElement => {
  const row = document.createElement("p");
  row.className = "login-form__have-account";

  const words = document.createElement("span");
  words.textContent = "Have an account?";

  const button = document.createElement("button");
  button.type = "button";
  button.className = "btn btn--ghost login-form__have-account-button";
  button.textContent = "Sign in";
  button.addEventListener("click", onClick);

  row.append(words, button);
  return row;
};

/** A link that opens in a new tab, so the half-filled form stays where it is. */
const newTabLink = (href: string, words: string, rel = "noopener"): HTMLAnchorElement => {
  const link = document.createElement("a");
  link.href = href;
  link.target = "_blank";
  link.rel = rel;
  link.textContent = words;
  return link;
};

/** The Terms, Privacy and age line under the Create account button (issue #213). */
const termsLine = (): HTMLElement => {
  const line = document.createElement("p");
  line.className = "login-form__terms";
  line.append(
    "By creating an account you agree to the ",
    newTabLink(TERMS_URL, "Terms"),
    " and ",
    newTabLink(PRIVACY_URL, "Privacy Policy"),
    " and confirm you are 16 or older.",
  );
  return line;
};

/**
 * The Terms, Privacy, Credits, Patreon, Discord and "Report a bug" links under the
 * sign-in panel. Signed out, the bug report asks for an email and runs the
 * Turnstile check when the build has a site key.
 */
const footerLinks = (turnstileSiteKey: string): HTMLElement => {
  const footer = document.createElement("p");
  footer.className = "login-footer";
  const report = document.createElement("button");
  report.type = "button";
  report.className = "login-footer__report";
  report.textContent = "Report a bug";
  report.addEventListener("click", () =>
    openBugReport({ container: modalLayer(), signedIn: false, turnstileSiteKey }),
  );
  footer.append(
    newTabLink(TERMS_URL, "Terms"),
    " · ",
    newTabLink(PRIVACY_URL, "Privacy Policy"),
    " · ",
    newTabLink(CREDITS_URL, "Credits"),
    " · ",
    // An outside site: no referrer, so it does not learn which page sent the player.
    newTabLink(PATREON_URL, "Support us on Patreon", "noopener noreferrer"),
    " · ",
    newTabLink(DISCORD_URL, "Discord", "noopener noreferrer"),
    " · ",
    report,
  );
  return footer;
};

/**
 * The dev-only "Start with the test yard" box (issue #217), unticked. It starts
 * hidden; the form shows it once the server says it offers the test yard.
 */
const sandboxStartBox = (): { row: HTMLLabelElement; input: HTMLInputElement } => {
  const row = document.createElement("label");
  row.className = "login-form__dev-option";
  row.title = SANDBOX_START_TITLE;
  row.hidden = true;

  const input = document.createElement("input");
  input.type = "checkbox";
  input.id = "signup-sandbox-start";
  input.name = "sandbox-start";

  const words = document.createElement("span");
  words.textContent = SANDBOX_START_LABEL;

  row.append(input, words);
  return { row, input };
};

/** The game's name with a BETA tag, and the beta warning, above every form here. */
const brand = (): HTMLElement => {
  const header = document.createElement("header");
  header.className = "login-brand";

  const title = document.createElement("h1");
  title.className = "login-brand__title";
  const tag = document.createElement("span");
  tag.className = "chip chip--warning login-brand__tag";
  tag.textContent = "BETA";
  title.append("Backyard Monsters Revamped", tag);

  const note = document.createElement("p");
  note.className = "login-brand__note";
  note.textContent = "Open beta: we plan to keep your progress.";

  header.append(title, note);
  return header;
};

const primaryButton = (label: string): HTMLButtonElement => {
  const submit = document.createElement("button");
  submit.type = "submit";
  submit.className = "btn btn--primary";
  submit.textContent = label;
  return submit;
};

/**
 * The sign-in and sign-up forms, rendered as HTML over an empty canvas.
 *
 * Sign-in's password rules mirror the server's schema (at least 8 characters
 * with one non-alphanumeric) so an obvious mistake is caught before a round
 * trip, but the server stays the authority. Sign-up (issue #213) checks every
 * field against the shared account rules as the player types, creates the
 * account, then signs in with it and goes straight to the yard, whose first
 * load builds it. With a Turnstile site key it also runs Cloudflare's bot
 * check, whose script loads only when the sign-up form opens. A dev server
 * (DEV_SANDBOX on) also gets an unticked "Start with the test yard (dev)" box
 * (issue #217).
 */
export class LoginScene implements Scene {
  private panel: Panel | null = null;
  private wrapper: HTMLElement | null = null;
  private botCheck: BotCheck | null = null;
  private maintenanceSlot: HTMLElement | null = null;
  private maintenanceCard: MaintenanceCard | null = null;
  private stopMaintenance: (() => void) | null = null;

  /** @param turnstileSiteKey The build's site key by default; empty shows no bot check. */
  constructor(private readonly turnstileSiteKey: string = TURNSTILE_SITE_KEY) {}

  enter(context: SceneContext): void {
    // Signed out: world chat (#282) closes with the session, and the tab's
    // Baiter tests and unlock queue are the last account's, not the next one's.
    worldChat.stop();
    clearTestHistory();
    unlockInbox.clear();
    this.wrapper = document.createElement("div");
    this.wrapper.className = "scene-centre scene-centre--login";

    this.panel = new Panel({ title: "Sign in", closable: false, className: "panel--login kit win-login" });

    const stack = document.createElement("div");
    stack.className = "login-stack";
    this.maintenanceSlot = document.createElement("div");
    this.maintenanceSlot.className = "login-stack__maintenance";
    stack.append(brand(), this.maintenanceSlot, this.panel.element, footerLinks(this.turnstileSiteKey));
    if (import.meta.env.DEV && vanillaMr3Enabled()) stack.append(trialButton());
    this.wrapper.append(stack);
    context.overlay.content.append(this.wrapper);

    // Maintenance (owner, 22 Nov 2026): the card above the form, from a
    // refused sign-in, the countdown's end, or asking the server now.
    this.showMaintenance(context, maintenanceBlock());
    this.stopMaintenance = onMaintenanceBlock((block) => this.showMaintenance(context, block));
    void this.checkMaintenance();

    // The emailed reset link opens straight on the new-password form.
    const resetToken = resetTokenFromLocation(window.location);
    if (resetToken) this.showReset(context, resetToken);
    else this.showSignIn(context);
  }

  exit(): void {
    this.stopMaintenance?.();
    this.stopMaintenance = null;
    this.maintenanceCard?.remove();
    this.maintenanceCard = null;
    this.maintenanceSlot = null;
    this.dropBotCheck();
    this.panel?.close();
    this.panel = null;
    this.wrapper?.remove();
    this.wrapper = null;
  }

  /** Asks the server whether maintenance is on, for the card; quiet on failure. */
  private async checkMaintenance(): Promise<MaintenanceNotice | null> {
    let notice: MaintenanceNotice | null = null;
    try {
      notice = await fetchMaintenance();
    } catch {
      return null;
    }
    if (!this.maintenanceSlot || !notice) return notice;
    // Newer words, but still "Signed out" if the countdown brought the player here.
    const signedOut = maintenanceBlock()?.signedOut === true;
    setMaintenanceBlock(notice.on ? { message: notice.message, backAt: notice.backAt, ...(signedOut && { signedOut }) } : null);
    // The form took the focus before the answer came: Try again is the way on now.
    const focused = document.activeElement;
    if (notice.on && focused instanceof HTMLInputElement && !focused.value && this.panel?.element.contains(focused)) {
      focused.blur();
    }
    return notice;
  }

  /**
   * While the maintenance card shows, its Try again is the one bright button:
   * the form's own (Play, Create account) turns second-choice, still there for
   * the owner.
   */
  private muteSignIn(muted: boolean): void {
    const submit = this.panel?.element.querySelector<HTMLButtonElement>('form button[type="submit"]');
    submit?.classList.toggle("btn--primary", !muted);
  }

  private showMaintenance(context: SceneContext, block: MaintenanceRefusal | null): void {
    if (!this.maintenanceSlot) return;
    this.muteSignIn(block !== null);
    if (!block) {
      this.maintenanceCard?.remove();
      this.maintenanceCard = null;
      return;
    }
    if (this.maintenanceCard) {
      this.maintenanceCard.update(block);
      return;
    }
    this.maintenanceCard = new MaintenanceCard(block, {
      check: () => this.checkMaintenance(),
      // `check` above has already taken the newest words.
      onStill: () => undefined,
      onOver: () => void this.maintenanceOver(context),
    });
    this.maintenanceSlot.append(this.maintenanceCard.element);
  }

  /** Maintenance is over: back in with the saved session, or the form. */
  private async maintenanceOver(context: SceneContext): Promise<void> {
    const stored = restoreStoredSession();
    if (stored) {
      try {
        await loginWithToken(stored.token, stored.sessionType);
        setMaintenanceBlock(null);
        context.goTo(SceneName.YARD);
        return;
      } catch (caught) {
        const again = maintenanceRefusal(caught);
        if (again) {
          pauseSession();
          setMaintenanceBlock(again);
          this.maintenanceCard?.nudge();
          return;
        }
        logout();
      }
    }
    setMaintenanceBlock(null);
    this.panel?.element.querySelector<HTMLInputElement>("input")?.focus();
  }

  private showSignIn(
    context: SceneContext,
    carried: { email?: string; notice?: string } = {},
  ): void {
    this.dropBotCheck();
    const form = document.createElement("form");
    form.className = "login-form";
    form.noValidate = true;

    const email = field({
      id: "email",
      label: "Email",
      type: "email",
      autocomplete: "username",
    });
    const password = field({
      id: "password",
      label: "Password",
      type: "password",
      autocomplete: "current-password",
    });
    plainText(email.input);
    plainText(password.input);
    addPasswordToggle(password.input);
    email.input.value = carried.email ?? "";

    const error = document.createElement("p");
    error.className = "form-error";
    error.setAttribute("role", "alert");
    // A suspension's appeal address shows as a link (`showRefusal`).
    showRefusal(error, carried.notice ?? takeSignInNotice() ?? "");

    const submit = primaryButton("Play");

    const toSignUp = switchRow("New here?", "Create account", () =>
      this.showSignUp(context, { email: email.input.value }),
    );

    const forgot = document.createElement("button");
    forgot.type = "button";
    forgot.className = "btn btn--ghost login-form__forgot";
    forgot.textContent = "Forgot password?";
    forgot.addEventListener("click", () =>
      this.showForgot(context, { email: email.input.value.trim() }),
    );

    form.append(email.wrapper, password.wrapper, error, submit, forgot, toSignUp);

    form.addEventListener("submit", (event) => {
      event.preventDefault();
      void this.submit(context, {
        email: email.input.value.trim(),
        password: password.input.value,
        error,
        submit,
      });
    });

    this.panel?.setTitle("Sign in").setContent(form);
    this.muteSignIn(maintenanceBlock() !== null);
    // During maintenance the card's Try again is the way on, not the form.
    if (!maintenanceBlock()) (email.input.value ? password.input : email.input).focus();

    void get("/public/player-count", {}, { token: null }).then(({ active24h }) => {
      if (!form.isConnected || typeof active24h !== "number" || !Number.isSafeInteger(active24h) || active24h < 0) return;
      // A lit lamp and the number, on a tin strip (batch 9): the yard is alive.
      const activity = document.createElement("p");
      activity.className = "login-form__activity";
      const count = document.createElement("strong");
      count.textContent = formatAmount(active24h);
      const lamp = document.createElement("span");
      lamp.className = "login-form__lamp";
      lamp.setAttribute("aria-hidden", "true");
      activity.append(
        lamp,
        gameIcon("friends", { size: 24, decorative: true, className: "login-form__activity-icon" }),
        count,
        ` ${active24h === 1 ? "player" : "players"} in the last 24 hours`,
      );
      form.append(activity);
    }).catch(() => {
      // The count is optional and the form is already ready to use.
    });
  }

  /** Asks for the email and has the server send a reset link. */
  private showForgot(context: SceneContext, carried: { email?: string } = {}): void {
    this.dropBotCheck();
    const form = document.createElement("form");
    form.className = "login-form";
    form.noValidate = true;

    // What the button does is in its words; how the link comes waits behind the "?" (batch 9).
    const email = field({
      id: "forgot-email",
      label: "Email",
      type: "email",
      autocomplete: "username",
      hint: FORGOT_INTRO,
      hintKey: true,
    });
    plainText(email.input);
    email.input.value = carried.email ?? "";

    const error = document.createElement("p");
    error.className = "form-error";
    error.setAttribute("role", "alert");
    const done = document.createElement("p");
    done.className = "field__hint field__hint--ok";
    done.setAttribute("role", "status");
    done.hidden = true;

    const submit = primaryButton("Send reset link");
    const back = switchRow("", "Back to sign in", () =>
      this.showSignIn(context, { email: email.input.value.trim() }),
    );

    form.append(email.wrapper, error, done, submit, back);
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      error.textContent = "";
      done.hidden = true;
      const address = email.input.value.trim();
      if (!address) {
        error.textContent = "Enter your email address.";
        return;
      }
      submit.disabled = true;
      void requestPasswordReset(address)
        .then((message) => {
          done.textContent = message;
          done.hidden = false;
        })
        .catch((caught: unknown) => {
          error.textContent = describe(caught);
        })
        .finally(() => {
          submit.disabled = false;
        });
    });

    this.panel?.setTitle("Forgot password").setContent(form);
    email.input.focus();
  }

  /** The new-password form a reset link opens. */
  private showReset(context: SceneContext, token: string): void {
    this.dropBotCheck();
    const form = document.createElement("form");
    form.className = "login-form";
    form.noValidate = true;

    const password = field({
      id: "reset-password",
      label: "New password",
      type: "password",
      autocomplete: "new-password",
      hint: SIGN_UP_HINTS.password,
      placeholder: SIGN_UP_PLACEHOLDERS.password,
      hintKey: true,
    });
    const confirm = field({
      id: "reset-confirm",
      label: "Confirm new password",
      type: "password",
      autocomplete: "new-password",
    });
    const error = document.createElement("p");
    error.className = "form-error";
    error.setAttribute("role", "alert");
    const submit = primaryButton("Set new password");
    const back = switchRow("", "Back to sign in", () => {
      clearResetLink();
      this.showSignIn(context);
    });

    form.append(password.wrapper, confirm.wrapper, error, submit, back);
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      error.textContent = "";
      const problem = resetProblem(password.input.value, confirm.input.value);
      if (problem) {
        error.textContent = problem;
        return;
      }
      submit.disabled = true;
      resetPassword(token, password.input.value.trim()).then(
        () => {
          clearResetLink();
          this.showSignIn(context, { notice: RESET_DONE });
        },
        (caught: unknown) => {
          error.textContent =
            caught instanceof ApiError && caught.status === 401 ? RESET_EXPIRED : describe(caught);
          submit.disabled = false;
        },
      );
    });

    this.panel?.setTitle("New password").setContent(form);
    password.input.focus();
  }

  private showSignUp(context: SceneContext, carried: { email?: string } = {}): void {
    const form = document.createElement("form");
    // --signup lays out the short landscape phone's two columns (kit-doors.css).
    form.className = "login-form login-form--signup";
    form.noValidate = true;

    const fields: Record<SignUpField, Field> = {
      username: field({
        id: "signup-username",
        name: "nickname",
        label: "Username",
        type: "text",
        autocomplete: "nickname",
        hint: SIGN_UP_HINTS.username,
        placeholder: SIGN_UP_PLACEHOLDERS.username,
        hintKey: true,
      }),
      // The email is what signs in, so password managers file it as the username.
      email: field({
        id: "signup-email",
        name: "email",
        label: "Email",
        type: "email",
        autocomplete: "username",
        hint: SIGN_UP_HINTS.email,
        hintKey: true,
      }),
      password: field({
        id: "signup-password",
        name: "new-password",
        label: "Password",
        type: "password",
        autocomplete: "new-password",
        hint: SIGN_UP_HINTS.password,
        placeholder: SIGN_UP_PLACEHOLDERS.password,
        hintKey: true,
      }),
      confirm: field({
        id: "signup-confirm",
        name: "confirm-password",
        label: "Confirm password",
        type: "password",
        autocomplete: "new-password",
        hint: SIGN_UP_HINTS.confirm,
        tucked: true,
      }),
    };
    plainText(fields.username.input);
    plainText(fields.email.input);
    fields.email.input.value = carried.email ?? "";

    const error = document.createElement("p");
    error.className = "form-error";
    error.setAttribute("role", "alert");

    const submit = primaryButton("Create account");
    const sandboxStart = sandboxStartBox();

    const backToSignIn = (): void =>
      this.showSignIn(context, { email: fields.email.input.value.trim() });
    // One way back, at the top where a player who pressed Create account by
    // mistake sees it at once (batch 9: the second at the foot repeated it).
    const haveAccount = backToSignInLine(backToSignIn);

    this.dropBotCheck();
    const botCheck = this.turnstileSiteKey ? new BotCheck(this.turnstileSiteKey) : null;
    this.botCheck = botCheck;

    form.append(
      haveAccount,
      ...SIGN_UP_FIELDS.map((name) => fields[name].wrapper),
      sandboxStart.row,
      ...(botCheck ? [botCheck.element] : []),
      error,
      submit,
      termsLine(),
    );

    // A field shows its problem once the player has left it or tried to submit;
    // before that only a problem typing on cannot fix. A refusal from the server
    // stays on its field until that field is edited.
    const touched = new Set<SignUpField>();
    const refused = new Map<SignUpField, string>();

    const values = (): SignUpValues => ({
      username: fields.username.input.value,
      email: fields.email.input.value,
      password: fields.password.input.value,
      confirm: fields.confirm.input.value,
    });

    const render = (): void => {
      const current = values();
      const problems = signUpProblems(current);
      for (const name of SIGN_UP_FIELDS) {
        const { input, hint } = fields[name];
        if (!hint) continue;
        const problem =
          refused.get(name) ??
          (touched.has(name) || isDefiniteProblem(name, current) ? problems[name] : null);
        const ok = problems[name] === null && current[name] !== "" && !refused.has(name);

        hint.textContent = problem ?? SIGN_UP_HINTS[name];
        hint.classList.toggle("field__hint--error", problem !== null);
        hint.classList.toggle("field__hint--ok", problem === null && ok);
        input.setAttribute("aria-invalid", String(problem !== null));
      }
    };

    for (const name of SIGN_UP_FIELDS) {
      const { input } = fields[name];
      input.addEventListener("input", () => {
        refused.delete(name);
        render();
      });
      input.addEventListener("blur", () => {
        if (input.value !== "") touched.add(name);
        render();
      });
    }

    form.addEventListener("submit", (event) => {
      event.preventDefault();
      error.textContent = "";

      const problems = signUpProblems(values());
      const firstProblem = SIGN_UP_FIELDS.find((name) => problems[name] !== null);
      if (firstProblem) {
        for (const name of SIGN_UP_FIELDS) touched.add(name);
        render();
        fields[firstProblem].input.focus();
        return;
      }

      if (botCheck && !botCheck.token) {
        error.textContent = BOT_CHECK_PENDING;
        return;
      }

      void this.createAccount(context, {
        values: values(),
        turnstileToken: botCheck?.token ?? undefined,
        sandboxStart: !sandboxStart.row.hidden && sandboxStart.input.checked,
        error,
        submit,
        onFailed: () => botCheck?.reset(),
        onRefused: (name, message) => {
          refused.set(name, message);
          render();
          fields[name].input.focus();
        },
      });
    });

    this.panel?.setTitle("Create account").setContent(form);
    fields.username.input.focus();
    render();
    void botCheck?.mount();
    void fetchSignUpOptions().then((options) => {
      sandboxStart.row.hidden = !options.sandboxStart;
    });
  }

  private dropBotCheck(): void {
    this.botCheck?.destroy();
    this.botCheck = null;
  }

  private async submit(
    context: SceneContext,
    form: {
      email: string;
      password: string;
      error: HTMLElement;
      submit: HTMLButtonElement;
    },
  ): Promise<void> {
    form.error.textContent = "";

    if (!form.email) {
      form.error.textContent = "Enter your email address.";
      return;
    }
    if (form.password.length < 8 || !/[^a-zA-Z0-9]/.test(form.password)) {
      form.error.textContent =
        "Passwords are at least 8 characters and contain one special character.";
      return;
    }

    form.submit.disabled = true;
    form.submit.textContent = "Signing in…";

    try {
      await login(form.email, form.password);
      setMaintenanceBlock(null);
      // The yard first, for every player (issue #172); the map is one click on.
      context.goTo(SceneName.YARD);
    } catch (caught) {
      const maintenance = maintenanceRefusal(caught);
      if (maintenance) {
        // The card above says it all; a second copy here would only repeat it.
        setMaintenanceBlock(maintenance);
        this.maintenanceCard?.nudge();
      }
      showRefusal(form.error, maintenance ? "" : describe(caught));
      form.submit.disabled = false;
      form.submit.textContent = "Play";
    }
  }

  /**
   * Registers, then signs in with the same email and password. The yard's
   * first load builds the new player's base, so the yard is the next stop.
   */
  private async createAccount(
    context: SceneContext,
    form: {
      values: SignUpValues;
      turnstileToken: string | undefined;
      /** The dev-only test yard box was shown and ticked (issue #217). */
      sandboxStart: boolean;
      error: HTMLElement;
      submit: HTMLButtonElement;
      onRefused: (field: SignUpField, message: string) => void;
      /** Any refusal: the bot-check token it carried is spent. */
      onFailed: () => void;
    },
  ): Promise<void> {
    const request = signUpRequest(form.values, form.turnstileToken, form.sandboxStart);

    form.submit.disabled = true;
    form.submit.textContent = "Creating account…";

    try {
      await register(request);
    } catch (caught) {
      form.onFailed();
      const maintenance = maintenanceRefusal(caught);
      if (maintenance) setMaintenanceBlock(maintenance);
      const failure = describeSignUpFailure(caught);
      if (failure.field) form.onRefused(failure.field, failure.message);
      else form.error.textContent = failure.message;
      form.submit.disabled = false;
      form.submit.textContent = "Create account";
      return;
    }

    form.submit.textContent = "Signing in…";
    try {
      await login(request.email, request.password);
      context.goTo(SceneName.YARD);
    } catch (caught) {
      // The account exists now, so the way on is the sign-in form.
      this.showSignIn(context, {
        email: request.email,
        notice: `Your account is ready, but signing in failed: ${describe(caught)}`,
      });
    }
  }
}

/** How the server's wrong email or password refusal starts (`server/src/errors/errors.ts` `emailPasswordErr`). */
const SERVER_WRONG_LOGIN = "Your login credentials are incorrect";

/** What the sign-in form says for it. */
export const WRONG_LOGIN = "Wrong email or password.";

/** Turns a thrown value into something worth showing a player. */
const describe = (caught: unknown): string => {
  const banned = banRefusal(caught);
  if (banned) return banned;
  if (caught instanceof NetworkError) {
    return "Could not reach the server. Check that it is running, then try again.";
  }
  // The server's wrong-password line is three sentences; Forgot password? sits right under Play (batch 9).
  if (caught instanceof ApiError && caught.message.startsWith(SERVER_WRONG_LOGIN)) return WRONG_LOGIN;
  if (caught instanceof ApiError) {
    return caught.message;
  }
  return "Something went wrong signing in. Try again.";
};
