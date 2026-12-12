import { forceBotCheck } from "@/api/botCheck";
import type { BotCheckWatch } from "@/game/presence/botCheckWatch";

/**
 * DEV only (#273 playtest): a small "New bot check" button at the left edge that
 * asks a local server for a fresh picture check now, clearing any wait after
 * wrong answers. Shown only in a vite dev build started with
 * `VITE_BOTCHECK_DEV=1`, so the layout check and other dev runs never see it;
 * the server route behind it is mounted only with `ENV=local`.
 */
export const devBotCheckButtonWanted = (): boolean =>
  import.meta.env.DEV && import.meta.env["VITE_BOTCHECK_DEV"] === "1";

export const mountDevBotCheckButton = (watch: BotCheckWatch): void => {
  const button = document.createElement("button");
  button.type = "button";
  button.textContent = "New bot check";
  button.dataset["testid"] = "dev-bot-check";
  Object.assign(button.style, {
    position: "fixed",
    left: "4px",
    top: "50%",
    zIndex: "2147483000",
    padding: "6px 10px",
    font: "bold 13px sans-serif",
    color: "#fff",
    background: "#b0306a",
    border: "2px solid #fff",
    borderRadius: "6px",
    opacity: "0.85",
    cursor: "pointer",
  });
  button.addEventListener("click", () => {
    button.disabled = true;
    button.textContent = "Asking...";
    // Forget the check on screen (or the wait), so the fresh one is fetched and shown.
    watch.hear(false);
    forceBotCheck()
      .then(() => {
        watch.hear(true);
        button.textContent = "New bot check";
      })
      .catch(() => {
        button.textContent = "Sign in first";
        setTimeout(() => (button.textContent = "New bot check"), 2000);
      })
      .finally(() => {
        button.disabled = false;
      });
  });
  document.body.append(button);
};
