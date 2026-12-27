/** Modifications en masse : calcul des plans (sans rien toucher), puis execution et annulation. Independant d Obsidian. */

export interface FileInfo {
  path: string;
  ctime: number;
  mtime: number;
}

export type DateFormat = `YYYY-MM-DD` | `DD-MM-YYYY` | `YYYYMMDD` | `YYYY-MM`;
export const DATE_FORMATS: DateFormat[] = [`YYYY-MM-DD`, `DD-MM-YYYY`, `YYYYMMDD`, `YYYY-MM`];

export interface RenameOptions {
  /** Remplace tout le nom actuel par `name` (chercher-remplacer ignore). */
  whole: boolean;
  name: string;
  find: string;
  replace: string;
  matchCase: boolean;
  prefix: string;
  suffix: string;
  numbering: { on: boolean; start: number; digits: number; position: `before` | `after` };
  date: { on: boolean; source: `created` | `modified` | `today`; format: DateFormat; position: `before` | `after` };
  separator: string;
}

export const defaultRenameOptions = (): RenameOptions => ({
  whole: false,
  name: ``,
  find: ``,
  replace: ``,
  matchCase: false,
  prefix: ``,
  suffix: ``,
  numbering: { on: false, start: 1, digits: 2, position: `after` },
  date: { on: false, source: `modified`, format: `YYYY-MM-DD`, position: `before` },
  separator: ` - `,
});

type PlanStatus = `ok` | `same` | `conflict` | `empty` | `chars` | `dot` | `long`;

export interface PlanItem {
  path: string;
  newPath: string;
  /** Noms de fichier (avec extension) avant et apres, pour l affichage. */
  from: string;
  to: string;
  status: PlanStatus;
}

export function splitPath(path: string): { folder: string; stem: string; ext: string } {
  const i = path.lastIndexOf(`/`);
  const folder = i < 0 ? `` : path.slice(0, i);
  const file = path.slice(i + 1);
  // `.excalidraw.md` forme une seule extension : un suffixe se place avant, pas au milieu
  const excalidraw = /\.excalidraw\.md$/i.exec(file);
  const j = excalidraw ? excalidraw.index : file.lastIndexOf(`.`);
  return j <= 0 ? { folder, stem: file, ext: `` } : { folder, stem: file.slice(0, j), ext: file.slice(j + 1) };
}

export const joinPath = (folder: string, file: string): string => (folder ? folder + `/` + file : file);
export const baseName = (path: string): string => path.slice(path.lastIndexOf(`/`) + 1);

const pad = (n: number, w = 2): string => String(n).padStart(w, `0`);

export function formatDate(ms: number, format: DateFormat): string {
  const d = new Date(ms);
  return format.replace(`YYYY`, String(d.getFullYear())).replace(`MM`, pad(d.getMonth() + 1)).replace(`DD`, pad(d.getDate()));
}

const BAD_CHARS = `\\/:*?"<>|`;
/** Ces caracteres cassent les liens internes d Obsidian : ils sont refuses quand ils sont ajoutes a un nom. */
const LINK_CHARS = `#^[]`;
const escapeRe = (x: string): string => x.replace(/[.*+?^${}()|[\]\\]/g, `\\$&`);

/** Remplace toutes les occurrences, sans interpreter le texte cherche comme une expression reguliere. */
export function replaceAll(text: string, find: string, by: string, matchCase: boolean): string {
  if (!find) return text;
  return text.replace(new RegExp(escapeRe(find), matchCase ? `gu` : `giu`), () => by);
}

/** Verifie un nom de fichier (sans extension) ; renvoie la raison du refus, ou null s il est valide. */
export function invalidStem(stem: string, previous = ``): `empty` | `chars` | `dot` | `long` | null {
  if (stem.trim() === ``) return `empty`;
  for (const ch of stem) if (BAD_CHARS.includes(ch) || ch.charCodeAt(0) < 32) return `chars`;
  for (const ch of LINK_CHARS) if (stem.includes(ch) && !previous.includes(ch)) return `chars`;
  if (stem.startsWith(`.`) || stem.endsWith(`.`)) return `dot`;
  if (stem.length > 200) return `long`;
  return null;
}

function composeStem(stem: string, f: FileInfo, index: number, digits: number, o: RenameOptions, now: number): string {
  const base = o.whole ? o.name.trim() : replaceAll(stem, o.find, o.replace, o.matchCase);
  const before: string[] = [];
  const after: string[] = [];
  if (o.date.on) {
    const ms = o.date.source === `created` ? f.ctime : o.date.source === `modified` ? f.mtime : now;
    (o.date.position === `before` ? before : after).push(formatDate(ms, o.date.format));
  }
  if (o.numbering.on) {
    const n = Math.max(0, Math.floor(o.numbering.start)) + index;
    (o.numbering.position === `before` ? before : after).push(pad(n, digits));
  }
  const sep = o.separator;
  return (o.prefix + before.map((x) => x + sep).join(``) + base + o.suffix + after.map((x) => sep + x).join(``)).trim();
}

/**
 * Plan de renommage : `files` dans l ordre de la liste affichee (la numerotation le suit).
 * `existingLower` : tous les chemins du coffre (fichiers et dossiers) en minuscules.
 */
export function renamePlan(files: FileInfo[], o: RenameOptions, existingLower: ReadonlySet<string>, now = Date.now()): PlanItem[] {
  // le nombre de chiffres s allonge si le dernier numero l exige (100 fichiers et plus)
  const last = Math.max(0, Math.floor(o.numbering.start)) + files.length - 1;
  const digits = Math.max(1, Math.min(8, Math.floor(o.numbering.digits)), String(last).length);
  const items: PlanItem[] = files.map((f, i) => {
    const { folder, stem, ext } = splitPath(f.path);
    // nouveau nom pas encore saisi : rien a renommer
    const newStem = o.whole && !o.name.trim() ? `` : composeStem(stem, f, i, digits, o, now);
    const file = ext ? newStem + `.` + ext : newStem;
    const bad = invalidStem(newStem, stem);
    const newPath = joinPath(folder, file);
    const status: PlanStatus = bad ?? (newPath === f.path ? `same` : `ok`);
    return { path: f.path, newPath, from: baseName(f.path), to: file, status };
  });
  markConflicts(items, existingLower);
  return items;
}

/** Plan de deplacement vers `dest` (chemin du dossier ; chaine vide pour la racine). */
export function movePlan(files: FileInfo[], dest: string, existingLower: ReadonlySet<string>): PlanItem[] {
  const items: PlanItem[] = files.map((f) => {
    const name = baseName(f.path);
    const newPath = joinPath(dest, name);
    return { path: f.path, newPath, from: f.path, to: newPath, status: newPath === f.path ? `same` : `ok` };
  });
  markConflicts(items, existingLower);
  return items;
}

function markConflicts(items: PlanItem[], existingLower: ReadonlySet<string>): void {
  const count = new Map<string, number>();
  for (const it of items) if (it.status === `ok`) count.set(it.newPath.toLowerCase(), (count.get(it.newPath.toLowerCase()) ?? 0) + 1);
  for (const it of items) {
    if (it.status !== `ok`) continue;
    const low = it.newPath.toLowerCase();
    const taken = existingLower.has(low) && low !== it.path.toLowerCase();
    if (taken || (count.get(low) ?? 0) > 1) it.status = `conflict`;
  }
}

/* ------------------------------------------------------------------ tags et proprietes */

export type Frontmatter = Record<string, unknown>;

export const normalizeTag = (t: string): string => t.trim().replace(/^#+/, ``).replace(/\s+/g, `-`);

/** Lit la propriete tags telle qu Obsidian l accepte : liste, ou texte separe par des virgules ou des espaces. */
export function readTags(v: unknown): string[] {
  const raw = Array.isArray(v) ? v.filter((x) => typeof x === `string` || typeof x === `number`).map((x) => String(x)) : typeof v === `string` ? v.split(/[,\s]+/) : [];
  return raw.map(normalizeTag).filter((x) => x !== ``);
}

export interface FmChange {
  /** Anciennes valeurs des cles modifiees ; undefined signifie que la cle n existait pas. */
  before: Array<[string, unknown]>;
}

const clone = <T>(v: T): T => (v === undefined ? v : (JSON.parse(JSON.stringify(v)) as T));
const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

/** Ajoute et retire des tags dans la propriete tags ; renvoie null si rien ne change. */
export function applyTags(fm: Frontmatter, add: string[], remove: string[]): FmChange | null {
  const old = fm.tags;
  const list = readTags(old);
  const drop = new Set(remove.map((x) => normalizeTag(x).toLowerCase()));
  const next = list.filter((x) => !drop.has(x.toLowerCase()));
  const have = new Set(next.map((x) => x.toLowerCase()));
  for (const a of add.map(normalizeTag)) {
    if (a && !have.has(a.toLowerCase())) {
      next.push(a);
      have.add(a.toLowerCase());
    }
  }
  if (same(next, list)) return null;
  const before: Array<[string, unknown]> = [[`tags`, clone(old)]];
  fm.tags = next;
  return { before };
}

export type PropAction = `set` | `add` | `remove`;
export interface PropOp {
  key: string;
  action: PropAction;
  value: string;
}

const text = (v: unknown): string => (typeof v === `string` ? v : typeof v === `number` || typeof v === `boolean` ? String(v) : JSON.stringify(v));
const splitList = (v: string): string[] => v.split(`,`).map((x) => x.trim()).filter((x) => x !== ``);

/** Convertit le texte saisi vers le type de la valeur qui existe deja (nombre, oui ou non). */
function coerce(value: string, existing: unknown): unknown {
  const v = value.trim();
  if (typeof existing === `number` && v !== `` && !Number.isNaN(Number(v))) return Number(v);
  if (typeof existing === `boolean`) {
    if (v.toLowerCase() === `true`) return true;
    if (v.toLowerCase() === `false`) return false;
  }
  return value;
}

function nextValue(op: PropOp, existing: unknown): { keep: true } | { del: true } | { value: unknown } {
  const val = op.value.trim();
  if (op.action === `set`) {
    if (Array.isArray(existing)) return { value: splitList(op.value) };
    return { value: coerce(op.value, existing) };
  }
  if (op.action === `add`) {
    if (val === ``) return { keep: true };
    if (Array.isArray(existing)) {
      const list: unknown[] = existing;
      return list.map(text).includes(val) ? { keep: true } : { value: [...list, val] };
    }
    if (existing === undefined || existing === null || existing === ``) return { value: [val] };
    return text(existing) === val ? { keep: true } : { value: [existing, val] };
  }
  if (existing === undefined) return { keep: true };
  if (val === ``) return { del: true };
  if (Array.isArray(existing)) {
    const rest = (existing as unknown[]).filter((x) => text(x) !== val);
    return rest.length === existing.length ? { keep: true } : { value: rest };
  }
  return text(existing) === val ? { del: true } : { keep: true };
}

/** Applique les operations dans l ordre ; renvoie null si rien ne change. */
export function applyPropOps(fm: Frontmatter, ops: PropOp[]): FmChange | null {
  const before = new Map<string, unknown>();
  for (const op of ops) {
    const key = op.key.trim();
    if (!key || key === `__proto__` || key === `constructor` || key === `prototype`) continue;
    const existing = fm[key];
    const n = nextValue({ ...op, key }, existing);
    if (`keep` in n) continue;
    if (!before.has(key)) before.set(key, clone(existing));
    if (`del` in n) delete fm[key];
    else fm[key] = n.value;
  }
  const changed = [...before.entries()].filter(([k, v]) => !same(v, fm[k]));
  return changed.length ? { before: changed } : null;
}

function restoreKeys(fm: Frontmatter, before: Array<[string, unknown]>): void {
  for (const [k, v] of before) {
    if (v === undefined) delete fm[k];
    else fm[k] = clone(v);
  }
}

/* ------------------------------------------------------------------ execution et annulation */

/** Ce que les modifications en masse demandent a Obsidian. */
export interface FileOps {
  /** Fichier ou dossier ; les liens internes sont mis a jour selon le reglage d Obsidian. */
  rename: (from: string, to: string) => Promise<void>;
  trash: (path: string) => Promise<void>;
  createFolder: (path: string) => Promise<void>;
  editFrontMatter: (path: string, fn: (fm: Frontmatter) => void) => Promise<void>;
}

export type UndoEntry =
  | { kind: `move`; label: string; moves: Array<{ from: string; to: string }> }
  | { kind: `props`; label: string; edits: Array<{ path: string; before: Array<[string, unknown]>; after: unknown[] }> };

export interface RunReport {
  done: number;
  skipped: number;
  failed: Array<{ path: string; error: string }>;
  undo: UndoEntry | null;
}

const message = (e: unknown): string => (e instanceof Error ? e.message : String(e));

/** Execute un plan de renommage ou de deplacement : les lignes `ok` seulement, une a une. */
export async function runMoves(ops: FileOps, plan: PlanItem[], label: string): Promise<RunReport> {
  const moves: Array<{ from: string; to: string }> = [];
  const failed: RunReport[`failed`] = [];
  let skipped = 0;
  for (const it of plan) {
    if (it.status !== `ok`) {
      skipped++;
      continue;
    }
    try {
      await ops.rename(it.path, it.newPath);
      moves.push({ from: it.path, to: it.newPath });
    } catch (e) {
      failed.push({ path: it.path, error: message(e) });
    }
  }
  return { done: moves.length, skipped, failed, undo: moves.length ? { kind: `move`, label, moves } : null };
}

/** Modifie les proprietes de chaque note ; `change` renvoie null quand la note n a rien a changer. */
export async function runEdits(ops: FileOps, paths: string[], change: (fm: Frontmatter) => FmChange | null, label: string): Promise<RunReport> {
  const edits: Array<{ path: string; before: Array<[string, unknown]>; after: unknown[] }> = [];
  const failed: RunReport[`failed`] = [];
  let skipped = 0;
  for (const path of paths) {
    try {
      const box: { v: FmChange | null; after: unknown[] } = { v: null, after: [] };
      await ops.editFrontMatter(path, (fm) => {
        box.v = change(fm);
        box.after = box.v?.before.map(([k]) => clone(fm[k])) ?? [];
      });
      if (box.v) edits.push({ path, before: box.v.before, after: box.after });
      else skipped++;
    } catch (e) {
      failed.push({ path, error: message(e) });
    }
  }
  return { done: edits.length, skipped, failed, undo: edits.length ? { kind: `props`, label, edits } : null };
}

/** Met des fichiers a la corbeille un a un. Pas d annulation : la restauration se fait depuis la corbeille. */
export async function runTrash(ops: FileOps, paths: string[]): Promise<RunReport> {
  const failed: RunReport[`failed`] = [];
  let done = 0;
  for (const path of paths) {
    try {
      await ops.trash(path);
      done++;
    } catch (e) {
      failed.push({ path, error: message(e) });
    }
  }
  return { done, skipped: 0, failed, undo: null };
}

/** Annule une operation : les deplacements en sens inverse, les proprietes par restauration des anciennes valeurs. */
export async function undoEntry(ops: FileOps, entry: UndoEntry): Promise<{ restored: number; failed: number }> {
  let restored = 0;
  let failed = 0;
  if (entry.kind === `move`) {
    for (const m of [...entry.moves].reverse()) {
      try {
        await ops.rename(m.to, m.from);
        restored++;
      } catch {
        failed++;
      }
    }
  } else {
    for (const e of entry.edits) {
      try {
        let kept = 0;
        await ops.editFrontMatter(e.path, (fm) => {
          // une propriete modifiee depuis l operation garde sa nouvelle valeur
          const untouched = e.before.filter(([k], i) => same(fm[k], e.after[i]));
          kept = e.before.length - untouched.length;
          restoreKeys(fm, untouched);
        });
        if (kept) failed++;
        else restored++;
      } catch {
        failed++;
      }
    }
  }
  return { restored, failed };
}
