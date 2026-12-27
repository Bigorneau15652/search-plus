import { describe, expect, it } from "vitest";
import { applyTags, defaultRenameOptions, invalidStem, readTags, renamePlan, splitPath } from "../src/core/bulk";
import { extractContent } from "../src/core/extractors";
import { parseFavorites, serializeFavorites, type SavedSearch } from "../src/core/favorites";

const labels = { title: `Recherches`, text: `Texte`, level: `Niveau`, criteria: `Critères`, hint: `Fichier géré par le plugin.` };
const fav = (name: string, query = name): SavedSearch => ({ name, query, conditions: [], level: `contains`, sort: `relevance` });
const write = (list: SavedSearch[], previous = ``): string => serializeFavorites(list, () => ``, labels, previous);
const names = (md: string): string[] => parseFavorites(md).map((f) => f.name);

describe(`fichier des favoris`, () => {
  it(`est relu avec des fins de ligne Windows et une marque d ordre des octets`, () => {
    const md = `\uFEFF` + write([fav(`A`), fav(`B`)]).replace(/\n/g, `\r\n`);
    expect(names(md)).toEqual([`A`, `B`]);
    expect(names(write([...parseFavorites(md), fav(`C`)], md))).toEqual([`A`, `B`, `C`]);
  });

  it(`conserve le texte ajoute a la main et les blocs illisibles`, () => {
    let md = write([fav(`A`), fav(`B`)]);
    md = md.replace(`Fichier géré par le plugin.`, `Mon introduction.`).replace(`## B`, `Une note sous A.\n\n## B`) + `\n## Mes idées\n\n- à garder\n`;
    md = md.replace(/(## B[\s\S]*?```needle\n)[^\n]*/, `$1{cassé`);
    const next = write([fav(`A`), fav(`C`)], md);
    expect(next).toContain(`Mon introduction.`);
    expect(next).toContain(`Une note sous A.`);
    expect(next).toContain(`## Mes idées\n\n- à garder`);
    expect(next).toContain(`{cassé`);
    expect(names(next)).toEqual([`A`, `C`]);
  });

  it(`est stable d une ecriture a l autre et suit un favori renomme ou supprime`, () => {
    const md = write([fav(`A`)]).replace(`\n\`\`\`needle`, `\nRemarque avant le bloc\n\n\`\`\`needle`);
    const once = write(parseFavorites(md), md);
    expect(write(parseFavorites(once), once)).toBe(once);
    expect(once).toContain(`Remarque avant le bloc`);
    expect(write([{ ...fav(`A`), name: `Nouveau nom` }], once)).toContain(`Remarque avant le bloc`);
    expect(write([], once)).not.toContain(`## A`);
    expect(write([], once)).not.toContain(`Remarque`);
  });

  it(`ne detruit pas une note personnelle du meme nom`, () => {
    const own = `# Mes recherches\n\nTexte personnel.\n\n## Chapitre\n\nContenu.\n`;
    const next = write([fav(`A`)], own);
    expect(next).toContain(`Texte personnel.`);
    expect(next).toContain(`## Chapitre\n\nContenu.`);
    expect(names(next)).toEqual([`A`]);
  });
});

describe(`noms de fichiers et tags`, () => {
  it(`refuse les caracteres qui cassent les liens seulement quand ils sont ajoutes`, () => {
    for (const name of [`#1 note`, `a^b`, `[2026] note`]) expect(invalidStem(name, `note`)).toBe(`chars`);
    expect(invalidStem(`Lot #2 bis`, `Lot #2`)).toBeNull();
    const plan = renamePlan([{ path: `d/note.md`, ctime: 0, mtime: 0 }], { ...defaultRenameOptions(), prefix: `[2026] ` }, new Set());
    expect(plan[0].status).toBe(`chars`);
  });

  it(`garde l extension excalidraw entiere`, () => {
    expect(splitPath(`d/plan.excalidraw.md`)).toEqual({ folder: `d`, stem: `plan`, ext: `excalidraw.md` });
    const plan = renamePlan([{ path: `d/plan.excalidraw.md`, ctime: 0, mtime: 0 }], { ...defaultRenameOptions(), suffix: ` v2` }, new Set());
    expect(plan[0].to).toBe(`plan v2.excalidraw.md`);
  });

  it(`ignore les elements vides de la propriete tags`, () => {
    expect(readTags([null, ``, 2026, `audit`])).toEqual([`2026`, `audit`]);
    const fm: Record<string, unknown> = { tags: [null] };
    applyTags(fm, [`projet`], []);
    expect(fm.tags).toEqual([`projet`]);
  });
});

describe(`lecture d un fichier indisponible`, () => {
  it(`est signalee pour ne pas etre memorisee`, async () => {
    const offline = () => Promise.reject(new Error(`hors ligne`));
    expect((await extractContent({ ext: `docx`, readText: offline, readBinary: offline })).failed).toBe(true);
    expect((await extractContent({ ext: `txt`, readText: () => Promise.resolve(``), readBinary: offline })).failed).toBeUndefined();
  });
});
