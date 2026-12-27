import type { Scene, SceneContext } from "../SceneManager";

// Local Refitted owns the entire trial session, including its own sign-in,
// clock and save queue. Never pass it the Revamped account or URL parameters.
export const TRIAL_SCENE = "vanilla-mr3";
const TRIAL_ORIGIN = "http://localhost:5303";

export const vanillaMr3Enabled = (): boolean =>
  import.meta.env.DEV && import.meta.env["VITE_VANILLA_MR3"] === "1" &&
  window.location.origin === "http://localhost:5304";

export const wantsVanillaMr3 = (): boolean =>
  vanillaMr3Enabled() && new URLSearchParams(window.location.search).get("mr3") === "1";

export const trialButton = (): HTMLButtonElement => {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "btn";
  button.textContent = "Try vanilla MR3";
  button.title = "Opens a separate local test yard. Your normal yard stays in its world.";
  // Reloading the dev build with the trial flag keeps the two boot paths
  // separate. The normal app restores its own saved session on the way back.
  button.addEventListener("click", () => window.location.assign("/?mr3=1"));
  return button;
};

export class VanillaMr3Scene implements Scene {
  private root: HTMLElement | undefined;
  private stop: (() => void) | undefined;

  enter(context: SceneContext): void {
    if (!wantsVanillaMr3()) throw new Error("The local MR3 trial is disabled.");
    context.setRenderGate?.(() => false);
    const root = this.root = document.createElement("section");
    Object.assign(root.style, {
      position: "absolute", inset: "0", display: "flex", flexDirection: "column",
      background: "#172820", color: "#fff", pointerEvents: "auto",
    });
    const header = document.createElement("div");
    Object.assign(header.style, { display: "flex", alignItems: "center", gap: "12px", padding: "6px 12px" });
    const back = document.createElement("button");
    back.type = "button";
    back.className = "btn";
    back.textContent = "Back to Revamped";
    back.onclick = () => window.location.replace("/");
    const status = document.createElement("span");
    status.textContent = "Starting the local MR3 world…";
    const frame = document.createElement("iframe");
    frame.title = "Vanilla Map Room 3 playtest";
    frame.allowFullscreen = true;
    frame.referrerPolicy = "no-referrer";
    frame.setAttribute("sandbox", "allow-scripts allow-same-origin allow-pointer-lock");
    Object.assign(frame.style, { width: "100%", flex: "1", minHeight: "0", border: "0" });
    const timer = window.setTimeout(() => {
      status.textContent = "The local MR3 launcher has not responded. Check port 5303 and reload.";
    }, 15000);
    const ready = (e: MessageEvent) => {
      if (e.origin !== TRIAL_ORIGIN || e.source !== frame.contentWindow || e.data !== "mr3-ready") return;
      window.clearTimeout(timer);
      status.textContent = "Separate test yard · Close the news, then click Map at the bottom right.";
    };
    window.addEventListener("message", ready);
    this.stop = () => {
      window.clearTimeout(timer);
      window.removeEventListener("message", ready);
    };
    // QA plays the other fixture to avoid evicting the owner's game session.
    const qa = new URLSearchParams(window.location.search).get("qa") === "1";
    frame.src = TRIAL_ORIGIN + (qa ? "/?qa" : "/");
    const full = document.createElement("button");
    full.className = "btn";
    full.type = "button";
    full.textContent = "Full screen";
    full.style.marginLeft = "auto";
    full.hidden = !document.fullscreenEnabled;
    full.onclick = () => void frame.requestFullscreen().catch(() => {
      status.textContent = "Full screen is unavailable in this browser.";
    });
    header.append(back, status, full);
    root.append(header, frame);
    context.overlay.content.append(root);
  }

  exit(): void {
    this.stop?.();
    this.root?.remove();
  }
}
