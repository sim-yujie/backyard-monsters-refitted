/** The Pit test page's small DOM helpers. */

export const el = <K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className: string,
  text?: string,
): HTMLElementTagNameMap[K] => {
  const node = document.createElement(tag);
  node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
};

export const button = (text: string, className: string, run: () => void, title?: string): HTMLButtonElement => {
  const node = el("button", `btn ${className}`.trim(), text);
  node.type = "button";
  if (title) node.title = title;
  node.addEventListener("click", run);
  return node;
};

export const option = (value: number, text: string): HTMLOptionElement => {
  const node = el("option", "", text);
  node.value = String(value);
  return node;
};

/**
 * Copies plain text. The clipboard is closed to a page opened by the PC's
 * address on the network (an iPad on the test game): then the old way, through
 * a selected text box. False when neither works.
 */
export const copyText = async (text: string): Promise<boolean> => {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const box = el("textarea", "");
    box.value = text;
    box.style.position = "fixed";
    box.style.opacity = "0";
    document.body.append(box);
    box.select();
    let copied = false;
    try {
      copied = document.execCommand("copy");
    } catch {
      copied = false;
    }
    box.remove();
    return copied;
  }
};

/** The Copy results button: says it worked, or puts the text on the page to copy by hand. */
export const copyButton = (textOf: () => string, className = ""): HTMLElement => {
  const wrap = el("div", "pit-test-copy");
  const copy = button("Copy results", className, () => {
    void copyText(textOf()).then((copied) => {
      copy.textContent = copied ? "Copied" : "Copy it below";
      window.setTimeout(() => (copy.textContent = "Copy results"), 1800);
      wrap.querySelector("textarea")?.remove();
      if (copied) return;
      const box = el("textarea", "field__input pit-test-copy__box");
      box.readOnly = true;
      box.value = textOf();
      wrap.append(box);
      box.select();
    });
  });
  wrap.append(copy);
  return wrap;
};
