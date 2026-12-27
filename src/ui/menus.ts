import { addCondition, isCompleteDate, makeCondition, removeCondition, removeFamily } from "../core/conditions";
import { fold, stripHash } from "../core/normalize";
import type { Condition, Field, Op, SearchResponse } from "../core/types";
import { autoFocus, btn, clear, div, h, icon, span } from "./dom";
import type { UiHost, UiState } from "./host";
import { opText, opTip } from "./describe";
import { s } from "./strings";

export type FilterKind = Field;

export interface MenuCtx {
  root: HTMLElement;
  host: UiHost;
  state: () => UiState;
  setConditions: (list: Condition[]) => void;
}

export type ValueKind = `none` | `text` | `date` | `number` | `tag` | `path` | `days`;

export function opsFor(field: Field): Op[] {
  switch (field) {
    case `name`:
      return [`isExact`, `is`, `contains`, `startsWith`];
    case `tag`:
      return [`is`, `contains`];
    case `folder`:
      return [`contains`, `is`];
    case `ext`:
      return [`is`];
    case `created`:
    case `modified`:
      return [`lastDays`, `before`, `after`, `between`, `is`];
    case `property`:
      return [`isExact`, `is`, `contains`, `startsWith`, `isEmpty`, `isTrue`, `isFalse`, `gt`, `lt`, `before`, `after`];
    case `bookmark`:
      return [`isTrue`, `isFalse`];
    case `links`:
      return [`linksTo`, `linkedFrom`, `orphan`];
    default:
      return [`is`];
  }
}

/** Liste deroulante d operateurs avec explication au survol et sous le champ. */
export function opSelect(parent: HTMLElement, field: Field, ops: Op[], label: string, selected: Op, onChange?: (op: Op) => void): HTMLSelectElement {
  const sel = h(`select`, parent, { cls: `sp-pop-input`, attrs: { "aria-label": label } });
  for (const o of ops) {
    const opt = h(`option`, sel, { text: opText(field, o), attrs: { value: o, title: opTip(field, o) } });
    if (o === selected) opt.selected = true;
  }
  const hint = div(parent, `sp-pop-hint`);
  const sync = () => {
    const tip = opTip(field, sel.value as Op);
    sel.title = tip;
    hint.textContent = tip;
    hint.style.display = tip ? `` : `none`;
    onChange?.(sel.value as Op);
  };
  sel.addEventListener(`change`, sync);
  sync();
  return sel;
}

export function valueKind(field: Field, op: Op): ValueKind {
  if (op === `isEmpty` || op === `isTrue` || op === `isFalse` || op === `orphan`) return `none`;
  if (op === `before` || op === `after` || op === `between` || (op === `is` && (field === `created` || field === `modified`))) return `date`;
  if (op === `lastDays`) return `days`;
  if (op === `gt` || op === `lt`) return `number`;
  if (field === `tag`) return `tag`;
  if (field === `links`) return `path`;
  return `text`;
}

/** Gere une seule fenetre deroulante a la fois, rattachee au conteneur de l interface. */
export class PopoverHost {
  private box: HTMLElement | null = null;
  private anchor: HTMLElement | null = null;
  private dim: HTMLElement | null = null;
  private onDown = (ev: Event) => {
    const t = ev.target as Node | null;
    if (!this.box || !t || t === this.dim) return;
    if (this.box.contains(t) || this.anchor?.contains(t)) return;
    this.close();
  };

  constructor(private readonly root: HTMLElement) {}

  isOpen(): boolean {
    return this.box !== null;
  }

  show(anchor: HTMLElement, build: (box: HTMLElement) => void, width = 300, align: `left` | `right` = `left`): void {
    const same = this.anchor === anchor && this.box !== null;
    this.close();
    if (same) return;
    this.anchor = anchor;
    // sur telephone, chaque menu est un panneau en bas de l ecran, au-dessus d un voile
    const sheet = this.root.closest(`.sp-phone`) !== null;
    if (sheet) {
      (this.root.ownerDocument.activeElement as HTMLElement | null)?.blur();
      this.dim = div(this.root, `sp-dim`);
      this.dim.addEventListener(`click`, () => this.close());
    }
    const box = h(`div`, this.root, { cls: sheet ? `sp-pop sp-sheet` : `sp-pop`, attrs: { role: `dialog` } });
    const a = anchor.getBoundingClientRect();
    const r = this.root.getBoundingClientRect();
    if (!sheet) {
      box.style.width = width + `px`;
      const wanted = align === `right` ? a.right - r.left - width : a.left - r.left;
      box.style.left = Math.max(8, Math.min(wanted, r.width - width - 8)) + `px`;
      box.style.top = a.bottom - r.top + 6 + `px`;
    }
    this.box = box;
    build(box);
    const height = box.offsetHeight;
    if (!sheet && a.bottom - r.top + 6 + height > r.height - 8) {
      // pas assez de place en dessous : le menu s ouvre vers le haut
      const above = a.top - r.top - 6 - height;
      box.style.top = Math.max(8, above >= 8 ? above : r.height - 8 - height) + `px`;
    }
    this.root.ownerDocument.addEventListener(`pointerdown`, this.onDown, true);
    anchor.setAttribute(`aria-expanded`, `true`);
  }

  close(): void {
    this.box?.remove();
    this.dim?.remove();
    this.dim = null;
    this.anchor?.setAttribute(`aria-expanded`, `false`);
    this.box = null;
    this.anchor = null;
    this.root.ownerDocument.removeEventListener(`pointerdown`, this.onDown, true);
  }
}

interface Item {
  value: string;
  label: string;
  count?: number;
}

function textInput(parent: HTMLElement, placeholder: string, type = `text`): HTMLInputElement {
  return h(`input`, parent, { cls: `sp-pop-input`, attrs: { type, placeholder, "aria-label": placeholder } });
}

const norm = (field: Field, value: string): string => (field === `tag` ? stripHash(value) : fold(value));

/** Vrai si la ligne porte sur ce filtre, cette propriete et cette valeur (casse, accents et # ignores). */
function isSame(x: Condition, field: Field, value: string, key?: string): boolean {
  return x.field === field && (x.key ?? ``).toLowerCase() === (key ?? ``).toLowerCase() && norm(field, x.value ?? ``) === norm(field, value);
}

function stateOf(list: Condition[], field: Field, value: string, key?: string): `in` | `out` | null {
  const c = list.find((x) => x.op !== `contains` && isSame(x, field, value, key)) ?? list.find((x) => isSame(x, field, value, key));
  return c ? (c.mode === `NOT` ? `out` : `in`) : null;
}

function applyToggle(ctx: MenuCtx, field: Field, op: Op, value: string, next: `in` | `out` | null, key?: string): void {
  let list = ctx.state().conditions;
  for (const x of list.filter((y) => isSame(y, field, value, key))) list = removeCondition(list, x.id);
  if (next !== null) {
    const c = makeCondition(field, op, { value: field === `tag` ? stripHash(value) : value, ...(key ? { key } : {}) }, next === `out` ? `NOT` : `AND`);
    list = addCondition(list, c, ctx.host.defaultJoin());
  }
  ctx.setConditions(list);
}

function listMenu(box: HTMLElement, ctx: MenuCtx, items: Item[], field: Field, op: Op, key?: string, prefix = ``): void {
  const input = textInput(box, s(`filterList`));
  const listEl = h(`div`, box, { cls: `sp-pop-list`, attrs: { role: `listbox` } });
  div(box, `sp-pop-tip`, s(`tipToggle`));
  const render = () => {
    clear(listEl);
    const q = fold(input.value.trim());
    const shown = items.filter((i) => q === `` || fold(i.label).includes(q)).slice(0, 250);
    if (shown.length === 0) div(listEl, `sp-pop-empty`, s(`noTag`));
    for (const it of shown) {
      const st = stateOf(ctx.state().conditions, field, it.value, key);
      const row = h(`div`, listEl, { cls: `sp-pop-row` + (st ? ` is-` + st : ``), attrs: { role: `option`, tabindex: `0`, "aria-selected": String(st !== null) } });
      const box2 = span(row, `sp-check`);
      if (st === `in`) icon(box2, `check`, 11);
      if (st === `out`) icon(box2, `close`, 11);
      span(row, `sp-pop-label`, prefix + it.label);
      if (it.count !== undefined) span(row, `sp-pop-count`, String(it.count));
      const act = () => {
        const cur = stateOf(ctx.state().conditions, field, it.value, key);
        const next = cur === null ? `in` : null;
        applyToggle(ctx, field, op, it.value, next, key);
        render();
      };
      row.addEventListener(`click`, act);
      row.addEventListener(`keydown`, (e) => {
        if (e.key === `Enter` || e.key === ` `) {
          e.preventDefault();
          act();
        }
      });
    }
  };
  input.addEventListener(`input`, render);
  render();
  autoFocus(input);
}

function toItems(m: Map<string, number>): Item[] {
  return [...m.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([value, count]) => ({ value, label: value, count }));
}

/** Un bouton par action. */
function simpleActions(box: HTMLElement, rows: Array<[string, () => void]>): void {
  for (const [label, run] of rows) btn(box, `sp-pop-action`, label, run);
}

/** Pose une ligne de filtre (en remplacant celles du meme filtre sauf si replace est faux) puis ferme le menu. */
function setCrit(ctx: MenuCtx, close: () => void, c: Condition, replace = true): void {
  ctx.setConditions(addCondition(replace ? removeFamily(ctx.state().conditions, c.field) : ctx.state().conditions, c));
  close();
}

function dateRow(box: HTMLElement, ctx: MenuCtx, field: `created` | `modified`, close: () => void): void {
  const presets: Array<[string, number]> = [
    [s(`today`), 1],
    [s(`days7`), 7],
    [s(`days30`), 30],
    [s(`months6`), 183],
    [s(`months12`), 365],
  ];
  simpleActions(box, presets.map(([label, days]) => [label, () => setCrit(ctx, close, makeCondition(field, `lastDays`, { value: String(days) }))]));
  div(box, `sp-pop-sep`, s(`custom`));
  const op = h(`select`, box, { cls: `sp-pop-input`, attrs: { "aria-label": s(`custom`) } });
  for (const o of [`after`, `before`, `between`] as Op[]) h(`option`, op, { text: s(o), attrs: { value: o } });
  const d1 = textInput(box, ``, `date`);
  const d2 = textInput(box, ``, `date`);
  d2.classList.add(`sp-hidden`);
  op.addEventListener(`change`, () => {
    d2.classList.toggle(`sp-hidden`, op.value !== `between`);
  });
  const add = h(`button`, box, { cls: `sp-pop-primary`, text: s(`add`) });
  add.addEventListener(`click`, () => {
    if (!isCompleteDate(d1.value)) {
      autoFocus(d1);
      return;
    }
    const end = isCompleteDate(d2.value) ? d2.value : d1.value;
    // dates saisies a l envers : on les remet dans l ordre
    const [from, to] = end < d1.value ? [end, d1.value] : [d1.value, end];
    setCrit(ctx, close, makeCondition(field, op.value as Op, op.value === `between` ? { value: from, value2: to } : { value: d1.value }));
  });
}

function propertyMenu(box: HTMLElement, ctx: MenuCtx, close: () => void): void {
  const keys = ctx.host.engine.facets().propertyKeys;
  const showKeys = () => {
    clear(box);
    const input = textInput(box, s(`filterList`));
    const listEl = div(box, `sp-pop-list`);
    const render = () => {
      clear(listEl);
      const q = fold(input.value.trim());
      for (const [k, n] of toItems(keys).map((i) => [i.value, i.count ?? 0] as const)) {
        if (q && !fold(k).includes(q)) continue;
        const row = h(`div`, listEl, { cls: `sp-pop-row`, attrs: { tabindex: `0`, role: `option` } });
        span(row, `sp-pop-label`, k);
        span(row, `sp-pop-count`, String(n));
        row.addEventListener(`click`, () => showValue(k));
        row.addEventListener(`keydown`, (e) => {
          if (e.key === `Enter`) showValue(k);
        });
      }
    };
    input.addEventListener(`input`, render);
    render();
    autoFocus(input);
  };
  const showValue = (key: string) => {
    clear(box);
    btn(box, `sp-pop-link`, `‹ ` + s(`back`) + ` · ` + key, showKeys);
    let sync = () => {};
    const op = opSelect(box, `property`, opsFor(`property`), key, `contains`, () => sync());
    const val = textInput(box, s(`value`));
    const listId = `sp-dl-` + Math.random().toString(36).slice(2, 8);
    val.setAttribute(`list`, listId);
    const dl = h(`datalist`, box, { attrs: { id: listId } });
    for (const [v] of [...ctx.host.engine.propertyValues(key).entries()].sort((a, b) => b[1] - a[1]).slice(0, 60)) h(`option`, dl, { attrs: { value: v } });
    sync = () => {
      const k = valueKind(`property`, op.value as Op);
      val.style.display = k === `none` ? `none` : ``;
      val.type = k === `date` ? `date` : k === `number` ? `number` : `text`;
    };
    sync();
    const add = h(`button`, box, { cls: `sp-pop-primary`, text: s(`add`) });
    const go = () => {
      const k = valueKind(`property`, op.value as Op);
      if (k !== `none` && !val.value.trim()) return;
      const c = makeCondition(`property`, op.value as Op, { key, ...(k !== `none` ? { value: val.value.trim() } : {}) });
      ctx.setConditions(addCondition(ctx.state().conditions, c, ctx.host.defaultJoin()));
      close();
    };
    add.addEventListener(`click`, go);
    val.addEventListener(`keydown`, (e) => {
      if (e.key === `Enter`) go();
    });
    autoFocus(val);
  };
  showKeys();
}

function notePicker(box: HTMLElement, ctx: MenuCtx, op: `linksTo` | `linkedFrom`, close: () => void): void {
  const input = textInput(box, s(`searchNote`));
  const listEl = div(box, `sp-pop-list`);
  let token = 0;
  const render = () => {
    const mine = ++token;
    void ctx.host.engine.search({ query: input.value, conditions: [], limit: 20, sort: input.value.trim() ? `relevance` : `modified` }).then((res) => {
      if (mine === token) fill(res);
    });
  };
  const fill = (res: SearchResponse) => {
    clear(listEl);
    for (const hit of res.hits) {
      const row = h(`div`, listEl, { cls: `sp-pop-row`, attrs: { tabindex: `0`, role: `option` } });
      span(row, `sp-pop-label`, hit.doc.name);
      span(row, `sp-pop-count`, hit.doc.ext);
      const pick = () => {
        ctx.setConditions(addCondition(ctx.state().conditions, makeCondition(`links`, op, { value: hit.doc.path }), ctx.host.defaultJoin()));
        close();
      };
      row.addEventListener(`click`, pick);
      row.addEventListener(`keydown`, (e) => {
        if (e.key === `Enter`) pick();
      });
    }
  };
  input.addEventListener(`input`, render);
  render();
  autoFocus(input);
}

/** Construit le contenu de la fenetre deroulante d un filtre. */
export function buildMenu(kind: FilterKind, box: HTMLElement, ctx: MenuCtx, close: () => void): void {
  const facets = ctx.host.engine.facets();
  switch (kind) {
    case `name`: {
      const op = opSelect(box, `name`, opsFor(`name`), s(`f_name`), `contains`);
      const val = textInput(box, s(`f_name`));
      const add = h(`button`, box, { cls: `sp-pop-primary`, text: s(`add`) });
      const go = () => {
        if (!val.value.trim()) return;
        ctx.setConditions(addCondition(ctx.state().conditions, makeCondition(`name`, op.value as Op, { value: val.value.trim() }), ctx.host.defaultJoin()));
        close();
      };
      add.addEventListener(`click`, go);
      val.addEventListener(`keydown`, (e) => {
        if (e.key === `Enter`) go();
      });
      autoFocus(val);
      break;
    }
    case `tag`:
      listMenu(box, ctx, toItems(facets.tags), `tag`, `is`, undefined, `#`);
      break;
    case `folder`:
      listMenu(box, ctx, toItems(facets.folders), `folder`, `contains`);
      break;
    case `ext`:
      listMenu(box, ctx, toItems(facets.exts), `ext`, `is`);
      break;
    case `bookmark`:
      simpleActions(box, [
        [s(`inBookmarks`), () => setCrit(ctx, close, makeCondition(`bookmark`, `isTrue`))],
        [s(`notInBookmarks`), () => setCrit(ctx, close, makeCondition(`bookmark`, `isFalse`))],
      ]);
      break;
    case `created`:
    case `modified`:
      dateRow(box, ctx, kind, close);
      break;
    case `property`:
      propertyMenu(box, ctx, close);
      break;
    case `links`:
      simpleActions(box, [
        [s(`orphanNotes`), () => setCrit(ctx, close, makeCondition(`links`, `orphan`), false)],
        [
          s(`linksToNote`),
          () => {
            clear(box);
            notePicker(box, ctx, `linksTo`, close);
          },
        ],
        [
          s(`linkedFromNote`),
          () => {
            clear(box);
            notePicker(box, ctx, `linkedFrom`, close);
          },
        ],
      ]);
      break;
  }
}

export const MENU_WIDTH: Partial<Record<FilterKind, number>> = { tag: 300, folder: 340, property: 320, links: 320 };
