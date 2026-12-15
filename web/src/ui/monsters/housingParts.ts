/**
 * Pieces the Housing, Juice and Bunker tabs share (`HousingTab.ts`,
 * `JuiceTab.ts`, `BunkerTab.ts`): a titled section in the Housing look
 * (housing.css) and the status line over the tab.
 */

/** An outcome to say on a tab's status line. */
export type TabStatus = { readonly tone: "good" | "bad"; readonly content: (Node | string)[] };

/** A `<section>` with its heading, labelled by it. */
export const housingSection = (className: string, title: string): HTMLElement => {
  const element = document.createElement("section");
  element.className = `housing-section ${className}`;
  const heading = document.createElement("h3");
  heading.className = "housing-section__title";
  heading.id = `${className}-title`;
  heading.textContent = title;
  element.setAttribute("aria-labelledby", heading.id);
  element.append(heading);
  return element;
};

/** Replaces everything in a section under its title. */
export const fillSection = (element: HTMLElement, body: readonly HTMLElement[]): void => {
  const title = element.querySelector(".housing-section__title");
  element.replaceChildren(...(title ? [title] : []), ...body);
};

/** The tab's status line, hidden until there is something to say. */
export const statusLine = (): { readonly element: HTMLElement; set(status: TabStatus | null): void } => {
  const element = document.createElement("p");
  element.className = "monsters-status";
  element.setAttribute("role", "status");
  element.hidden = true;
  return {
    element,
    set(status) {
      element.hidden = status === null;
      element.className = status ? `monsters-status monsters-status--${status.tone}` : "monsters-status";
      element.replaceChildren(...(status?.content ?? []));
    },
  };
};
