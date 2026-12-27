import { autoFocus, btn, div, h, ibtn, span } from "./dom";
import { s } from "./strings";

export interface Dlg {
  el: HTMLElement;
  body: HTMLElement;
  foot: HTMLElement;
  close: () => void;
}

/** Fenetre de dialogue posee sur l interface de recherche, avec un voile qui masque ce qui est derriere. */
export function openDialog(root: HTMLElement, title: string, width = 560, onClose?: () => void): Dlg {
  const scrim = div(root, `sp-scrim`);
  const el = h(`div`, scrim, { cls: `sp-dialog`, attrs: { role: `dialog`, "aria-modal": `true`, "aria-label": title, tabindex: `-1` } });
  el.style.width = `min(` + width + `px, 96%)`;
  const head = div(el, `sp-dlg-head`);
  span(head, `sp-dlg-title`, title);
  const before = root.ownerDocument.activeElement as HTMLElement | null;
  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    scrim.remove();
    onClose?.();
    // le focus revient la ou il etait, sinon sur le dernier dialogue ouvert, sinon sur le champ de recherche
    const back = before && before !== root.ownerDocument.body && before.isConnected ? before : [...root.querySelectorAll<HTMLElement>(`.sp-dialog`)].pop() ?? root.querySelector<HTMLElement>(`.sp-bar input`);
    if (back) autoFocus(back);
  };
  ibtn(head, `sp-ghost sp-iconbtn`, s(`b_close`), `close`, 16, close);
  const body = div(el, `sp-dlg-body`);
  const foot = div(el, `sp-dlg-foot`);
  // Echap ferme seulement ce dialogue, pas toute la recherche
  el.addEventListener(`keydown`, (e) => {
    if (e.key !== `Escape`) return;
    e.stopPropagation();
    e.preventDefault();
    close();
  });
  const win = root.ownerDocument.defaultView;
  const later = (fn: () => void) => (win ? win.setTimeout(fn, 0) : fn());
  later(() => autoFocus(el.querySelector<HTMLElement>(`input:not([type=checkbox]), select`) ?? el));
  return { el, body, foot, close };
}

export interface ConfirmOpts {
  title: string;
  lines: string[];
  okLabel: string;
  danger?: boolean;
  /** Contenu supplementaire sous les lignes de texte. */
  build?: (body: HTMLElement) => void;
}

export function confirmDialog(root: HTMLElement, o: ConfirmOpts): Promise<boolean> {
  return new Promise((resolve) => {
    let answer = false;
    const dlg = openDialog(root, o.title, 480, () => resolve(answer));
    for (const l of o.lines) div(dlg.body, `sp-dlg-text`, l);
    o.build?.(dlg.body);
    btn(dlg.foot, `sp-btn`, s(`b_cancel`), () => dlg.close());
    btn(dlg.foot, `sp-btn ` + (o.danger ? `is-danger` : `is-primary`), o.okLabel, () => {
      answer = true;
      dlg.close();
    });
  });
}

export interface PromptOpts {
  title: string;
  label: string;
  value?: string;
  okLabel: string;
  /** Renvoie le message d erreur, ou une chaine vide si la valeur convient. */
  check?: (value: string) => string;
}

export function promptDialog(root: HTMLElement, o: PromptOpts): Promise<string | null> {
  return new Promise((resolve) => {
    let answer: string | null = null;
    const dlg = openDialog(root, o.title, 460, () => resolve(answer));
    div(dlg.body, `sp-fld-label`, o.label);
    const input = h(`input`, dlg.body, { cls: `sp-fld-input`, attrs: { type: `text`, spellcheck: `false`, "aria-label": o.label } });
    input.value = o.value ?? ``;
    const err = div(dlg.body, `sp-fld-error`);
    btn(dlg.foot, `sp-btn`, s(`b_cancel`), () => dlg.close());
    const ok = btn(dlg.foot, `sp-btn is-primary`, o.okLabel, () => submit());
    const sync = (): boolean => {
      const v = input.value.trim();
      const msg = v === `` ? `x` : (o.check?.(v) ?? ``);
      err.textContent = msg === `x` ? `` : msg;
      ok.disabled = msg !== ``;
      return msg === ``;
    };
    const submit = () => {
      if (!sync()) return;
      answer = input.value.trim();
      dlg.close();
    };
    input.addEventListener(`input`, sync);
    input.addEventListener(`keydown`, (e) => {
      if (e.key === `Enter`) {
        e.preventDefault();
        submit();
      }
    });
    sync();
    input.select();
  });
}
