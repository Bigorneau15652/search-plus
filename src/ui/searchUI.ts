import { invalidStem, joinPath, runMoves, splitPath, type RunReport } from "../core/bulk";
import { cycleMode, isCompleteDate, moveCondition, removeCondition, setMode, shiftCondition } from "../core/conditions";
import { toBaseFile } from "../core/base";
import { makeSnippet } from "../core/snippet";
import { searchKey, type SavedSearch } from "../core/favorites";
import type { Condition, Hit, Mode, SearchResponse, SortDir, SortKey, TextLevel } from "../core/types";
import { describeShort, describeParts, fieldLabel, readSentence } from "./describe";
import { btn, clear, div, h, ibtn, icon, span, type IconName } from "./dom";
import { GraphPanel } from "./graphPanel";
import { kindOf } from "./graphModel";
import type { PreviewHandle, UiHost, UiState } from "./host";
import { buildMenu, MENU_WIDTH, opSelect, opsFor, PopoverHost, valueKind, type FilterKind } from "./menus";
import { execute, isNote, moveDialog, propsDialog, renameDialog, tagsDialog, trashDialog, type BulkCtx } from "./bulkDialogs";
import { s, sf, sn } from "./strings";

const BADGES: Record<string, string> = { pdf: `PDF`, docx: `DOCX`, xlsx: `XLSX`, pptx: `PPTX`, md: `MD`, sketchnote: `SKETCH`, canvas: `CANVAS`, png: `IMG`, jpg: `IMG`, jpeg: `IMG` };
const BADGE_KIND: Record<string, string> = { pdf: `pdf`, docx: `doc`, xlsx: `xls`, pptx: `ppt`, md: `md` };

const FILTERS: FilterKind[] = [`name`, `tag`, `bookmark`, `folder`, `ext`, `created`, `modified`, `property`, `links`];

function badge(parent: HTMLElement, ext: string): void {
  span(parent, `sp-badge kind-` + (BADGE_KIND[ext] ?? `other`), BADGES[ext] ?? ext.toUpperCase().slice(0, 5));
}

function fmtDate(ms: number): string {
  return new Date(ms).toLocaleDateString(undefined, { day: `numeric`, month: `short`, year: `numeric` });
}

function fmtSize(n: number): string {
  if (n < 1024) return n + ` o`;
  if (n < 1024 * 1024) return Math.round(n / 1024) + ` Ko`;
  return (n / 1024 / 1024).toFixed(1).replace(`.`, `,`) + ` Mo`;
}

export function appendHighlighted(el: HTMLElement, text: string, ranges: Array<[number, number]>): void {
  let pos = 0;
  const doc = el.ownerDocument;
  for (const [a, b] of ranges) {
    if (a > pos) el.appendChild(doc.createTextNode(text.slice(pos, a)));
    h(`mark`, el, { cls: `sp-hl`, text: text.slice(a, b) });
    pos = b;
  }
  if (pos < text.length) el.appendChild(doc.createTextNode(text.slice(pos)));
}

/** Interface complete de recherche : champ, menus, lignes ET OU EXCLURE, resultats, apercu, graphique. */
export class SearchUI {
  readonly root: HTMLElement;
  private state: UiState;
  private input!: HTMLInputElement;
  private critEl!: HTMLElement;
  private starBtn!: HTMLElement;
  private favs: SavedSearch[] = [];
  private histTimer: number | null = null;
  private activeEl!: HTMLElement;
  private listEl!: HTMLElement;
  private previewEl!: HTMLElement;
  private footEl!: HTMLElement;
  private popovers: PopoverHost;
  private hits: Hit[] = [];
  private selected = -1;
  private dragId: string | null = null;
  private tab: `info` | `preview` = `info`;
  private viewPath = ``;
  private listPath = ``;
  private tabsEl!: HTMLElement;
  private graphZone!: HTMLElement;
  private graphBody!: HTMLElement;
  private graphSummary!: HTMLElement;
  private graphChevron!: SVGElement;
  private graphToggle!: HTMLElement;
  private graphOpen = false;
  private panel: GraphPanel | null = null;
  private panelRoot = `\u0000`;
  private graphHeight = 330;
  private previewHandle: PreviewHandle | null = null;
  private previewToken = 0;
  private busOff: (() => void) | null = null;
  private timer: number | null = null;
  private lastTerms: string[] = [];
  private checked = new Set<string>();
  private lastPick = -1;
  private selBarEl!: HTMLElement;
  private toastEl!: HTMLElement;
  private toastTimer: number | null = null;
  private readonly phone: boolean;
  /** Telephone : la fiche d un document couvre la liste. */
  private detail = false;
  private detailHead!: HTMLElement;

  constructor(parent: HTMLElement, private readonly host: UiHost, initial?: UiState) {
    this.state = initial ? { ...initial, conditions: [...initial.conditions] } : { query: ``, conditions: [], sort: `relevance`, level: `contains` };
    this.phone = host.phone === true;
    this.root = div(parent, `sp-ui` + (this.phone ? ` sp-phone` : ``) + (host.touch ? ` sp-touch` : ``));
    this.popovers = new PopoverHost(this.root);
    this.build();
    void this.refreshFavs();
    this.run();
    // quand l indexation se termine, la liste affichee est recalculee (la selection est conservee si possible)
    this.unsubscribe = host.engine.onSettled(() => this.run(true));
    this.busOff =
      host.bus?.subscribe({
        select: (p) => this.showFile(p),
        dock: () => {
          this.graphOpen = true;
          this.applyGraph();
        },
      }) ?? null;
  }

  focus(): void {
    if (this.host.touch) return;
    this.input.focus();
    this.input.select();
  }

  destroy(): void {
    this.unsubscribe?.();
    this.busOff?.();
    this.previewHandle?.dispose();
    this.panel?.destroy();
    if (this.timer !== null) window.clearTimeout(this.timer);
    if (this.toastTimer !== null) window.clearTimeout(this.toastTimer);
    this.flushHistory();
    this.popovers.close();
    this.root.remove();
  }

  getState(): UiState {
    return { query: this.state.query, conditions: [...this.state.conditions], sort: this.state.sort, sortDir: this.state.sortDir, level: this.state.level };
  }

  setState(next: UiState): void {
    this.state = { ...next, conditions: [...next.conditions] };
    this.input.value = this.state.query;
    this.syncQuery();
    this.levelSel.value = this.state.level;
    this.renderActive();
    this.run();
  }

  private levelSel!: HTMLSelectElement;

  private nameOf = (path: string): string => this.host.engine.get(path)?.name ?? path.slice(path.lastIndexOf(`/`) + 1).replace(/\.[^.]+$/, ``);

  private build(): void {
    const bar = div(this.root, `sp-bar`);
    if (this.phone && this.host.close) ibtn(bar, `sp-ghost sp-iconbtn`, s(`b_close`), `back`, 22, () => this.host.close?.());
    const field = this.phone ? div(bar, `sp-field`) : bar;
    const mag = span(field, `sp-bar-icon`);
    icon(mag, `search`, 20);
    this.input = h(`input`, field, { cls: `sp-input`, attrs: { type: `text`, placeholder: this.phone ? s(`placeholderShort`) : s(`placeholder`), "aria-label": s(`placeholder`), spellcheck: `false` } });
    this.input.value = this.state.query;
    this.syncQuery();
    this.input.addEventListener(`input`, () => {
      this.state.query = this.input.value;
      this.syncQuery();
      if (this.timer !== null) window.clearTimeout(this.timer);
      this.timer = window.setTimeout(() => this.run(), 120);
    });
    this.input.addEventListener(`keydown`, (e) => this.onKey(e));
    if (this.phone) {
      ibtn(field, `sp-ghost sp-iconbtn sp-clearq`, s(`clearQuery`), `close`, 14, () => {
        this.input.value = this.state.query = ``;
        this.syncQuery();
        this.run();
      });
    }

    // sur telephone, ces commandes sont regroupees dans le menu a trois points : elles restent hors ecran
    const tools = this.phone ? div(null) : bar;
    this.levelSel = h(`select`, tools, { cls: `sp-level`, attrs: { "aria-label": s(`levelLabel`) } });
    for (const lv of [`contains`, `is`, `isExact`] as TextLevel[]) {
      const o = h(`option`, this.levelSel, { text: s(lv), attrs: { value: lv, title: s(`tip_lvl_` + lv) } });
      if (lv === this.state.level) o.selected = true;
    }
    this.levelSel.title = s(`tip_lvl_` + this.state.level);
    this.levelSel.addEventListener(`change`, () => {
      this.state.level = this.levelSel.value as TextLevel;
      this.levelSel.title = s(`tip_lvl_` + this.state.level);
      this.run();
      this.renderStar();
    });

    this.starBtn = h(`button`, tools, { cls: `sp-ghost sp-iconbtn sp-star`, title: s(`favAdd`) });
    this.starBtn.addEventListener(`click`, () => void this.toggleFavorite());
    const listBtn = h(`button`, tools, { cls: `sp-ghost sp-iconbtn`, title: s(`favList`), attrs: { "aria-haspopup": `dialog`, "aria-expanded": `false` } });
    icon(listBtn, `list`, 15);
    listBtn.addEventListener(`click`, () => this.popovers.show(listBtn, (box) => this.buildFavForm(box), 420, `right`));
    const histBtn = h(`button`, tools, { cls: `sp-ghost sp-iconbtn`, title: s(`histTitle`), attrs: { "aria-haspopup": `dialog`, "aria-expanded": `false` } });
    icon(histBtn, `chevron`, 14);
    histBtn.addEventListener(`click`, () => this.popovers.show(histBtn, (box) => this.buildHistory(box), 520, `right`));
    if (this.host.detach) {
      ibtn(bar, `sp-ghost sp-iconbtn`, s(`detach`), `popout`, 16, () => this.host.detach?.(this.getState()));
    }

    if (this.phone) {
      const opt: HTMLElement = ibtn(bar, `sp-ghost sp-iconbtn`, s(`options`), `more`, 20, () => this.popovers.show(opt, (box) => this.buildOptions(box)));
    }

    this.critEl = h(`div`, this.root, { cls: `sp-crit`, attrs: { role: `toolbar` } });
    this.activeEl = div(this.root, `sp-active`);
    this.selBarEl = div(this.root, `sp-selbar sp-hidden`);
    // sur telephone, le nombre de resultats est au-dessus de la liste
    if (this.phone) this.footEl = div(this.root, `sp-foot`);
    const body = div(this.root, `sp-main`);
    this.listEl = h(`div`, body, { cls: `sp-list`, attrs: { role: `listbox` } });
    // toucher la liste ferme le clavier
    if (this.host.touch) this.listEl.addEventListener(`touchstart`, () => this.input.blur(), { passive: true });
    const right = div(body, `sp-right`);
    this.detailHead = div(right, `sp-dhead`);
    this.tabsEl = h(`div`, right, { cls: `sp-rtabs`, attrs: { role: `tablist` } });
    this.previewEl = div(right, `sp-preview`);
    this.buildGraphZone(right);
    if (!this.phone) this.footEl = div(this.root, `sp-foot`);
    this.toastEl = h(`div`, this.root, { cls: `sp-toast`, attrs: { role: `status` } });
    this.renderActive();
    this.renderStar();
  }

  private syncQuery(): void {
    this.root.classList.toggle(`has-query`, this.input.value !== ``);
  }

  private backRow(parent: HTMLElement, label: string, go: () => void): void {
    const b = btn(parent, `sp-menu-item sp-back`, ``, go);
    icon(b, `back`, 16);
    span(b, undefined, label);
  }

  /** Telephone : le bouton a trois points regroupe les commandes de la barre. */
  private buildOptions(box: HTMLElement): void {
    clear(box);
    box.classList.add(`sp-menu`);
    div(box, `sp-pop-title`, s(`levelLabel`));
    const seg = div(box, `sp-seg`);
    for (const lv of [`contains`, `is`, `isExact`] as TextLevel[]) {
      btn(seg, lv === this.state.level ? `is-on` : ``, s(lv), () => {
        this.state.level = this.levelSel.value = lv;
        this.run();
        this.buildOptions(box);
      });
    }
    const item = (label: string, name: IconName, go: () => void, value = ``) => {
      const b = btn(box, `sp-menu-item`, ``, go);
      icon(b, name, 17);
      span(b, undefined, label);
      if (value) span(b, `sp-menu-val`, value);
    };
    const open = (label: string, build: (el: HTMLElement) => void) => () => {
      clear(box);
      box.classList.remove(`sp-menu`);
      this.backRow(box, label, () => this.buildOptions(box));
      build(div(box));
    };
    item(s(`sortBtn`), `sort`, open(s(`sortBtn`), (el) => this.buildSort(el)), s(`s_` + this.state.sort).replace(/^./, (m) => m.toUpperCase()));
    item(s(`favHistory`), `list`, open(s(`favHistory`), (el) => {
      this.buildFavForm(div(el));
      this.buildHistory(div(el));
    }));
    const fav = this.favOf(this.current());
    item(fav ? s(`favRemove`) : s(`favSave`), fav ? `star` : `starOutline`, () => {
      this.popovers.close();
      void this.toggleFavorite().then(() => this.toast(fav ? s(`favRemoved`) : s(`favSaved`)));
    });
    if (this.state.conditions.length === 0) return;
    div(box, `sp-menu-sep`);
    item(s(`clearAll`), `close`, () => {
      this.popovers.close();
      this.setConditions([]);
    });
    item(s(`exportBase`), `popout`, () => {
      this.popovers.close();
      this.exportBase();
    });
  }

  private exportBase(): void {
    void this.host.exportBase(toBaseFile(this.state.conditions, { name: `Search Plus`, query: this.state.query }), `Search Plus`);
  }

  private menuCtx() {
    return {
      root: this.root,
      host: this.host,
      state: () => this.state,
      setConditions: (list: Condition[]) => {
        this.state.conditions = list;
        this.renderActive();
        this.run();
      },
    };
  }

  private setConditions(list: Condition[]): void {
    this.menuCtx().setConditions(list);
  }

  /** Ligne de criteres : pastilles, Trier, Nouveau, Criteres avances. */
  private renderCrit(): void {
    clear(this.critEl);
    const chips = div(this.critEl, `sp-chips`);
    for (const c of this.state.conditions) {
      const chip = h(`span`, chips, { cls: `sp-chip mode-` + c.mode.toLowerCase() + (c.off ? ` is-off` : ``), attrs: { draggable: String(!this.host.touch), "data-id": c.id } });
      btn(chip, `sp-chip-mode`, c.mode === `NOT` ? s(`not`) : c.mode === `OR` ? s(`or`) : s(`and`), () => this.setConditions(cycleMode(this.state.conditions, c.id)), s(`clickModeHint`));
      const body = h(`button`, chip, { cls: `sp-chip-body`, title: c.off ? s(`chipOn`) : s(`chipOff`), attrs: { "aria-pressed": String(!c.off) } });
      const parts = describeParts(c, this.nameOf);
      if (parts.field) span(body, `sp-cp-field`, parts.field);
      if (parts.op) span(body, `sp-cp-op`, parts.op);
      if (parts.value) span(body, `sp-cp-value`, parts.value);
      body.addEventListener(`click`, () => this.setConditions(this.state.conditions.map((x) => (x.id === c.id ? { ...x, off: !x.off } : x))));
      const more = h(`button`, chip, { cls: `sp-chip-more`, title: s(`moreTitle`), attrs: { "aria-haspopup": `dialog`, "aria-expanded": `false` } });
      icon(more, `more`, 14);
      more.addEventListener(`click`, () => this.popovers.show(more, (box) => this.buildEdit(box, c.id), 300));
      const x = h(`button`, chip, { cls: `sp-chip-x`, title: s(`remove`) });
      icon(x, `close`, 9);
      x.addEventListener(`click`, () => this.setConditions(removeCondition(this.state.conditions, c.id)));
      // au doigt, le glissement fait defiler la ligne : l ordre se change dans la fenetre du critere
      if (!this.host.touch) this.bindDrag(chip, c.id, chips);
    }
    this.bindChipsDrag(chips);
    const right = div(this.critEl, `sp-crit-actions`);
    if (!this.phone) {
      const tri = h(`button`, right, { cls: `sp-fbtn`, attrs: { "aria-haspopup": `dialog`, "aria-expanded": `false` } });
      icon(tri, `sort`, 15);
      h(`span`, tri, { text: s(`sortBtn`) });
      tri.addEventListener(`click`, () => this.popovers.show(tri, (box) => this.buildSort(box), 230, `right`));
    }
    const nouv = h(`button`, right, { cls: `sp-fbtn sp-plus`, title: s(`newCrit`), attrs: { "aria-haspopup": `dialog`, "aria-expanded": `false` } });
    icon(nouv, `plus`, 13);
    if (!this.phone) h(`span`, nouv, { text: s(`newCrit`) });
    nouv.addEventListener(`click`, () => this.popovers.show(nouv, (box) => this.buildNew(box), 220, `right`));
  }

  /** Menu « Nouveau » : liste des types de criteres, avec un sous-menu qui s ouvre a gauche. */
  private buildNew(box: HTMLElement): void {
    box.classList.add(`sp-cascade`);
    const sub = h(`div`, box, { cls: `sp-sub`, attrs: { role: `dialog` } });
    sub.classList.add(`sp-hidden`);
    const rows: HTMLElement[] = [];
    for (const kind of FILTERS) {
      const row = h(`button`, box, { cls: `sp-pop-action sp-pop-cascade`, attrs: { "data-kind": kind, "aria-haspopup": `dialog` } });
      h(`span`, row, { text: s(`f_` + kind) });
      icon(row, `chevron`, 11).classList.add(`is-right`);
      rows.push(row);
      row.addEventListener(`click`, () => {
        for (const r of rows) r.classList.toggle(`is-selected`, r === row);
        clear(sub);
        sub.classList.remove(`sp-hidden`);
        let target: HTMLElement = sub;
        if (this.phone) {
          // le sous-menu remplace la liste des types, avec une ligne de retour
          box.classList.add(`sp-drill`);
          this.backRow(sub, s(`f_` + kind), () => {
            box.classList.remove(`sp-drill`);
            sub.classList.add(`sp-hidden`);
            clear(sub);
          });
          target = div(sub);
        } else {
          sub.style.width = (MENU_WIDTH[kind] ?? 300) + `px`;
        }
        buildMenu(kind, target, this.menuCtx(), () => this.popovers.close());
      });
    }
  }

  private buildSort(box: HTMLElement): void {
    const keys: SortKey[] = [`relevance`, `name`, `modified`, `created`, `size`, `ext`];
    const render = () => {
      clear(box);
      const row = (selected: boolean, label: string, pick: () => void) => {
        const b = h(`button`, box, { cls: `sp-pop-action sp-pop-check` + (selected ? ` is-selected` : ``), attrs: { "aria-pressed": String(selected) } });
        const slot = span(b, `sp-check-slot`);
        if (selected) icon(slot, `check`, 12);
        span(b, undefined, label);
        b.addEventListener(`click`, () => {
          pick();
          this.run();
          render();
        });
      };
      for (const k of keys) {
        row(k === this.state.sort, s(`s_` + k).replace(/^./, (m) => m.toUpperCase()), () => {
          this.state.sort = k;
          this.state.sortDir = undefined;
        });
      }
      div(box, `sp-pop-sep`);
      const cur: SortDir = this.state.sortDir ?? (this.state.sort === `name` || this.state.sort === `ext` ? `asc` : `desc`);
      for (const d of [`desc`, `asc`] as SortDir[]) {
        row(d === cur, d === `desc` ? s(`dirDesc`) : s(`dirAsc`), () => {
          this.state.sortDir = d;
        });
      }
    };
    render();
  }

  private renderActive(): void {
    this.renderCrit();
    clear(this.activeEl);
    const list = this.state.conditions;
    this.activeEl.classList.toggle(`is-empty`, list.length === 0);
    if (list.length === 0) return;
    const row = div(this.activeEl, `sp-read-row`);
    const read = div(row, `sp-read sp-read-line`);
    span(read, `sp-read-label`, s(`reading`) + ` : `);
    for (const seg of readSentence(list, this.nameOf)) span(read, `seg-` + seg.kind, seg.text);
    btn(row, `sp-linkbtn`, s(`clearAll`), () => this.setConditions([]));
    btn(row, `sp-linkbtn is-accent`, s(`exportBase`), () => this.exportBase());
    div(this.activeEl, `sp-read-hint`, s(`chipHint`));
  }

  /** Glisser-deposer : la pastille saisie est retiree de la ligne et les autres s ecartent pour laisser un espace. */
  private snapshot: Array<{ id: string; el: HTMLElement; rect: DOMRect }> = [];
  private gapEl: HTMLElement | null = null;
  private gapIndex = -1;

  private bindDrag(chip: HTMLElement, id: string, chips: HTMLElement): void {
    chip.addEventListener(`dragstart`, (e) => {
      this.dragId = id;
      e.dataTransfer?.setData(`text/plain`, id);
      if (e.dataTransfer) e.dataTransfer.effectAllowed = `move`;
      const width = chip.getBoundingClientRect().width;
      chips.style.setProperty(`--sp-gap`, width + `px`);
      // Le retrait de la pastille doit se faire apres la prise en compte du glisser par le navigateur.
      window.setTimeout(() => {
        if (this.dragId !== id) return;
        chip.classList.add(`is-lifted`);
        this.snapshot = Array.from(chips.querySelectorAll<HTMLElement>(`.sp-chip`))
          .filter((el) => el !== chip)
          .map((el) => ({ id: el.dataset.id ?? ``, el, rect: el.getBoundingClientRect() }));
      }, 0);
    });
    chip.addEventListener(`dragend`, () => {
      this.dragId = null;
      this.removeGap();
      chip.classList.remove(`is-lifted`);
    });
  }

  private removeGap(): void {
    this.gapEl?.remove();
    this.gapEl = null;
    this.gapIndex = -1;
    this.snapshot = [];
  }

  /** Position d insertion d apres les positions des pastilles au debut du deplacement. */
  private insertIndex(x: number, y: number): number {
    for (let k = 0; k < this.snapshot.length; k++) {
      const r = this.snapshot[k].rect;
      if (y < r.top || (y <= r.bottom && x < r.left + r.width / 2)) return k;
    }
    return this.snapshot.length;
  }

  private bindChipsDrag(chips: HTMLElement): void {
    chips.addEventListener(`dragover`, (e) => {
      if (this.dragId === null || this.snapshot.length === 0) return;
      e.preventDefault();
      const k = this.insertIndex(e.clientX, e.clientY);
      if (k === this.gapIndex && this.gapEl) return;
      this.gapIndex = k;
      const before = k < this.snapshot.length ? this.snapshot[k].el : null;
      if (!this.gapEl) this.gapEl = span(null, `sp-chip-gap`);
      chips.insertBefore(this.gapEl, before);
      const gap = this.gapEl;
      gap.classList.remove(`is-open`);
      void gap.offsetWidth;
      gap.classList.add(`is-open`);
    });
    chips.addEventListener(`dragleave`, (e) => {
      // On ne retire l espace que si le pointeur est reellement sorti de la ligne (les dragleave internes sont ignores).
      const r = chips.getBoundingClientRect();
      if (e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom) return;
      this.gapEl?.remove();
      this.gapEl = null;
      this.gapIndex = -1;
    });
    chips.addEventListener(`drop`, (e) => {
      e.preventDefault();
      const from = this.dragId;
      const k = this.gapIndex >= 0 ? this.gapIndex : this.insertIndex(e.clientX, e.clientY);
      const snap = this.snapshot;
      this.dragId = null;
      this.removeGap();
      if (from === null || snap.length === 0) return;
      const target = k < snap.length ? snap[k] : snap[snap.length - 1];
      this.setConditions(moveCondition(this.state.conditions, from, target.id, k >= snap.length));
    });
  }

  /** Fenetre « Modifier le critere » : combinaison, comparaison, valeur, deplacement. */
  private buildEdit(box: HTMLElement, id: string): void {
    const render = () => {
      clear(box);
      const list = this.state.conditions;
      const idx = list.findIndex((x) => x.id === id);
      const c = list[idx];
      if (!c) {
        this.popovers.close();
        return;
      }
      // redraw = false pour une saisie de valeur : reconstruire la fenetre a chaque chiffre ferait perdre la saisie en cours.
      const update = (patch: Partial<Condition>, redraw = true) => {
        this.setConditions(this.state.conditions.map((x) => (x.id === id ? { ...x, ...patch } : x)));
        if (redraw) render();
      };
      div(box, `sp-pop-title`, s(`editCrit`) + ` : ` + fieldLabel(c));

      div(box, `sp-pop-sep`, s(`combination`));
      const seg = h(`div`, box, { cls: `sp-seg sp-modeseg`, attrs: { role: `group` } });
      const firstPositive = list.findIndex((x) => x.mode !== `NOT`) === idx;
      for (const m of [`AND`, `OR`, `NOT`] as Mode[]) {
        const blocked = m === `OR` && firstPositive;
        const b = h(`button`, seg, { cls: `mode-` + m.toLowerCase() + (c.mode === m ? ` is-on` : ``), text: m === `AND` ? s(`and`) : m === `OR` ? s(`or`) : s(`not`), title: blocked ? s(`modeTip_firstOr`) : s(`modeTip_` + m), attrs: { "aria-pressed": String(c.mode === m) } });
        if (blocked) b.setAttribute(`disabled`, `true`);
        b.addEventListener(`click`, () => {
          this.setConditions(setMode(this.state.conditions, id, m));
          render();
        });
      }
      div(box, `sp-pop-hint`, c.mode === `OR` && firstPositive ? s(`modeTip_firstOr`) : s(`modeTip_` + c.mode));

      const ops = opsFor(c.field);
      if (ops.length > 1) {
        div(box, `sp-pop-sep`, s(`comparison`));
        opSelect(box, c.field, ops, s(`comparison`), c.op, (op) => {
          if (op === c.op) return;
          const reset = valueKind(c.field, op) !== valueKind(c.field, c.op);
          update({ op, ...(reset ? { value: ``, value2: `` } : {}) });
        });
      }

      const kind = valueKind(c.field, c.op);
      if (kind !== `none`) {
        div(box, `sp-pop-sep`, s(`valueLbl`));
        if (kind === `path`) {
          div(box, `sp-line-value`, this.nameOf(c.value ?? ``));
        } else {
          const type = kind === `date` ? `date` : kind === `number` || kind === `days` ? `number` : `text`;
          const inp = h(`input`, box, { cls: `sp-pop-input`, attrs: { type, "aria-label": s(`valueLbl`) } });
          inp.value = c.field === `tag` ? (c.value ?? ``).replace(/^#/, ``) : (c.value ?? ``);
          const apply = () => {
            const v = inp.value.trim();
            if (kind === `date` && !isCompleteDate(v)) return;
            update({ value: v }, false);
          };
          inp.addEventListener(`change`, apply);
          inp.addEventListener(`keydown`, (e) => {
            if (e.key === `Enter`) apply();
          });
          if (c.op === `between`) {
            div(box, `sp-pop-hint`, s(`and2`));
            const i2 = h(`input`, box, { cls: `sp-pop-input`, attrs: { type: `date`, "aria-label": s(`valueLbl`) } });
            i2.value = c.value2 ?? ``;
            i2.addEventListener(`change`, () => {
              if (isCompleteDate(i2.value)) update({ value2: i2.value }, false);
            });
          }
        }
      }

      div(box, `sp-pop-sep`);
      const moves = div(box, `sp-modeseg-row`);
      const earlier = h(`button`, moves, { cls: `sp-btn`, text: `← ` + s(`moveEarlier`) });
      const later = h(`button`, moves, { cls: `sp-btn`, text: s(`moveLater`) + ` →` });
      if (idx === 0) earlier.setAttribute(`disabled`, `true`);
      if (idx === list.length - 1) later.setAttribute(`disabled`, `true`);
      earlier.addEventListener(`click`, () => {
        this.setConditions(shiftCondition(this.state.conditions, id, -1));
        render();
      });
      later.addEventListener(`click`, () => {
        this.setConditions(shiftCondition(this.state.conditions, id, 1));
        render();
      });
    };
    render();
  }

  private async refreshFavs(): Promise<void> {
    try {
      this.favs = await this.host.favorites();
    } catch {
      this.favs = [];
    }
    this.renderStar();
  }

  private current(name = ``): SavedSearch {
    return { name, query: this.state.query, conditions: this.state.conditions.map((c) => ({ ...c })), level: this.state.level, sort: this.state.sort, ...(this.state.sortDir ? { sortDir: this.state.sortDir } : {}) };
  }

  /** Nom automatique d un favori : la recherche puis ses premiers criteres. */
  private autoName(entry: SavedSearch = this.current()): string {
    const base = entry.query.trim() || s(`allFiles`);
    const crit = entry.conditions.slice(0, 3).map((c) => describeShort(c, this.nameOf)).join(`, `);
    let name = crit ? base + ` : ` + crit : base;
    if (name.length > 70) name = name.slice(0, 69).trimEnd() + `…`;
    const taken = new Set(this.favs.map((f) => f.name));
    let out = name;
    for (let i = 2; taken.has(out); i++) out = name + ` (` + i + `)`;
    return out;
  }

  /** Etoile : un clic ajoute la recherche en cours aux favoris, un second clic la retire. */
  private async toggleFavorite(): Promise<void> {
    await this.refreshFavs();
    const existing = this.favOf(this.current());
    if (existing) await this.host.removeFavorite(existing.name);
    else await this.host.saveFavorite(this.current(this.autoName()));
    await this.refreshFavs();
  }

  private favOf(entry: SavedSearch): SavedSearch | undefined {
    const key = searchKey(entry);
    return this.favs.find((f) => searchKey(f) === key);
  }

  private renderStar(): void {
    if (!this.starBtn) return;
    clear(this.starBtn);
    const on = this.favOf(this.current()) !== undefined;
    icon(this.starBtn, on ? `star` : `starOutline`, 16);
    this.starBtn.classList.toggle(`is-fav`, on);
    this.starBtn.title = on ? s(`favRemove`) : s(`favAdd`);
    this.starBtn.setAttribute(`aria-pressed`, String(on));
  }

  private apply(item: SavedSearch): void {
    this.popovers.close();
    this.setState({ query: item.query, conditions: item.conditions.map((c) => ({ ...c })), sort: item.sort, sortDir: item.sortDir, level: item.level });
  }

  /** Texte d une ligne de liste : le nom ou la recherche en gras, les criteres en plus clair, sur une ligne (deux au maximum). */
  private entryLabel(row: HTMLElement, it: SavedSearch, bold: string, lightExtra: string): HTMLElement {
    const label = h(`button`, row, { cls: `sp-hist-label sp-bare` });
    const outer = span(label, `sp-hist-text`);
    // Un seul enfant : dans une boite a coupure de lignes, chaque enfant serait sinon empile comme un bloc.
    const text = span(outer, `sp-hist-in`);
    h(`strong`, text, { text: bold });
    const crit = it.conditions.length > 0 ? it.conditions.map((c) => describeShort(c, this.nameOf)).join(` · `) : ``;
    const lvl = it.level !== `contains` ? s(it.level) : ``;
    const light = [lightExtra, lvl, crit].filter((x) => x !== ``).join(` · `);
    if (light) span(text, `sp-hist-crit`, `  ` + light);
    return label;
  }

  /** Liste des favoris : ouvrir, renommer, supprimer. */
  private buildFavForm(box: HTMLElement): void {
    box.classList.add(`sp-pop-hist`);
    const render = () => {
      clear(box);
      div(box, `sp-pop-title`, s(`favMine`));
      if (this.favs.length === 0) div(box, `sp-pop-empty`, s(`favNone`));
      for (const fav of this.favs) this.favRow(box, fav, render);
      if (this.favs.length > 0) div(box, `sp-pop-tip`, s(`favManageHint`));
    };
    render();
    // Relit le fichier a l ouverture : il a pu etre modifie depuis Obsidian.
    void this.refreshFavs().then(() => {
      if (box.isConnected && !box.querySelector(`.sp-hist-row input`)) render();
    });
  }

  /** Une ligne de favori : ouvrir, renommer, supprimer (avec confirmation). */
  private favRow(box: HTMLElement, fav: SavedSearch, render: () => void): void {
    const row = div(box, `sp-hist-row`);
    const label = this.entryLabel(row, fav, fav.name, fav.query.trim() || s(`allFiles`));
    label.addEventListener(`click`, () => this.apply(fav));
    ibtn(row, `sp-hist-star sp-bare`, s(`favRename`), `edit`, 14, () => {
      clear(row);
      const input = h(`input`, row, { cls: `sp-pop-input`, attrs: { type: `text`, "aria-label": s(`favName`) } });
      input.value = fav.name;
      const go = async () => {
        const name = input.value.trim();
        if (!name) return;
        if (name !== fav.name && this.favs.some((f) => f.name === name)) {
          input.title = s(`favExists`);
          input.classList.add(`is-invalid`);
          return;
        }
        if (name !== fav.name) await this.host.renameFavorite(fav.name, name);
        await this.refreshFavs();
        render();
      };
      btn(row, `sp-pop-primary sp-hist-ok`, s(`save`), () => void go());
      input.addEventListener(`keydown`, (e) => {
        const k = e.key;
        if (k === `Enter`) void go();
        if (k === `Escape`) {
          e.stopPropagation();
          render();
        }
      });
      input.focus();
      input.select();
    });
    ibtn(row, `sp-hist-star sp-bare`, s(`favDelete`), `trash`, 14, () => {
      clear(row);
      span(row, `sp-hist-ask`, s(`favDeleteAsk`) + ` ` + fav.name);
      btn(row, `sp-pop-primary sp-hist-ok`, s(`favYes`), () => {
        void (async () => {
          await this.host.removeFavorite(fav.name);
          await this.refreshFavs();
          render();
        })();
      });
      btn(row, `sp-pop-action sp-hist-ok`, s(`favNo`), () => render()).focus();
    });
  }

  /** Triangle du champ : les dix dernieres recherches, de la plus recente a la plus ancienne. */
  private buildHistory(box: HTMLElement): void {
    box.classList.add(`sp-pop-hist`);
    const render = () => {
      clear(box);
      const items = this.host.history();
      if (items.length === 0) div(box, `sp-pop-empty`, s(`histEmpty`));
      for (const it of items) {
        const fav = this.favOf(it);
        const row = div(box, `sp-hist-row`);
        ibtn(row, `sp-hist-star sp-bare` + (fav ? ` is-fav` : ``), fav ? s(`favRemove`) : s(`favAdd`), fav ? `star` : `starOutline`, 14, (ev) => {
          ev.stopPropagation();
          void (async () => {
            if (fav) await this.host.removeFavorite(fav.name);
            else await this.host.saveFavorite({ ...it, name: this.autoName(it) });
            await this.refreshFavs();
            render();
          })();
        });
        const label = this.entryLabel(row, it, it.query.trim() || `(` + s(`allFiles`) + `)`, ``);
        label.addEventListener(`click`, () => this.apply(it));
      }
      if (items.length > 0) div(box, `sp-pop-tip`, s(`histHint`));
    };
    render();
  }

  private scheduleHistory(): void {
    if (this.histTimer !== null) window.clearTimeout(this.histTimer);
    this.histTimer = window.setTimeout(() => this.flushHistory(), 1500);
  }

  private flushHistory(): void {
    if (this.histTimer !== null) window.clearTimeout(this.histTimer);
    this.histTimer = null;
    if (this.state.query.trim() === `` && this.state.conditions.length === 0) return;
    this.host.pushHistory(this.current());
  }

  private runToken = 0;
  private unsubscribe: (() => void) | null = null;

  /** `keep` : la liste est recalculee apres une mise a jour de l index, les documents coches restent coches. */
  run(keep = false): void {
    const token = ++this.runToken;
    const req = { query: this.state.query, conditions: this.state.conditions, limit: this.host.maxResults(), sort: this.state.sort, sortDir: this.state.sortDir, textLevel: this.state.level };
    void this.host.engine.search(req).then((res) => {
      // une reponse arrivee apres une recherche plus recente est ignoree
      if (token === this.runToken) this.showResults(res, keep);
    });
  }

  /** La liste doit etre recalculee des que le renommage en cours est termine. */
  private pendingRefresh = false;

  private showResults(res: SearchResponse, keep: boolean): void {
    this.pendingRefresh = keep && this.listEl.querySelector(`.sp-rename`) !== null;
    if (this.pendingRefresh) return;
    const before = keep ? this.hits[this.selected]?.doc.path : undefined;
    const previous = keep ? { row: this.selected, rows: this.rendered, scroll: this.listEl.scrollTop } : null;
    this.hits = res.hits;
    if (keep) {
      const here = new Set(res.hits.map((x) => x.doc.path));
      for (const p of [...this.checked]) if (!here.has(p)) this.checked.delete(p);
    } else {
      this.checked.clear();
      this.setDetail(false);
    }
    this.lastPick = -1;
    this.renderSelBar();
    this.lastTerms = [...new Set(res.hits.flatMap((x) => x.terms))];
    const found = this.hits.findIndex((x) => x.doc.path === before);
    this.selected = found >= 0 ? found : Math.min(Math.max(previous?.row ?? 0, 0), this.hits.length - 1);
    this.renderList();
    if (previous) {
      this.renderUpTo(Math.max(previous.rows, this.selected + 1));
      this.listEl.scrollTop = previous.scroll;
    }
    // le document dont la fiche est ouverte a disparu : retour a la liste
    if (this.detail && found < 0) this.setDetail(false);
    // meme fichier selectionne : le volet de droite et le graphique restent en place
    if (previous && found >= 0) this.refreshRight();
    else this.selectionChanged();
    this.renderStar();
    if (!previous) this.scheduleHistory();
    clear(this.footEl);
    const count = `${res.total} ${res.total > 1 ? s(`results`) : s(`result`)} ${s(`of`)} ${this.host.engine.size} ${s(`files`)}`;
    span(this.footEl, `sp-foot-info`, this.phone ? count : `${count} · ${Math.round(res.elapsedMs)} ms`);
    if (this.phone) return;
    span(this.footEl, `sp-grow`);
    const hints = span(this.footEl, `sp-hints`);
    for (const [k, label] of [
      [`↑↓`, s(`hintNav`)],
      [s(`keyEnter`), s(`hintOpen`)],
      [`Ctrl + ` + s(`keyEnter`), s(`hintTab`)],
    ]) {
      h(`kbd`, hints, { text: k });
      hints.appendChild(hints.ownerDocument.createTextNode(label + ` `));
    }
  }

  private listToken = 0;
  private rendered = 0;
  private static readonly FIRST_ROWS = 25;
  private static readonly CHUNK_ROWS = 25;

  /** Affiche les premieres lignes tout de suite, puis le reste par petits lots pour ne pas bloquer l interface. */
  private renderList(): void {
    clear(this.listEl);
    this.rendered = 0;
    const token = ++this.listToken;
    if (this.hits.length === 0) {
      div(this.listEl, `sp-empty`, s(`noResult`));
      return;
    }
    this.renderUpTo(SearchUI.FIRST_ROWS);
    const win = this.root.ownerDocument.defaultView;
    const later = (fn: () => void) => (win?.requestAnimationFrame ? win.requestAnimationFrame(() => fn()) : void window.setTimeout(fn, 16));
    const next = () => {
      if (token !== this.listToken || this.rendered >= this.hits.length) return;
      this.renderUpTo(this.rendered + SearchUI.CHUNK_ROWS);
      later(next);
    };
    if (this.rendered < this.hits.length) later(next);
  }

  /** Construit les lignes manquantes jusqu a la ligne n (exclue). */
  private renderUpTo(n: number): void {
    const end = Math.min(n, this.hits.length);
    for (let i = this.rendered; i < end; i++) this.renderRow(this.hits[i], i);
    this.rendered = Math.max(this.rendered, end);
  }

  private renderRow(hit: Hit, i: number): void {
    const path = hit.doc.path;
    const on = this.checked.has(path);
    const row = h(`div`, this.listEl, { cls: `sp-row` + (i === this.selected ? ` is-selected` : ``) + (on ? ` is-checked` : ``), attrs: { role: `option`, "aria-selected": String(i === this.selected), "data-i": String(i) } });
    const bulk = this.host.bulk;
    if (bulk) {
      const cb = h(`input`, row, { cls: `sp-pick`, attrs: { type: `checkbox`, "aria-label": s(`b_pick`) } });
      cb.checked = on;
      cb.addEventListener(`click`, (e) => {
        e.stopPropagation();
        this.pick(i, cb.checked, e.shiftKey);
      });
    }
    badge(row, hit.doc.ext);
    const body = div(row, `sp-body`);
    const head = div(body, `sp-title-row`);
    span(head, `sp-title`, hit.doc.name);
    if (hit.doc.bookmarked) {
      const st = h(`span`, head, { cls: `sp-star`, title: s(`bookmark`) });
      icon(st, `star`, 13);
    }
    const meta = div(body, `sp-meta`);
    h(`span`, meta, { text: hit.doc.folder || `/` });
    if (hit.doc.tags.length) span(meta, `sp-tags`, hit.doc.tags.slice(0, 4).map((t) => `#` + t).join(` `));
    h(`span`, meta, { text: fmtDate(hit.doc.mtime) });
    if (hit.snippet.text) appendHighlighted(div(body, `sp-snippet`), hit.snippet.text, hit.snippet.ranges);
    if (bulk) {
      ibtn(row, `sp-ghost sp-iconbtn sp-dots`, s(`b_rowActions`), `more`, 16, (e) => {
        e.stopPropagation();
        this.rowMenu(e.currentTarget as HTMLElement, path);
      });
    }
    row.addEventListener(`click`, (e) => {
      if (this.phone) {
        this.openDetail(i);
        return;
      }
      this.choose(i);
      if (this.host.touch) this.input.blur();
      else this.input.focus({ preventScroll: true });
      if ((e as MouseEvent).detail >= 2) this.openSelected((e as MouseEvent).ctrlKey || (e as MouseEvent).metaKey);
    });
  }

  private choose(i: number, scroll = false): void {
    if (i < 0 || i >= this.hits.length || i === this.selected) return;
    this.renderUpTo(i + 1);
    const rows = this.listEl.children;
    rows[this.selected]?.classList.remove(`is-selected`);
    rows[this.selected]?.setAttribute(`aria-selected`, `false`);
    this.selected = i;
    rows[i]?.classList.add(`is-selected`);
    rows[i]?.setAttribute(`aria-selected`, `true`);
    if (scroll) (rows[i] as HTMLElement | undefined)?.scrollIntoView?.({ block: `nearest` });
    this.selectionChanged();
  }

  /* ------------------------------------------------------------ fiche en plein ecran (telephone) */

  private setDetail(on: boolean): void {
    this.detail = on;
    this.root.classList.toggle(`sp-detail`, on);
  }

  private openDetail(i: number): void {
    this.input.blur();
    this.setDetail(true);
    if (i === this.selected) this.selectionChanged();
    else this.choose(i);
  }

  private closeDetail(): void {
    this.popovers.close();
    this.graphOpen = false;
    this.applyGraph();
    this.setDetail(false);
    this.selectionChanged();
  }

  private renderDetailHead(path: string): void {
    ibtn(this.detailHead, `sp-ghost sp-iconbtn`, s(`back`), `back`, 22, () => this.closeDetail());
    const doc = this.host.engine.get(path);
    if (doc) badge(this.detailHead, doc.ext);
    span(this.detailHead, `sp-dhead-title`, this.nameOf(path));
    if (doc && this.host.bulk) {
      const dots: HTMLElement = ibtn(this.detailHead, `sp-ghost sp-iconbtn`, s(`b_rowActions`), `more`, 20, () => this.rowMenu(dots, path));
    }
  }

  /* ------------------------------------------------------------ selection et modifications en masse */

  private selectedPaths(): string[] {
    return this.hits.filter((x) => this.checked.has(x.doc.path)).map((x) => x.doc.path);
  }

  private pick(i: number, on: boolean, range: boolean): void {
    const withRange = range && this.lastPick >= 0;
    const from = withRange ? Math.min(this.lastPick, i) : i;
    const to = withRange ? Math.max(this.lastPick, i) : i;
    this.renderUpTo(to + 1);
    for (let k = from; k <= to; k++) {
      const p = this.hits[k].doc.path;
      if (on) this.checked.add(p);
      else this.checked.delete(p);
    }
    this.lastPick = i;
    this.syncChecks();
  }

  private setAll(on: boolean): void {
    this.renderUpTo(this.hits.length);
    this.checked = on ? new Set(this.hits.map((x) => x.doc.path)) : new Set();
    this.syncChecks();
  }

  private syncChecks(): void {
    const rows = this.listEl.children;
    for (let k = 0; k < this.rendered; k++) {
      const r = rows[k] as HTMLElement | undefined;
      const hit = this.hits[k];
      if (!r || !hit) continue;
      const on = this.checked.has(hit.doc.path);
      r.classList.toggle(`is-checked`, on);
      const cb = r.querySelector<HTMLInputElement>(`.sp-pick`);
      if (cb) cb.checked = on;
    }
    this.renderSelBar();
  }

  private bulkCtx(): BulkCtx | null {
    const bulk = this.host.bulk;
    if (!bulk) return null;
    const engine = this.host.engine;
    return {
      root: this.root,
      bulk,
      info: (paths) =>
        paths.map((p) => {
          const d = engine.get(p);
          return { path: p, ctime: d?.ctime ?? 0, mtime: d?.mtime ?? 0 };
        }),
      tagNames: () => [...engine.facets().tags.keys()].sort(),
      propKeys: () => [...engine.facets().propertyKeys.keys()].sort(),
      report: (label, r, total) => this.report(label, r, total),
      busy: () => this.toast(s(`b_busy`)),
    };
  }

  /** Barre au-dessus de la liste : nombre de documents cochés et actions en masse. */
  private renderSelBar(): void {
    const n = this.checked.size;
    clear(this.selBarEl);
    const ctx = this.bulkCtx();
    this.selBarEl.classList.toggle(`sp-hidden`, n === 0 || !ctx);
    if (n === 0 || !ctx) return;
    const all = h(`input`, this.selBarEl, { cls: `sp-pick`, attrs: { type: `checkbox`, "aria-label": s(`b_all`).replace(`({n})`, ``).trim() } });
    all.checked = true;
    all.indeterminate = n < this.hits.length;
    all.addEventListener(`click`, () => this.setAll(n < this.hits.length));
    span(this.selBarEl, `sp-selcount`, sn(`b_sel`, n));
    if (!this.phone && n < this.hits.length) btn(this.selBarEl, `sp-linkbtn`, sf(`b_all`, { n: this.hits.length }), () => this.setAll(true));
    span(this.selBarEl, `sp-grow`);
    const actions: Array<[string, (c: BulkCtx, p: string[]) => void, boolean?]> = [
      [s(`b_rename`), renameDialog],
      [s(`b_move`), moveDialog],
      [s(`b_tags`), tagsDialog],
      [s(`b_props`), propsDialog],
      [s(`b_trash`), trashDialog, true],
    ];
    const run = (fn: (c: BulkCtx, p: string[]) => void) => (ctx.bulk.busy() ? ctx.busy() : fn(ctx, this.selectedPaths()));
    if (!this.phone) {
      for (const [label, fn, danger] of actions) btn(this.selBarEl, `sp-btn` + (danger ? ` is-danger` : ``), label, () => run(fn));
      btn(this.selBarEl, `sp-linkbtn`, s(`b_none`), () => this.setAll(false));
      return;
    }
    const more: HTMLElement = btn(this.selBarEl, `sp-btn is-primary`, s(`b_actions`), () =>
      this.popovers.show(more, (box) => {
        box.classList.add(`sp-menu`);
        const item = (label: string, fn: () => void, danger?: boolean) =>
          btn(box, `sp-menu-item` + (danger ? ` is-danger` : ``), label, () => {
            this.popovers.close();
            fn();
          });
        if (n < this.hits.length) item(sf(`b_all`, { n: this.hits.length }), () => this.setAll(true));
        for (const [label, fn, danger] of actions) item(label, () => run(fn), danger);
      }),
    );
    ibtn(this.selBarEl, `sp-ghost sp-iconbtn`, s(`b_none`), `close`, 16, () => this.setAll(false));
  }

  /** Menu des trois points d un document : il agit sur ce seul document. */
  private rowMenu(anchor: HTMLElement, path: string): void {
    const bulk = this.host.bulk;
    const ctx = this.bulkCtx();
    if (!bulk || !ctx) return;
    const note = isNote(path);
    this.popovers.show(
      anchor,
      (box) => {
        box.classList.add(`sp-menu`);
        const item = (label: string, fn: () => void, o: { danger?: boolean; disabled?: boolean; kbd?: string } = {}) => {
          const b = btn(box, `sp-menu-item` + (o.danger ? ` is-danger` : ``), label, () => {
            this.popovers.close();
            fn();
          }, o.disabled ? s(`b_notNote`) : undefined);
          if (o.kbd) span(b, `sp-menu-kbd`, o.kbd);
          if (o.disabled) b.disabled = true;
        };
        item(s(`b_m_rename`), () => {
          const i = this.hits.findIndex((x) => x.doc.path === path);
          // fichier choisi dans le graphique, hors de la liste : meme fenetre que le renommage en masse
          if (i < 0) return renameDialog(ctx, [path]);
          if (this.detail) this.closeDetail();
          this.startRename(i);
        }, { kbd: `F2` });
        item(s(`b_m_move`), () => moveDialog(ctx, [path]));
        item(s(`b_m_tags`), () => tagsDialog(ctx, [path]), { disabled: !note });
        item(s(`b_m_props`), () => propsDialog(ctx, [path]), { disabled: !note });
        div(box, `sp-menu-sep`);
        item(s(`b_m_tab`), () => this.openPath(path, true));
        item(s(`b_m_link`), () => void bulk.copy(bulk.linkFor(path)).then(() => this.toast(s(`b_linkCopied`))));
        div(box, `sp-menu-sep`);
        item(s(`b_m_trash`), () => trashDialog(ctx, [path]), { danger: true });
      },
      270,
      `right`,
    );
  }

  /** Renommage direct : le titre devient un champ, l extension reste verrouillee. */
  private startRename(i: number): void {
    const bulk = this.host.bulk;
    const hit = this.hits[i];
    if (!bulk || !hit) return;
    this.renderUpTo(i + 1);
    const row = this.listEl.children[i] as HTMLElement | undefined;
    const head = row?.querySelector<HTMLElement>(`.sp-title-row`);
    if (!row || !head || row.querySelector(`.sp-rename`)) return;
    const path = hit.doc.path;
    const { folder, stem, ext } = splitPath(path);
    const existing = bulk.existingLower();
    const box = div(null, `sp-rename`);
    head.after(box);
    head.classList.add(`sp-hidden`);
    const line = div(box, `sp-rename-line`);
    const input = h(`input`, line, { cls: `sp-fld-input`, attrs: { type: `text`, spellcheck: `false`, "aria-label": s(`b_rename`) } });
    input.value = stem;
    if (ext) span(line, `sp-extpill`, `.` + ext).title = s(`b_extKept`);
    const hint = this.host.touch ? `` : s(`b_renameHint`);
    const msg = div(box, `sp-rename-hint`, hint);
    const target = () => joinPath(folder, ext ? input.value.trim() + `.` + ext : input.value.trim());
    const problem = (): string => {
      const v = input.value.trim();
      const bad = invalidStem(v, stem);
      if (bad) return s(`b_st_` + bad);
      const full = target().toLowerCase();
      return existing.has(full) && full !== path.toLowerCase() ? s(`b_st_conflict`) : ``;
    };
    const sync = () => {
      const p = problem();
      input.classList.toggle(`is-bad`, p !== ``);
      msg.textContent = p || hint;
      msg.classList.toggle(`is-bad`, p !== ``);
    };
    const stop = () => {
      box.remove();
      head.classList.remove(`sp-hidden`);
      // la liste a change pendant la saisie : elle est mise a jour maintenant
      if (this.pendingRefresh) this.run(true);
    };
    const commit = () => {
      if (problem()) return;
      const to = target();
      stop();
      if (to === path) return;
      const label = s(`b_lbl_rename`);
      const item = { path, newPath: to, from: path, to, status: `ok` as const };
      const ctx = this.bulkCtx();
      if (ctx) void execute(ctx, label, 1, (ops) => runMoves(ops, [item], label));
    };
    if (this.host.touch) {
      const actions = div(box, `sp-rename-btns`);
      btn(actions, `sp-btn`, s(`b_cancel`), stop);
      btn(actions, `sp-btn is-primary`, s(`save`), commit);
    }
    input.addEventListener(`input`, sync);
    input.addEventListener(`keydown`, (e) => {
      e.stopPropagation();
      if (e.key === `Enter`) {
        e.preventDefault();
        commit();
      } else if (e.key === `Escape`) {
        e.preventDefault();
        stop();
      }
    });
    input.addEventListener(`click`, (e) => e.stopPropagation());
    box.addEventListener(`click`, (e) => e.stopPropagation());
    input.focus();
    input.select();
    row.scrollIntoView?.({ block: `nearest` });
  }

  /** Message de fin d operation avec le bouton Annuler ; la liste se recalcule apres la mise a jour de l index. */
  private report(label: string, r: RunReport, total: number): void {
    // une operation sans rien a annuler ne fait pas perdre l annulation precedente
    if (r.undo) this.host.bulk?.setUndo(r.undo);
    for (const f of r.failed) console.warn(`Search Plus : ${label} impossible pour ${f.path} : ${f.error}`);
    let text = sf(`b_toast`, { label, done: r.done, total });
    if (r.skipped) text += sf(`b_toastSkip`, { n: r.skipped });
    if (r.failed.length) text += sf(`b_toastFail`, { n: r.failed.length });
    this.checked.clear();
    this.syncChecks();
    if (this.root.isConnected) this.toast(text, r.undo !== null, 12000);
    else this.host.bulk?.notify(text);
    this.refreshLater();
  }

  private refreshLater(): void {
    window.setTimeout(() => this.run(true), 1500);
  }

  private toast(text: string, undoable = false, ms = undoable ? 12000 : 4000): void {
    clear(this.toastEl);
    span(this.toastEl, `sp-toast-text`, text);
    if (undoable && this.host.bulk?.canUndo()) btn(this.toastEl, `sp-btn is-primary`, s(`b_undo`), () => void this.undoLast());
    this.toastEl.classList.add(`is-on`);
    if (this.toastTimer !== null) window.clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => this.toastEl.classList.remove(`is-on`), ms);
  }

  private async undoLast(): Promise<void> {
    const r = await this.host.bulk?.undo();
    this.toast(r === `busy` ? s(`b_busy`) : r ? sf(`b_undoDone`, { label: r.label, n: r.restored, total: r.total }) : s(`b_undoNone`));
    this.refreshLater();
  }

  private openSelected(newTab: boolean): void {
    const hit = this.hits[this.selected];
    if (!hit) return;
    this.openPath(hit.doc.path, newTab);
  }

  private onKey(e: KeyboardEvent): void {
    if (e.key === `ArrowDown`) {
      e.preventDefault();
      this.choose(Math.min(this.selected + 1, this.hits.length - 1), true);
    } else if (e.key === `ArrowUp`) {
      e.preventDefault();
      this.choose(Math.max(this.selected - 1, 0), true);
    } else if (e.key === `Enter`) {
      e.preventDefault();
      // sur telephone, la touche de validation du clavier sert seulement a le refermer
      if (this.phone) this.input.blur();
      else this.openSelected(e.ctrlKey || e.metaKey);
    } else if (e.key === `F2` && this.host.bulk) {
      e.preventDefault();
      this.startRename(this.selected);
    } else if (e.key === `Escape` && this.popovers.isOpen()) {
      e.stopPropagation();
      this.popovers.close();
    }
  }

  private inList(path: string): boolean {
    return this.hits.some((x) => x.doc.path === path);
  }

  /** La selection de la liste a change : le volet de droite et le graphique repartent de ce fichier. */
  private selectionChanged(): void {
    const hit = this.hits[this.selected];
    this.listPath = hit?.doc.path ?? ``;
    this.viewPath = this.listPath;
    this.renderRight();
    this.syncPanel();
    this.updateSummary();
    if (this.listPath) this.host.bus?.emitFocus(this.listPath);
  }

  /** Affiche un fichier choisi dans le graphique : la liste et la recherche ne changent pas. */
  private showFile(path: string): void {
    this.viewPath = path;
    this.renderRight();
  }

  /** Etat du fichier affiche a droite : permet de ne le redessiner que s il a change. */
  private stamp(path: string): string {
    const d = this.host.engine.get(path);
    return d ? `${path}|${d.mtime}|${d.size}|${d.bookmarked}|${d.tags.join()}` : path;
  }

  private shown = ``;

  private refreshRight(): void {
    if (this.stamp(this.viewPath) !== this.shown) this.renderRight();
    this.updateSummary();
  }

  private renderRight(): void {
    this.shown = this.stamp(this.viewPath);
    this.previewToken++;
    this.previewHandle?.dispose();
    this.previewHandle = null;
    clear(this.previewEl);
    clear(this.detailHead);
    // sur telephone, la fiche n est construite que lorsqu elle est affichee
    if (this.phone && !this.detail) {
      this.shown = ``;
      clear(this.tabsEl);
      return;
    }
    this.renderTabs();
    const path = this.viewPath;
    if (!path) return;
    if (this.phone) this.renderDetailHead(path);
    if (this.tab === `preview`) this.renderPreviewTab(path);
    else this.renderInfo(path);
  }

  private renderTabs(): void {
    clear(this.tabsEl);
    if (!this.viewPath) return;
    for (const [id, label] of [
      [`info`, s(`tabInfo`)],
      [`preview`, s(`tabPreview`)],
    ] as const) {
      const on = this.tab === id;
      const b = h(`button`, this.tabsEl, { cls: `sp-rtab` + (on ? ` is-on` : ``), text: label, attrs: { role: `tab`, "aria-selected": String(on) } });
      b.addEventListener(`click`, () => {
        if (this.tab === id) return;
        this.tab = id;
        this.renderRight();
      });
    }
    span(this.tabsEl, `sp-grow`);
    if (!this.inList(this.viewPath)) h(`span`, this.tabsEl, { cls: `sp-outbadge`, text: s(`outOfList`), title: s(`outOfListTip`) });
  }

  private openPath(path: string, newTab: boolean): void {
    this.host.open(path, newTab);
    this.host.close?.();
  }

  private renderActions(path: string): void {
    const acts = div(this.previewEl, `sp-prev-actions`);
    btn(acts, `sp-btn is-primary`, s(`open`), () => this.openPath(path, false));
    btn(acts, `sp-btn`, s(`openTab`), () => this.openPath(path, true));
  }

  private renderInfo(path: string): void {
    const hit = this.hits.find((x) => x.doc.path === path);
    const doc = this.host.engine.get(path);
    const head = div(this.previewEl, `sp-prev-head`);
    if (doc) badge(head, doc.ext);
    const titles = div(head, `sp-prev-titles`);
    div(titles, `sp-prev-title`, doc?.name ?? this.nameOf(path));
    div(titles, `sp-meta`, path);
    if (!doc) {
      div(this.previewEl, `sp-empty`, s(`notIndexed`));
      this.renderActions(path);
      return;
    }
    const grid = div(this.previewEl, `sp-prev-grid`);
    for (const [k, v] of [
      [s(`created`), fmtDate(doc.ctime)],
      [s(`modified`), fmtDate(doc.mtime)],
      [s(`size`), fmtSize(doc.size)],
      [s(`bookmark`), doc.bookmarked ? s(`yes`) : s(`no`)],
    ]) {
      const cell = div(grid);
      div(cell, `sp-muted`, k);
      h(`div`, cell, { text: v });
    }
    const props = Object.entries(doc.properties).slice(0, 8);
    if (props.length) {
      div(this.previewEl, `sp-sec`, s(`props`));
      for (const [k, v] of props) {
        const r = div(this.previewEl, `sp-prop`);
        span(r, `sp-muted`, k);
        h(`span`, r, { text: Array.isArray(v) ? v.join(`, `) : String(v ?? ``) });
      }
    }
    const nb = this.host.engine.neighborhood(doc.path, 1);
    const outs = nb.nodes.filter((n) => n.direction === `out` || n.direction === `both`);
    const ins = nb.nodes.filter((n) => n.direction === `in` || n.direction === `both`);
    if (outs.length + ins.length) {
      div(this.previewEl, `sp-sec`, s(`links`));
      for (const [label, nodes] of [
        [s(`outgoing`), outs],
        [s(`incoming`), ins],
      ] as const) {
        if (!nodes.length) continue;
        const r = div(this.previewEl, `sp-linkrow`);
        span(r, `sp-muted`, `${label} (${nodes.length}) : `);
        nodes.slice(0, 6).forEach((n, i) => {
          if (i > 0) r.appendChild(r.ownerDocument.createTextNode(`, `));
          btn(r, `sp-inline`, this.nameOf(n.path), () => this.host.open(n.path, false));
        });
      }
    }
    const extractBox = div(this.previewEl, `sp-extract-box`);
    void this.host.engine.contentOf(doc.path).then((full) => {
      if (!full || !extractBox.isConnected) return;
      div(extractBox, `sp-sec`, s(`extract`));
      const terms = hit && hit.terms.length ? hit.terms : this.lastTerms;
      const sn = makeSnippet(full, terms, 420);
      appendHighlighted(div(extractBox, `sp-extract`), sn.text, sn.ranges);
    });
    this.renderActions(path);
  }

  /** Cle du message « aperçu indisponible » pour ce fichier. */
  private unavailableKey(path: string): string {
    const doc = this.host.engine.get(path);
    const ext = (doc?.ext ?? path.slice(path.lastIndexOf(`.`) + 1)).toLowerCase();
    if (doc && (doc.tags.includes(`excalidraw`) || `excalidraw-plugin` in doc.properties)) return `pvUnavail_excalidraw`;
    if (ext === `pptx` || ext === `ppt`) return `pvUnavail_pptx`;
    const k = kindOf(ext);
    return k === `docx` || k === `xlsx` || k === `sketch` || k === `canvas` ? `pvUnavail_` + k : `pvUnavail_other`;
  }

  private renderUnavailable(box: HTMLElement, path: string, key: string): void {
    clear(box);
    const card = div(box, `sp-pv-none`);
    div(card, `sp-pv-none-title`, s(key));
    div(card, `sp-muted`, s(`pvUnavailHint`));
    btn(card, `sp-btn`, s(`openDefault`), () => this.host.open(path, false));
  }

  private renderPreviewTab(path: string): void {
    const box = div(this.previewEl, `sp-pv`);
    const token = this.previewToken;
    const unavailable = this.unavailableKey(path);
    const doc = this.host.engine.get(path);
    const ext = (doc?.ext ?? ``).toLowerCase();
    const readable = ext === `md` || ext === `pdf` || kindOf(ext) === `img`;
    if (!this.host.preview || !readable || unavailable === `pvUnavail_excalidraw`) {
      this.renderUnavailable(box, path, unavailable);
      return;
    }
    const loading = div(box, `sp-pv-loading sp-muted`, s(`previewLoading`));
    const target = div(box, `sp-pv-target markdown-rendered`);
    this.host
      .preview(target, path)
      .then((handle) => {
        if (token !== this.previewToken) {
          handle?.dispose();
          return;
        }
        loading.remove();
        if (handle) this.previewHandle = handle;
        else this.renderUnavailable(box, path, ext === `md` ? `pvUnavail_big` : unavailable);
      })
      .catch(() => {
        if (token === this.previewToken) this.renderUnavailable(box, path, unavailable);
      });
  }

  /** Zone du graphique : barre toujours visible sous le volet, graphique deplie a la demande. */
  private buildGraphZone(parent: HTMLElement): void {
    this.graphZone = div(parent, `sp-gzone`);
    const grip = h(`div`, this.graphZone, { cls: `sp-gzone-grip`, title: s(`graphResize`) });
    this.bindGrip(grip, parent);
    const bar = div(this.graphZone, `sp-gbar`);
    this.graphToggle = h(`button`, bar, { cls: `sp-gtoggle`, attrs: { "aria-expanded": `false` } });
    this.graphChevron = icon(this.graphToggle, `chevron`, 13);
    span(this.graphToggle, `sp-gtitle`, s(`graphTitle`));
    this.graphSummary = span(this.graphToggle, `sp-muted sp-gsummary`);
    this.graphToggle.addEventListener(`click`, () => {
      this.graphOpen = !this.graphOpen;
      this.applyGraph();
    });
    if (this.host.openGraphWindow) {
      btn(bar, `sp-linkbtn`, s(`graphFloat`), () => this.floatGraph(), s(`graphFloatTip`));
    }
    btn(bar, `sp-linkbtn is-accent`, s(`graphTab`), () => {
      const path = this.panel?.currentPath || this.viewPath;
      if (path) this.host.openGraph(path, this.panel?.getDepth() ?? 1, this.getState());
    }, s(`openInTab`));
    this.graphBody = div(this.graphZone, `sp-gbody sp-hidden`);
    this.graphBody.style.setProperty(`--sp-gh`, `${this.graphHeight}px`);
  }

  private bindGrip(grip: HTMLElement, right: HTMLElement): void {
    let start: { y: number; h: number } | null = null;
    grip.addEventListener(`pointerdown`, (ev) => {
      start = { y: ev.clientY, h: this.graphHeight };
      grip.setPointerCapture(ev.pointerId);
    });
    grip.addEventListener(`pointermove`, (ev) => {
      if (!start) return;
      const max = Math.max(160, right.clientHeight * 0.75);
      this.graphHeight = Math.round(Math.max(140, Math.min(max, start.h + (start.y - ev.clientY))));
      this.graphBody.style.setProperty(`--sp-gh`, `${this.graphHeight}px`);
    });
    const end = () => {
      start = null;
    };
    grip.addEventListener(`pointerup`, end);
    grip.addEventListener(`pointercancel`, end);
  }

  private applyGraph(): void {
    this.graphBody.classList.toggle(`sp-hidden`, !this.graphOpen);
    this.graphZone.classList.toggle(`is-open`, this.graphOpen);
    this.graphToggle.setAttribute(`aria-expanded`, String(this.graphOpen));
    this.graphToggle.title = this.graphOpen ? s(`graphFold`) : s(`graphUnfold`);
    this.graphChevron.classList.toggle(`is-open`, this.graphOpen);
    if (this.graphOpen && !this.panel) {
      this.panel = new GraphPanel(this.graphBody, this.host, {
        onNavigate: (p) => this.showFile(p),
        onInfo: (info) => {
          this.graphSummary.textContent = `${s(`level`)} ${info.depth} · ${info.linked} ${s(`linkedFiles`)}`;
        },
      });
      this.panelRoot = `\u0000`;
    }
    this.syncPanel();
  }

  private syncPanel(): void {
    if (!this.graphOpen || !this.panel) return;
    if (this.panelRoot !== this.listPath) {
      this.panelRoot = this.listPath;
      this.panel.setRoot(this.listPath);
    }
  }

  /** Resume affiche dans la barre quand le graphique est replie. */
  private updateSummary(): void {
    if (this.graphOpen && this.panel) return;
    const path = this.listPath;
    if (!path) {
      this.graphSummary.textContent = ``;
      return;
    }
    const nb = this.host.engine.neighborhood(path, 1);
    this.graphSummary.textContent = `${s(`level`)} 1 · ${nb.nodes.length - 1} ${s(`linkedFiles`)}`;
  }

  private floatGraph(): void {
    const path = this.panel?.currentPath || this.viewPath;
    if (!path || !this.host.openGraphWindow) return;
    this.host.openGraphWindow(path, this.panel?.getDepth() ?? 1);
    this.graphOpen = false;
    this.applyGraph();
  }
}
