import type { Condition, SortDir, SortKey, TextLevel } from "./types";

/** Une recherche memorisee : historique (sans nom) ou favori (avec nom). */
export interface SavedSearch {
  name: string;
  query: string;
  conditions: Condition[];
  level: TextLevel;
  sort: SortKey;
  sortDir?: SortDir;
}

export const FAVORITES_FILE = `Recherches.md`;
export const HISTORY_MAX = 10;

const FENCE = "```";
const BLOCK = /```needle\n([^\n]*)\n```/;

/** Cle de comparaison : deux recherches identiques (hors nom) ont la meme cle. */
export function searchKey(x: Pick<SavedSearch, `query` | `conditions` | `level` | `sort` | `sortDir`>): string {
  return JSON.stringify([x.query.trim(), x.level, x.sort, x.sortDir ?? ``, x.conditions.map((c) => [c.field, c.op, c.mode, c.key ?? ``, c.value ?? ``, c.value2 ?? ``, c.off ? 1 : 0])]);
}

function oneLine(text: string): string {
  return text.replace(/[\r\n]+/g, ` `).trim();
}

/** Ajoute une recherche en tete de l historique, sans doublon, limite a HISTORY_MAX. */
export function pushHistory(list: SavedSearch[], entry: SavedSearch): SavedSearch[] {
  const key = searchKey(entry);
  const rest = list.filter((x) => searchKey(x) !== key);
  return [{ ...entry, name: `` }, ...rest].slice(0, HISTORY_MAX);
}

function isCondition(x: unknown): x is Condition {
  if (typeof x !== `object` || x === null) return false;
  const c = x as Record<string, unknown>;
  return typeof c.id === `string` && typeof c.field === `string` && typeof c.op === `string` && (c.mode === `AND` || c.mode === `OR` || c.mode === `NOT`);
}

/** Ne garde d une condition que des valeurs du bon type : un fichier modifie a la main ne peut pas faire echouer une recherche. */
function cleanCondition(c: Condition): Condition {
  const out: Condition = { id: c.id, field: c.field, op: c.op, mode: c.mode };
  for (const k of [`key`, `value`, `value2`] as const) {
    const v: unknown = c[k];
    if (typeof v === `string`) out[k] = v;
    else if (typeof v === `number` || typeof v === `boolean`) out[k] = String(v);
  }
  if (c.off === true) out.off = true;
  return out;
}

const SORT_KEYS = [`relevance`, `modified`, `created`, `name`, `size`, `ext`];

/** Une recherche memorisee valide, quelle que soit la forme (modifiee a la main) de l objet relu. */
function fromRaw(j: Record<string, unknown>, name: string): SavedSearch {
  const conditions = Array.isArray(j.conditions) ? (j.conditions as unknown[]).filter(isCondition).map(cleanCondition) : [];
  const level = j.level === `is` || j.level === `isExact` ? j.level : `contains`;
  const sort = typeof j.sort === `string` && SORT_KEYS.includes(j.sort) ? (j.sort as SortKey) : `relevance`;
  return { name, query: typeof j.query === `string` ? j.query : ``, conditions, level, sort, ...(j.sortDir === `asc` || j.sortDir === `desc` ? { sortDir: j.sortDir } : {}) };
}

/** Rend sures les recherches relues depuis les reglages du plugin (fichier data.json modifiable a la main). */
export function cleanSaved(list: unknown): SavedSearch[] {
  if (!Array.isArray(list)) return [];
  const objects = (list as unknown[]).slice(0, HISTORY_MAX).filter((x): x is Record<string, unknown> => typeof x === `object` && x !== null);
  return objects.map((j) => fromRaw(j, typeof j.name === `string` ? j.name : ``));
}

interface Section {
  name: string;
  /** Texte d origine de la section, titre compris. */
  raw: string;
  fav: SavedSearch | null;
  /** Texte ajoute a la main dans la section d un favori. */
  note: string;
}

/** Decoupe le fichier en introduction puis sections `##`. Les fins de ligne Windows sont acceptees. */
function readSections(markdown: string): { head: string; sections: Section[] } {
  const [head, ...parts] = markdown.replace(/^\uFEFF/, ``).replace(/\r\n?/g, `\n`).split(/^## /m);
  const sections = parts.map((part): Section => {
    const nl = part.indexOf(`\n`);
    const name = (nl < 0 ? part : part.slice(0, nl)).trim();
    const section: Section = { name, raw: `## ` + part.trimEnd(), fav: null, note: `` };
    const m = BLOCK.exec(part);
    if (!name || !m || nl < 0) return section;
    try {
      section.fav = fromRaw(JSON.parse(m[1]) as Record<string, unknown>, name);
    } catch {
      return section; // bloc modifie a la main et devenu illisible : garde tel quel
    }
    // les lignes `- libelle : valeur` sont reecrites par le plugin, le reste appartient a l utilisateur
    const before = part.slice(nl + 1, m.index).split(`\n`).filter((l) => !/^- [^:]+ : /.test(l)).join(`\n`);
    section.note = [before.trim(), part.slice(m.index + m[0].length).trim()].filter((t) => t !== ``).join(`\n\n`);
    return section;
  });
  return { head, sections };
}

/** Relit le fichier des favoris ; ignore sans erreur tout bloc illisible. */
export function parseFavorites(markdown: string): SavedSearch[] {
  return readSections(markdown).sections.flatMap((x) => (x.fav ? [x.fav] : []));
}

/**
 * Ecrit le fichier .md des favoris : lisible dans Obsidian, avec un bloc technique relu par le plugin.
 * `previous` : contenu actuel du fichier, dont tout ce qui n a pas ete ecrit par le plugin est conserve.
 */
export function serializeFavorites(list: SavedSearch[], describe: (c: Condition) => string, labels: { title: string; text: string; level: string; criteria: string; hint: string }, previous = ``): string {
  const old = readSections(previous);
  const used = new Set<Section>();
  const out: string[] = [old.head.trim() || `# ` + labels.title + `\n\n` + labels.hint, ``];
  for (const f of list) {
    const free = old.sections.filter((x) => x.fav && !used.has(x));
    // meme nom, sinon meme recherche (favori renomme)
    const same = free.find((x) => x.name === oneLine(f.name)) ?? free.find((x) => x.fav && searchKey(x.fav) === searchKey(f) && !list.some((y) => oneLine(y.name) === x.name));
    if (same) used.add(same);
    out.push(`## ` + oneLine(f.name), ``);
    out.push(`- ${labels.text} : ${oneLine(f.query) || `-`}`);
    out.push(`- ${labels.level} : ${f.level}`);
    out.push(`- ${labels.criteria} : ${f.conditions.length > 0 ? f.conditions.map((c) => describe(c)).join(` ; `) : `-`}`, ``);
    out.push(FENCE + `needle`, JSON.stringify({ query: f.query, conditions: f.conditions, level: f.level, sort: f.sort, sortDir: f.sortDir }), FENCE, ``);
    if (same?.note) out.push(same.note, ``);
  }
  for (const x of old.sections) if (!x.fav) out.push(x.raw, ``);
  return out.join(`\n`);
}
