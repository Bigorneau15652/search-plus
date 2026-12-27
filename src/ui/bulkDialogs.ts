import {
  applyPropOps,
  applyTags,
  baseName,
  DATE_FORMATS,
  defaultRenameOptions,
  invalidStem,
  joinPath,
  movePlan,
  normalizeTag,
  readTags,
  renamePlan,
  runEdits,
  runMoves,
  runTrash,
  splitPath,
  type DateFormat,
  type FileInfo,
  type FileOps,
  type PlanItem,
  type PropAction,
  type PropOp,
  type RenameOptions,
  type RunReport,
} from "../core/bulk";
import { fold } from "../core/normalize";
import { confirmDialog, openDialog, promptDialog } from "./dialogs";
import { btn, clear, div, h, ibtn, span } from "./dom";
import type { BulkHost } from "./host";
import { s, sf, sn } from "./strings";

export interface BulkCtx {
  root: HTMLElement;
  bulk: BulkHost;
  /** Informations de fichier dans l ordre demande (ordre de la liste affichee). */
  info: (paths: string[]) => FileInfo[];
  tagNames: () => string[];
  propKeys: () => string[];
  /** Montre le resultat (message et bouton Annuler) et garde l annulation. */
  report: (label: string, r: RunReport, total: number) => void;
  /** Signale qu une autre modification est encore en cours. */
  busy: () => void;
}

/** Execute une modification : une seule a la fois, avec sa progression ; le resultat est toujours annonce. */
export async function execute(ctx: BulkCtx, label: string, total: number, run: (ops: FileOps) => Promise<RunReport>): Promise<void> {
  const job = ctx.bulk.begin(label, total);
  if (!job) return ctx.busy();
  try {
    ctx.report(label, await run(job.ops), total);
  } finally {
    job.end();
  }
}

export const isNote = (path: string): boolean => path.toLowerCase().endsWith(`.md`);

/* ---------------------------------------------------------------- petits composants de formulaire */

function group(parent: HTMLElement, title: string): HTMLElement {
  const g = div(parent, `sp-fgroup`);
  div(g, `sp-fgroup-title`, title);
  return g;
}

function row(parent: HTMLElement): HTMLElement {
  return div(parent, `sp-frow`);
}

function labeled(parent: HTMLElement, label: string, grow = 1): HTMLElement {
  const w = div(parent, `sp-fcell`);
  w.style.flex = String(grow) + ` 1 0`;
  div(w, `sp-fld-label`, label);
  return w;
}

function textField(parent: HTMLElement, label: string, value: string, onInput: (v: string) => void, grow = 1, placeholder = ``): HTMLInputElement {
  const i = h(`input`, labeled(parent, label, grow), { cls: `sp-fld-input`, attrs: { type: `text`, spellcheck: `false`, placeholder, "aria-label": label } });
  i.value = value;
  i.addEventListener(`input`, () => onInput(i.value));
  return i;
}

function numberField(parent: HTMLElement, label: string, value: number, min: number, max: number, onInput: (v: number) => void, grow = 1): void {
  const i = h(`input`, labeled(parent, label, grow), { cls: `sp-fld-input`, attrs: { type: `number`, min: String(min), max: String(max), "aria-label": label } });
  i.value = String(value);
  i.addEventListener(`input`, () => {
    const n = Number(i.value);
    onInput(Number.isFinite(n) ? Math.min(max, Math.max(min, Math.floor(n))) : min);
  });
}

function selectField<T extends string>(parent: HTMLElement, label: string, options: Array<[T, string]>, value: T, onChange: (v: T) => void, grow = 1): HTMLSelectElement {
  const sel = h(`select`, labeled(parent, label, grow), { cls: `sp-fld-input`, attrs: { "aria-label": label } });
  for (const [v, text] of options) {
    const o = h(`option`, sel, { text, attrs: { value: v } });
    if (v === value) o.selected = true;
  }
  sel.addEventListener(`change`, () => onChange(sel.value as T));
  return sel;
}

function toggle(parent: HTMLElement, label: string, on: boolean, onChange: (v: boolean) => void): HTMLInputElement {
  const l = h(`label`, parent, { cls: `sp-toggle` });
  const i = h(`input`, l, { attrs: { type: `checkbox` } });
  i.checked = on;
  span(l, `sp-switch`);
  span(l, `sp-fgroup-title`, label);
  i.addEventListener(`change`, () => onChange(i.checked));
  return i;
}

function checkbox(parent: HTMLElement, label: string, on: boolean, onChange: (v: boolean) => void): void {
  const l = h(`label`, parent, { cls: `sp-checkline` });
  const i = h(`input`, l, { attrs: { type: `checkbox` } });
  i.checked = on;
  span(l, undefined, label);
  i.addEventListener(`change`, () => onChange(i.checked));
}

function datalist(parent: HTMLElement, id: string, values: string[]): void {
  const dl = h(`datalist`, parent, { attrs: { id } });
  for (const v of values.slice(0, 400)) h(`option`, dl, { attrs: { value: v } });
}

let uid = 0;
const nextId = (p: string): string => `sp-${p}-${++uid}`;

/* ---------------------------------------------------------------- renommage en masse */

const MAX_PREVIEW = 200;

export function renameDialog(ctx: BulkCtx, paths: string[]): void {
  const files = ctx.info(paths);
  const o: RenameOptions = defaultRenameOptions();
  const existing = ctx.bulk.existingLower();
  const dlg = openDialog(ctx.root, sn(`b_rn_title`, files.length), 920);
  dlg.el.classList.add(`is-wide`);
  const cols = div(dlg.body, `sp-dlg-cols`);
  const form = div(cols, `sp-dlg-form`);
  const side = div(cols, `sp-dlg-side`);

  const refresh = () => render();

  const g0 = group(form, s(`b_rn_whole`));
  checkbox(g0, s(`b_rn_wholeOn`), o.whole, (v) => setWhole(v));
  const nameField = textField(row(g0), s(`b_rn_newName`), o.name, (v) => ((o.name = v), refresh()));
  nameField.disabled = true;

  const g1 = group(form, s(`b_rn_find`));
  const r1 = row(g1);
  textField(r1, s(`b_rn_findL`), o.find, (v) => ((o.find = v), refresh()));
  textField(r1, s(`b_rn_repl`), o.replace, (v) => ((o.replace = v), refresh()));
  checkbox(g1, s(`b_rn_case`), o.matchCase, (v) => ((o.matchCase = v), refresh()));

  const g2 = group(form, s(`b_rn_pre`));
  const r2 = row(g2);
  textField(r2, s(`b_rn_prefix`), o.prefix, (v) => ((o.prefix = v), refresh()), 1, s(`b_rn_empty`));
  textField(r2, s(`b_rn_suffix`), o.suffix, (v) => ((o.suffix = v), refresh()), 1, s(`b_rn_empty`));

  const pos: Array<[`before` | `after`, string]> = [
    [`before`, s(`b_pos_before`)],
    [`after`, s(`b_pos_after`)],
  ];

  const g3 = div(form, `sp-fgroup`);
  const body3 = div(g3, `sp-fgroup-body`);
  const numToggle = toggle(g3, s(`b_rn_num`), o.numbering.on, (v) => {
    o.numbering.on = v;
    body3.classList.toggle(`is-off`, !v);
    refresh();
  });
  g3.appendChild(body3);
  body3.classList.toggle(`is-off`, !o.numbering.on);
  const r3 = row(body3);
  numberField(r3, s(`b_rn_start`), o.numbering.start, 0, 999999, (v) => ((o.numbering.start = v), refresh()), 1);
  numberField(r3, s(`b_rn_digits`), o.numbering.digits, 1, 8, (v) => ((o.numbering.digits = v), refresh()), 1);
  selectField(r3, s(`b_rn_pos`), pos, o.numbering.position, (v) => ((o.numbering.position = v), refresh()), 1.4);

  const g4 = div(form, `sp-fgroup`);
  const body4 = div(g4, `sp-fgroup-body`);
  toggle(g4, s(`b_rn_date`), o.date.on, (v) => {
    o.date.on = v;
    body4.classList.toggle(`is-off`, !v);
    refresh();
  });
  g4.appendChild(body4);
  body4.classList.toggle(`is-off`, !o.date.on);
  const r4 = row(body4);
  selectField(
    r4,
    s(`b_rn_src`),
    [
      [`created`, s(`b_src_created`)],
      [`modified`, s(`b_src_modified`)],
      [`today`, s(`b_src_today`)],
    ],
    o.date.source,
    (v) => ((o.date.source = v), refresh()),
  );
  const fmtKey: Record<DateFormat, string> = { "YYYY-MM-DD": `b_fmt_ymd`, "DD-MM-YYYY": `b_fmt_dmy`, YYYYMMDD: `b_fmt_compact`, "YYYY-MM": `b_fmt_ym` };
  selectField(r4, s(`b_rn_fmt`), DATE_FORMATS.map((f) => [f, s(fmtKey[f])] as [DateFormat, string]), o.date.format, (v) => ((o.date.format = v), refresh()));
  const r5 = row(body4);
  selectField(r5, s(`b_rn_pos`), pos, o.date.position, (v) => ((o.date.position = v), refresh()));

  // le separateur sert au numero comme a la date : il a sa propre rubrique
  const seps: Array<[string, string]> = [
    [` `, s(`b_sep_space`)],
    [` - `, s(`b_sep_dash`)],
    [`_`, s(`b_sep_under`)],
    [``, s(`b_sep_none`)],
  ];
  const sepSel = selectField(row(group(form, s(`b_rn_sep`))), s(`b_rn_sepL`), seps, o.separator, (v) => ((o.separator = v), refresh()));

  function setWhole(v: boolean): void {
    o.whole = v;
    nameField.disabled = !v;
    g1.classList.toggle(`is-off`, v);
    g1.querySelectorAll(`input`).forEach((i) => (i.disabled = v));
    if (v) {
      // sans numero, tous les fichiers recevraient le meme nom
      o.numbering.on = numToggle.checked = true;
      body3.classList.remove(`is-off`);
      nameField.focus();
    }
    // espace entre le nouveau nom et le numero, sauf autre choix de l utilisateur
    if (o.separator === (v ? ` - ` : ` `)) sepSel.value = o.separator = v ? ` ` : ` - `;
    refresh();
  }

  div(side, `sp-fgroup-title`, s(`b_rn_preview`));
  const list = div(side, `sp-plan`);
  div(side, `sp-dlg-note`, s(`b_rn_order`));
  const summary = div(side, `sp-dlg-summary`);

  const foot = dlg.foot;
  span(foot, `sp-dlg-footnote`, s(`b_rn_links`));
  btn(foot, `sp-btn`, s(`b_cancel`), () => dlg.close());
  const apply = btn(foot, `sp-btn is-primary`, ``, () => {
    const plan = renamePlan(files, o, existing);
    dlg.close();
    const label = s(`b_lbl_rename`);
    void execute(ctx, label, plan.filter((p) => p.status === `ok`).length, async (ops) => runMoves(ops, plan, label));
  });

  function render(): void {
    const plan = renamePlan(files, o, existing);
    clear(list);
    plan.slice(0, MAX_PREVIEW).forEach((it) => planRow(list, it, true));
    if (plan.length > MAX_PREVIEW) div(list, `sp-plan-more`, sf(`b_rn_more`, { n: plan.length - MAX_PREVIEW }));
    const ok = plan.filter((p) => p.status === `ok`).length;
    summary.textContent = sf(`b_rn_summary`, { ok, skip: plan.length - ok });
    apply.textContent = sn(`b_rn_title`, ok);
    apply.disabled = ok === 0;
  }
  render();
}

function planRow(parent: HTMLElement, it: PlanItem, nameOnly: boolean): void {
  const r = div(parent, `sp-plan-row` + (it.status === `ok` ? `` : it.status === `same` ? ` is-same` : ` is-bad`));
  div(r, `sp-plan-from`, nameOnly ? it.from : it.path);
  const to = div(r, `sp-plan-to`);
  to.textContent = it.status === `same` ? s(`b_st_same`) : `→ ` + (nameOnly ? it.to : it.newPath);
  if (it.status !== `ok` && it.status !== `same`) span(to, `sp-plan-why`, ` (` + s(`b_st_` + it.status) + `)`);
}

/* ---------------------------------------------------------------- deplacement et dossiers */

interface FolderRow {
  path: string;
  count: number;
}

const segs = (p: string): string[] => p.split(`/`);

function sortFolders(list: FolderRow[]): FolderRow[] {
  return [...list].sort((a, b) => {
    const x = segs(a.path);
    const y = segs(b.path);
    for (let i = 0; i < Math.min(x.length, y.length); i++) {
      const c = x[i].localeCompare(y[i], undefined, { sensitivity: `base`, numeric: true });
      if (c !== 0) return c;
    }
    return x.length - y.length;
  });
}

function folderNameError(name: string, parent: string, existing: ReadonlySet<string>, own = ``): string {
  const bad = invalidStem(name, baseName(own));
  if (bad) return s(`b_st_` + bad);
  const full = joinPath(parent, name).toLowerCase();
  if (existing.has(full) && full !== own.toLowerCase()) return s(`b_exists`);
  return ``;
}

export function moveDialog(ctx: BulkCtx, paths: string[]): void {
  let files = ctx.info(paths);
  const dlg = openDialog(ctx.root, sn(`b_mv_title`, files.length), 640, () => closeMenu());
  dlg.el.classList.add(`is-tall`);
  let dest: string | null = null;
  let query = ``;
  let existing = ctx.bulk.existingLower();

  const search = h(`input`, dlg.body, { cls: `sp-fld-input`, attrs: { type: `text`, placeholder: s(`b_mv_search`), "aria-label": s(`b_mv_search`), spellcheck: `false` } });
  const tree = div(dlg.body, `sp-tree`);
  const summary = div(dlg.body, `sp-dlg-summary`);
  const error = div(dlg.body, `sp-fld-error`);
  btn(dlg.body, `sp-btn sp-dashed`, `+ ` + s(`b_mv_newHere`), () => void createFolder(dest ?? ``));
  const destLabel = span(dlg.foot, `sp-dlg-footnote`);
  btn(dlg.foot, `sp-btn`, s(`b_cancel`), () => dlg.close());
  const apply = btn(dlg.foot, `sp-btn is-primary`, s(`b_mv_apply`), () => {
    if (dest === null) return;
    const plan = movePlan(files, dest, existing);
    dlg.close();
    const label = s(`b_lbl_move`);
    void execute(ctx, label, plan.filter((p) => p.status === `ok`).length, async (ops) => runMoves(ops, plan, label));
  });

  /** Operation sur un dossier ; l echec est affiche dans la fenetre. */
  async function folderOp(run: (ops: FileOps) => Promise<void>): Promise<boolean> {
    error.textContent = ``;
    const job = ctx.bulk.begin(s(`b_lbl_folder`), 1);
    if (!job) {
      error.textContent = s(`b_busy`);
      return false;
    }
    try {
      await run(job.ops);
      return true;
    } catch (e) {
      error.textContent = sf(`b_fd_fail`, { e: e instanceof Error ? e.message : String(e) });
      return false;
    } finally {
      job.end();
    }
  }

  /** Suit les fichiers en attente quand leur dossier est renomme (`to`) ou supprime (`to` null). */
  function follow(from: string, to: string | null): void {
    const inside = (p: string): boolean => p === from || p.startsWith(from + `/`);
    files = files.flatMap((f) => (!inside(f.path) ? [f] : to === null ? [] : [{ ...f, path: to + f.path.slice(from.length) }]));
    if (dest !== null && inside(dest)) dest = to === null ? null : to + dest.slice(from.length);
    const title = dlg.el.querySelector(`.sp-dlg-title`);
    if (title) title.textContent = sn(`b_mv_title`, files.length);
  }

  let menuBox: HTMLElement | null = null;
  function outsideMenu(e: Event): void {
    if (menuBox && !menuBox.contains(e.target as Node)) closeMenu();
  }
  function closeMenu(): void {
    menuBox?.remove();
    menuBox = null;
    dlg.el.ownerDocument.removeEventListener(`pointerdown`, outsideMenu, true);
  }
  function openMenu(anchor: HTMLElement, items: Array<[string, () => void, boolean?]>): void {
    closeMenu();
    const box = div(dlg.el, `sp-pop sp-menu`);
    menuBox = box;
    const a = anchor.getBoundingClientRect();
    const r = dlg.el.getBoundingClientRect();
    box.style.left = Math.max(8, Math.min(a.right - r.left - 250, r.width - 258)) + `px`;
    box.style.top = a.bottom - r.top + 4 + `px`;
    for (const [label, fn, danger] of items) {
      btn(box, `sp-menu-item` + (danger ? ` is-danger` : ``), label, () => {
        closeMenu();
        fn();
      });
    }
    dlg.el.ownerDocument.addEventListener(`pointerdown`, outsideMenu, true);
  }

  async function createFolder(parent: string): Promise<void> {
    const name = await promptDialog(ctx.root, {
      title: sf(`b_fd_newT`, { p: parent || s(`b_mv_root`) }),
      label: s(`b_fd_name`),
      okLabel: s(`b_fd_create`),
      check: (v) => folderNameError(v, parent, existing),
    });
    if (!name) return;
    const full = joinPath(parent, name);
    if (await folderOp((ops) => ops.createFolder(full))) dest = full;
    paint();
  }

  async function renameFolder(path: string): Promise<void> {
    const { folder, stem, ext } = splitPath(path);
    const current = ext ? stem + `.` + ext : stem;
    const name = await promptDialog(ctx.root, {
      title: s(`b_fd_renameT`),
      label: s(`b_fd_name`),
      value: current,
      okLabel: s(`b_rename`),
      check: (v) => folderNameError(v, folder, existing, path),
    });
    if (!name || name === current) return;
    const to = joinPath(folder, name);
    if (await folderOp((ops) => ops.rename(path, to))) {
      follow(path, to);
      ctx.bulk.setUndo({ kind: `move`, label: s(`b_lbl_folder`), moves: [{ from: path, to }] });
    }
    paint();
  }

  async function trashFolder(f: FolderRow): Promise<void> {
    const inside = ctx.bulk.filesIn(f.path);
    const ok = await confirmDialog(ctx.root, {
      title: sf(`b_fd_trashT`, { p: f.path }),
      lines: [sn(`b_fd_trashMsg`, inside.length), s(`b_tr_msg`)],
      build: (body) => listDocs(ctx, body, inside, (p) => p.slice(f.path.length + 1)),
      okLabel: s(`b_tr_apply`),
      danger: true,
    });
    if (!ok) return;
    if (await folderOp((ops) => ops.trash(f.path))) follow(f.path, null);
    paint();
  }

  function paint(): void {
    existing = ctx.bulk.existingLower();
    clear(tree);
    const all: FolderRow[] = [{ path: ``, count: 0 }, ...sortFolders(ctx.bulk.folders())];
    const q = fold(query.trim());
    for (const f of all) {
      if (q && (f.path === `` || !fold(f.path).includes(q))) continue;
      const r = h(`div`, tree, { cls: `sp-tree-row` + (dest === f.path ? ` is-sel` : ``), attrs: { role: `option`, "aria-selected": String(dest === f.path), tabindex: `0` } });
      r.style.paddingLeft = 10 + (q || f.path === `` ? 0 : (segs(f.path).length - 1) * 20) + `px`;
      span(r, `sp-tree-name`, f.path === `` ? s(`b_mv_root`) : q ? f.path : baseName(f.path));
      if (f.path !== ``) {
        span(r, `sp-muted`, String(f.count));
        ibtn(r, `sp-ghost sp-iconbtn sp-tree-dots`, s(`b_fd_actions`), `more`, 14, (e) => {
          e.stopPropagation();
          openMenu(e.currentTarget as HTMLElement, [
            [s(`b_fd_new`), () => void createFolder(f.path)],
            [s(`b_fd_rename`), () => void renameFolder(f.path)],
            [s(`b_fd_trash`), () => void trashFolder(f), true],
          ]);
        });
      }
      const pick = () => {
        dest = f.path;
        paint();
      };
      r.addEventListener(`click`, pick);
      r.addEventListener(`keydown`, (e) => {
        if (e.key === `Enter` || e.key === ` `) {
          e.preventDefault();
          pick();
        }
      });
    }
    const plan = dest === null ? [] : movePlan(files, dest, existing);
    const ok = plan.filter((p) => p.status === `ok`).length;
    summary.textContent = dest === null ? `` : sf(`b_mv_summary`, { ok, skip: plan.length - ok });
    destLabel.textContent = dest === null ? `` : sf(`b_mv_dest`, { p: dest || s(`b_mv_root`) });
    apply.disabled = ok === 0;
  }
  search.addEventListener(`input`, () => {
    query = search.value;
    paint();
  });
  paint();
}

/* ---------------------------------------------------------------- tags */

function scopeLine(parent: HTMLElement, notes: number, total: number): void {
  const t = sf(`b_scope`, { n: notes, t: total }) + (notes < total ? s(`b_scopeSkip`) : ``);
  div(parent, `sp-dlg-banner` + (notes < total ? `` : ` is-info`), t);
}

export function tagsDialog(ctx: BulkCtx, paths: string[]): void {
  const notes = paths.filter(isNote);
  const dlg = openDialog(ctx.root, sn(`b_tg_title`, paths.length), 520);
  scopeLine(dlg.body, notes.length, paths.length);
  const toAdd: string[] = [];
  const toRemove = new Set<string>();

  const g1 = group(dlg.body, s(`b_tg_add`));
  const listId = nextId(`tags`);
  const input = h(`input`, g1, { cls: `sp-fld-input`, attrs: { type: `text`, list: listId, placeholder: s(`b_tg_input`), "aria-label": s(`b_tg_add`), spellcheck: `false` } });
  datalist(g1, listId, ctx.tagNames());
  const chips = div(g1, `sp-tagchips`);
  const paintChips = () => {
    clear(chips);
    for (const t of toAdd) {
      const c = btn(chips, `sp-tagchip`, `#` + t, () => {
        toAdd.splice(toAdd.indexOf(t), 1);
        paintChips();
        sync();
      }, s(`b_tg_removeChip`));
      span(c, `sp-tagchip-x`, `×`);
    }
  };
  const commit = () => {
    for (const part of input.value.split(/[,;]+/)) {
      const t = normalizeTag(part);
      if (t && !toAdd.some((x) => x.toLowerCase() === t.toLowerCase())) toAdd.push(t);
    }
    input.value = ``;
    paintChips();
    sync();
  };
  input.addEventListener(`keydown`, (e) => {
    if (e.key === `Enter` || e.key === `,`) {
      e.preventDefault();
      commit();
    }
  });
  input.addEventListener(`change`, commit);

  const g2 = group(dlg.body, s(`b_tg_remove`));
  const present = new Map<string, { label: string; n: number }>();
  for (const p of notes) {
    for (const t of new Set(readTags(ctx.bulk.frontMatter(p)?.tags))) {
      const k = t.toLowerCase();
      const cur = present.get(k);
      present.set(k, { label: cur?.label ?? t, n: (cur?.n ?? 0) + 1 });
    }
  }
  const sorted = [...present.entries()].sort((a, b) => b[1].n - a[1].n || a[1].label.localeCompare(b[1].label));
  if (sorted.length === 0) div(g2, `sp-muted`, s(`b_tg_none`));
  for (const [k, v] of sorted) {
    const line = div(g2, `sp-tagline`);
    const l = h(`label`, line, { cls: `sp-checkline` });
    const cb = h(`input`, l, { attrs: { type: `checkbox` } });
    span(l, `sp-tagchip` + ` is-static`, `#` + v.label);
    span(line, `sp-muted`, sf(`b_tg_count`, { n: v.n, t: notes.length }));
    cb.addEventListener(`change`, () => {
      if (cb.checked) toRemove.add(k);
      else toRemove.delete(k);
      l.classList.toggle(`is-removing`, cb.checked);
      sync();
    });
  }
  div(dlg.body, `sp-dlg-note`, s(`b_tg_help`));

  btn(dlg.foot, `sp-btn`, s(`b_cancel`), () => dlg.close());
  const apply = btn(dlg.foot, `sp-btn is-primary`, s(`b_apply`), () => {
    commit();
    const add = [...toAdd];
    const rem = [...toRemove];
    dlg.close();
    const label = s(`b_lbl_tags`);
    void execute(ctx, label, notes.length, async (ops) => runEdits(ops, notes, (fm) => applyTags(fm, add, rem), label));
  });
  function sync(): void {
    apply.disabled = notes.length === 0 || (toAdd.length === 0 && toRemove.size === 0 && input.value.trim() === ``);
  }
  input.addEventListener(`input`, sync);
  sync();
}

/* ---------------------------------------------------------------- proprietes */

export function propsDialog(ctx: BulkCtx, paths: string[]): void {
  const notes = paths.filter(isNote);
  const dlg = openDialog(ctx.root, sn(`b_pr_title`, paths.length), 620);
  scopeLine(dlg.body, notes.length, paths.length);
  const rows: PropOp[] = [{ key: ``, action: `set`, value: `` }];
  const g = group(dlg.body, s(`b_pr_mods`));
  const listId = nextId(`props`);
  datalist(g, listId, ctx.propKeys());
  const holder = div(g, `sp-proprows`);
  const actions: Array<[PropAction, string]> = [
    [`set`, s(`b_act_set`)],
    [`add`, s(`b_act_add`)],
    [`remove`, s(`b_act_remove`)],
  ];

  const paint = () => {
    clear(holder);
    rows.forEach((op, i) => {
      const r = div(holder, `sp-proprow`);
      const k = h(`input`, labeled(r, s(`b_pr_prop`), 1.2), { cls: `sp-fld-input`, attrs: { type: `text`, list: listId, placeholder: s(`b_pr_keyPh`), spellcheck: `false`, "aria-label": s(`b_pr_prop`) } });
      k.value = op.key;
      k.addEventListener(`input`, () => {
        op.key = k.value;
        sync();
      });
      selectField(r, s(`b_pr_action`), actions, op.action, (v) => {
        op.action = v;
        v1.placeholder = v === `remove` ? s(`b_pr_valueOpt`) : ``;
        sync();
      });
      const v1 = h(`input`, labeled(r, s(`b_pr_value`), 1.2), { cls: `sp-fld-input`, attrs: { type: `text`, spellcheck: `false`, "aria-label": s(`b_pr_value`), placeholder: op.action === `remove` ? s(`b_pr_valueOpt`) : `` } });
      v1.value = op.value;
      v1.addEventListener(`input`, () => {
        op.value = v1.value;
        sync();
      });
      if (rows.length > 1) {
        ibtn(r, `sp-ghost sp-iconbtn sp-rowdel`, s(`b_pr_rmRow`), `close`, 14, () => {
          rows.splice(i, 1);
          paint();
          sync();
        });
      }
    });
  };
  btn(g, `sp-btn sp-dashed`, `+ ` + s(`b_pr_addRow`), () => {
    rows.push({ key: ``, action: `set`, value: `` });
    paint();
    sync();
  });
  div(dlg.body, `sp-dlg-note`, s(`b_pr_help`));

  btn(dlg.foot, `sp-btn`, s(`b_cancel`), () => dlg.close());
  const valid = () => rows.filter((r) => r.key.trim() !== `` && (r.action !== `add` || r.value.trim() !== ``));
  /** Notes dont la propriete a deja une valeur. */
  const filled = (key: string): number =>
    notes.filter((p) => {
      const v = ctx.bulk.frontMatter(p)?.[key];
      return v !== undefined && v !== null && v !== `` && !(Array.isArray(v) && v.length === 0);
    }).length;
  const submit = async (): Promise<void> => {
    const ops = valid().map((r) => ({ ...r, key: r.key.trim() }));
    const wiped = ops.filter((o) => o.action === `set` && o.value.trim() === ``).map((o) => ({ key: o.key, n: filled(o.key) })).filter((w) => w.n > 0);
    if (wiped.length) {
      const sure = await confirmDialog(ctx.root, { title: s(`b_pr_wipeT`), lines: wiped.map((w) => sn(`b_pr_wipe`, w.n, { key: w.key })), okLabel: s(`b_pr_wipeOk`), danger: true });
      if (!sure) return;
    }
    dlg.close();
    const label = s(`b_lbl_props`);
    await execute(ctx, label, notes.length, async (files) => runEdits(files, notes, (fm) => applyPropOps(fm, ops), label));
  };
  const apply = btn(dlg.foot, `sp-btn is-primary`, s(`b_apply`), () => void submit());
  function sync(): void {
    apply.disabled = notes.length === 0 || valid().length === 0;
  }
  paint();
  sync();
}

/* ---------------------------------------------------------------- corbeille */

const MAX_LISTED = 200;

/** Liste des fichiers concernes et nombre de liens internes qui seront rompus. */
function listDocs(ctx: BulkCtx, parent: HTMLElement, paths: string[], name: (path: string) => string): void {
  if (paths.length === 0) return;
  div(parent, `sp-fgroup-title`, s(`b_tr_docs`));
  const list = div(parent, `sp-trashlist`);
  for (const p of paths.slice(0, MAX_LISTED)) div(list, undefined, name(p));
  if (paths.length > MAX_LISTED) div(list, `sp-muted`, sf(`b_rn_more`, { n: paths.length - MAX_LISTED }));
  const links = ctx.bulk.incomingLinks(paths);
  if (links > 0) div(parent, `sp-dlg-banner is-danger`, sn(`b_tr_links`, links));
}

export function trashDialog(ctx: BulkCtx, paths: string[]): void {
  const dlg = openDialog(ctx.root, sn(`b_tr_title`, paths.length), 500);
  div(dlg.body, `sp-dlg-text`, s(`b_tr_msg`));
  listDocs(ctx, dlg.body, paths, baseName);
  btn(dlg.foot, `sp-btn`, s(`b_cancel`), () => dlg.close());
  btn(dlg.foot, `sp-btn is-danger`, s(`b_tr_apply`), () => {
    dlg.close();
    const label = s(`b_lbl_trash`);
    void execute(ctx, label, paths.length, async (ops) => runTrash(ops, paths));
  });
}
