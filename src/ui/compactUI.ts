import { removeCondition } from "../core/conditions";
import type { Condition, Hit, SearchResponse, SortKey } from "../core/types";
import { describeShort } from "./describe";
import { autoFocus, btn, clear, div, h, icon, span } from "./dom";
import type { UiHost, UiState } from "./host";
import { buildMenu, PopoverHost, type FilterKind } from "./menus";
import { appendHighlighted } from "./searchUI";
import { s } from "./strings";

const QUICK: Array<{ kind: FilterKind; label: string }> = [
  { kind: `tag`, label: `f_tag` },
  { kind: `modified`, label: `f_date` },
  { kind: `bookmark`, label: `f_bookmark` },
  { kind: `folder`, label: `f_folder` },
];

/** Panneau compact de la barre laterale : simple, sans apercu, texte seulement. */
export class CompactUI {
  readonly root: HTMLElement;
  private state: UiState = { query: ``, conditions: [], sort: `relevance`, level: `contains` };
  private input!: HTMLInputElement;
  private chipsEl!: HTMLElement;
  private infoEl!: HTMLElement;
  private listEl!: HTMLElement;
  private quickEl!: HTMLElement;
  private popovers: PopoverHost;
  private hits: Hit[] = [];
  private timer: number | null = null;

  constructor(parent: HTMLElement, private readonly host: UiHost) {
    this.root = div(parent, `sp-compact` + (host.touch ? ` sp-touch` : ``));
    this.popovers = new PopoverHost(this.root);
    this.build();
    this.run();
    // quand l indexation se termine, la liste affichee est recalculee
    this.unsubscribe = host.engine.onSettled(() => this.run());
  }

  destroy(): void {
    this.unsubscribe?.();
    if (this.timer !== null) window.clearTimeout(this.timer);
    this.popovers.close();
    this.root.remove();
  }

  focus(): void {
    autoFocus(this.input);
  }

  refresh(): void {
    this.run();
  }

  private build(): void {
    const top = div(this.root, `sp-c-top`);
    span(top, `sp-c-title`, s(`f_name`) === `Nom` ? `Rechercher` : `Search`);
    btn(top, `sp-linkbtn is-accent`, s(`advanced`), () => this.host.openAdvanced?.({ query: this.state.query, conditions: [...this.state.conditions], sort: this.state.sort, level: this.state.level }));

    const bar = div(this.root, `sp-c-bar`);
    const mag = span(bar, `sp-bar-icon`);
    icon(mag, `search`, 16);
    this.input = h(`input`, bar, { cls: `sp-input`, attrs: { type: `text`, placeholder: s(`placeholder`), "aria-label": s(`placeholder`), spellcheck: `false` } });
    this.input.addEventListener(`input`, () => {
      this.state.query = this.input.value;
      if (this.timer !== null) window.clearTimeout(this.timer);
      this.timer = window.setTimeout(() => this.run(), 120);
    });
    this.input.addEventListener(`keydown`, (e) => {
      if (e.key === `Enter` && this.hits[0]) this.host.open(this.hits[0].doc.path, e.ctrlKey || e.metaKey);
    });

    this.quickEl = div(this.root, `sp-c-quick`);
    for (const q of QUICK) {
      const b = h(`button`, this.quickEl, { cls: `sp-linkbtn`, text: s(q.label) + ` ▾`, attrs: { "data-kind": q.kind, "aria-haspopup": `dialog`, "aria-expanded": `false` } });
      b.addEventListener(`click`, () =>
        this.popovers.show(
          b,
          (box) =>
            buildMenu(
              q.kind,
              box,
              {
                root: this.root,
                host: this.host,
                state: () => this.state,
                setConditions: (list: Condition[]) => {
                  this.state.conditions = list;
                  this.renderChips();
                  this.run();
                },
              },
              () => this.popovers.close(),
            ),
          280,
        ),
      );
    }
    this.chipsEl = div(this.root, `sp-c-chips`);
    this.infoEl = div(this.root, `sp-c-info`);
    this.listEl = h(`div`, this.root, { cls: `sp-c-list`, attrs: { role: `list` } });
    div(this.root, `sp-c-foot`, s(`compactHint`));
  }

  private renderChips(): void {
    clear(this.chipsEl);
    for (const c of this.state.conditions) {
      const chip = span(this.chipsEl, `sp-chip ` + (c.mode === `NOT` ? `is-not` : c.mode === `OR` ? `is-or` : `is-and`));
      h(`span`, chip, { text: describeShort(c, (p) => this.host.engine.get(p)?.name ?? p) });
      const x = h(`button`, chip, { cls: `sp-chip-x`, attrs: { "aria-label": s(`remove`) } });
      icon(x, `close`, 11);
      x.addEventListener(`click`, () => {
        this.state.conditions = removeCondition(this.state.conditions, c.id);
        this.renderChips();
        this.run();
      });
    }
  }

  private runToken = 0;
  private unsubscribe: (() => void) | null = null;

  private run(): void {
    const token = ++this.runToken;
    const req = { query: this.state.query, conditions: this.state.conditions, limit: Math.min(60, this.host.maxResults()), sort: (this.state.query.trim() ? `relevance` : `modified`) as SortKey };
    void this.host.engine.search(req).then((res) => {
      if (token === this.runToken) this.showResults(res);
    });
  }

  private showResults(res: SearchResponse): void {
    this.hits = res.hits;
    this.infoEl.textContent = `${res.total} ${res.total > 1 ? s(`results`) : s(`result`)}`;
    clear(this.listEl);
    if (res.hits.length === 0) div(this.listEl, `sp-empty`, s(`noResult`));
    for (const hit of res.hits) {
      const row = h(`div`, this.listEl, { cls: `sp-c-row`, attrs: { role: `listitem`, tabindex: `0` } });
      div(row, `sp-title`, hit.doc.name);
      div(row, `sp-meta`, (hit.doc.folder || `/`) + ` · ` + hit.doc.ext.toUpperCase());
      if (hit.snippet.text) appendHighlighted(div(row, `sp-snippet is-clamped`), hit.snippet.text, hit.snippet.ranges);
      const go = (e: Event) => this.host.open(hit.doc.path, (e as MouseEvent).ctrlKey || (e as MouseEvent).metaKey);
      row.addEventListener(`click`, go);
      row.addEventListener(`keydown`, (e) => {
        if (e.key === `Enter`) go(e);
      });
    }
  }
}
