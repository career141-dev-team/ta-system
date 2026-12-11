/** A yes/no pop-up in our own style (the window.confirm of 11 Dec looked like the browser's,
 *  not ours). A native <dialog>: the browser keeps focus inside and closes it on Escape. */
export function ask(title: string, text: string, yes: string): Promise<boolean> {
  const make = (tag: string, cls: string, words = "") => Object.assign(document.createElement(tag), { className: cls, textContent: words });
  const box = make("dialog", "m-auto w-[420px] max-w-[calc(100vw-32px)] flex-col gap-3.5 rounded-lg bg-surface p-5 text-ink shadow-xl open:flex backdrop:bg-black/20 backdrop:backdrop-blur-[6px]") as HTMLDialogElement;
  const form = make("form", "flex justify-end gap-2") as HTMLFormElement;
  form.method = "dialog";
  const no = make("button", "rounded-full px-4 py-2 text-[12.5px] text-ink-soft hover:bg-tag hover:text-ink", "Cancel") as HTMLButtonElement;
  const ok = make("button", "rounded-full bg-brand px-5 py-2 text-[12.5px] font-medium text-white hover:opacity-90", yes) as HTMLButtonElement;
  ok.value = "yes";
  form.append(no, ok);
  const head = make("h2", "text-[16px] font-medium", title);
  head.id = "ask-title";
  box.setAttribute("aria-labelledby", head.id);
  box.append(head, make("p", "whitespace-pre-line text-[13.5px] text-ink-soft", text), form);
  document.body.append(box);
  box.showModal();
  return new Promise((done) => box.addEventListener("close", () => (box.remove(), done(box.returnValue === "yes")), { once: true }));
}
