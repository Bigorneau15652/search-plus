import { describe, expect, it } from "vitest";
import {
  applyPropOps,
  applyTags,
  defaultRenameOptions,
  formatDate,
  invalidStem,
  movePlan,
  readTags,
  renamePlan,
  replaceAll,
  runEdits,
  runMoves,
  runTrash,
  splitPath,
  undoEntry,
  type FileOps,
  type Frontmatter,
} from "../src/core/bulk";

const day = (y: number, m: number, d: number): number => new Date(y, m - 1, d, 12).getTime();
const file = (path: string, c = day(2026, 10, 1), m = day(2026, 11, 12)) => ({ path, ctime: c, mtime: m });
const none = new Set<string>();

describe(`chemins et dates`, () => {
  it(`separe dossier, nom et extension`, () => {
    expect(splitPath(`Energie/Audits/Plan de comptage.md`)).toEqual({ folder: `Energie/Audits`, stem: `Plan de comptage`, ext: `md` });
    expect(splitPath(`Racine.pdf`)).toEqual({ folder: ``, stem: `Racine`, ext: `pdf` });
    expect(splitPath(`Dossier/.cache`)).toEqual({ folder: `Dossier`, stem: `.cache`, ext: `` });
    expect(splitPath(`A/dessin.excalidraw.md`)).toEqual({ folder: `A`, stem: `dessin`, ext: `excalidraw.md` });
  });

  it(`formate les dates`, () => {
    const ms = day(2026, 3, 7);
    expect(formatDate(ms, `YYYY-MM-DD`)).toBe(`2026-03-07`);
    expect(formatDate(ms, `DD-MM-YYYY`)).toBe(`07-03-2026`);
    expect(formatDate(ms, `YYYYMMDD`)).toBe(`20260307`);
    expect(formatDate(ms, `YYYY-MM`)).toBe(`2026-03`);
  });

  it(`remplace sans interpreter les caracteres speciaux`, () => {
    expect(replaceAll(`a.b (1) a.b`, `a.b`, `$&`, true)).toBe(`$& (1) $&`);
    expect(replaceAll(`Bâtiment bâtiment`, `bâtiment`, `bât.`, false)).toBe(`bât. bât.`);
    expect(replaceAll(`Bâtiment bâtiment`, `bâtiment`, `bât.`, true)).toBe(`Bâtiment bât.`);
    expect(replaceAll(`abc`, ``, `x`, false)).toBe(`abc`);
  });

  it(`refuse les noms invalides`, () => {
    expect(invalidStem(``)).toBe(`empty`);
    expect(invalidStem(`  `)).toBe(`empty`);
    expect(invalidStem(`a/b`)).toBe(`chars`);
    expect(invalidStem(`a:b`)).toBe(`chars`);
    expect(invalidStem(`.cache`)).toBe(`dot`);
    expect(invalidStem(`fin.`)).toBe(`dot`);
    expect(invalidStem(`x`.repeat(201))).toBe(`long`);
    expect(invalidStem(`Audit énergétique (2026)`)).toBeNull();
  });
});

describe(`plan de renommage`, () => {
  const files = [file(`Energie/Audit B.pdf`), file(`Energie/Plan.md`, day(2026, 9, 3), day(2026, 10, 2)), file(`Contrats/Contrat.docx`)];

  it(`compose prefixe, date, nom, suffixe et numero dans l ordre de la liste`, () => {
    const o = defaultRenameOptions();
    o.date = { on: true, source: `modified`, format: `YYYY-MM-DD`, position: `before` };
    o.numbering = { on: true, start: 1, digits: 2, position: `after` };
    o.find = `Audit`;
    o.replace = `Bilan`;
    o.separator = ` - `;
    const plan = renamePlan(files, o, none);
    expect(plan.map((p) => p.to)).toEqual([`2026-11-12 - Bilan B - 01.pdf`, `2026-10-02 - Plan - 02.md`, `2026-11-12 - Contrat - 03.docx`]);
    expect(plan.every((p) => p.status === `ok`)).toBe(true);
    expect(plan[0].newPath).toBe(`Energie/2026-11-12 - Bilan B - 01.pdf`);
  });

  it(`remplace tout le nom et garde l espace tape avant le numero`, () => {
    const o = defaultRenameOptions();
    o.whole = true;
    o.name = `Saint-Charles `;
    o.find = `Audit`;
    o.numbering.on = true;
    expect(renamePlan(files, o, none).map((p) => p.to)).toEqual([`Saint-Charles 01.pdf`, `Saint-Charles 02.md`, `Saint-Charles 03.docx`]);
    o.numbering.start = 99;
    expect(renamePlan(files, o, none).map((p) => p.to)[0]).toBe(`Saint-Charles 099.pdf`);
    o.name = `  `;
    expect(renamePlan(files, o, none).every((p) => p.status === `empty`)).toBe(true);
  });

  it(`garde l extension et le dossier`, () => {
    const o = defaultRenameOptions();
    o.prefix = `Z_`;
    const plan = renamePlan([file(`A/B/rapport.final.docx`)], o, none);
    expect(plan[0].newPath).toBe(`A/B/Z_rapport.final.docx`);
  });

  it(`utilise la date de creation ou du jour`, () => {
    const o = defaultRenameOptions();
    o.date = { on: true, source: `created`, format: `DD-MM-YYYY`, position: `after` };
    o.separator = ` - `;
    expect(renamePlan([file(`a.md`)], o, none)[0].to).toBe(`a - 01-10-2026.md`);
    o.date.source = `today`;
    expect(renamePlan([file(`a.md`)], o, none, day(2027, 1, 5))[0].to).toBe(`a - 05-01-2027.md`);
  });

  it(`signale un fichier inchange`, () => {
    expect(renamePlan([file(`a.md`)], defaultRenameOptions(), none)[0].status).toBe(`same`);
  });

  it(`signale un conflit avec un fichier existant sans tenir compte de la casse`, () => {
    const o = defaultRenameOptions();
    o.find = `Plan`;
    o.replace = `Audit B`;
    const existing = new Set([`energie/audit b.md`, `energie/plan.md`]);
    expect(renamePlan([file(`Energie/Plan.md`)], o, existing)[0].status).toBe(`conflict`);
  });

  it(`accepte de changer seulement la casse du propre nom`, () => {
    const o = defaultRenameOptions();
    o.find = `plan`;
    o.replace = `PLAN`;
    const plan = renamePlan([file(`Energie/plan.md`)], o, new Set([`energie/plan.md`]));
    expect(plan[0].status).toBe(`ok`);
    expect(plan[0].to).toBe(`PLAN.md`);
  });

  it(`signale deux fichiers qui recevraient le meme nom`, () => {
    const o = defaultRenameOptions();
    o.find = ` `;
    o.replace = ``;
    const plan = renamePlan([file(`A/a b.md`), file(`A/a  b.md`)], o, new Set([`a/a b.md`, `a/a  b.md`]));
    expect(plan.map((p) => p.status)).toEqual([`conflict`, `conflict`]);
  });

  it(`signale un renommage vers le nom d un fichier qui ne change pas`, () => {
    const o = defaultRenameOptions();
    o.find = `1`;
    o.replace = ``;
    const plan = renamePlan([file(`A/note1.md`), file(`A/note.md`)], o, new Set([`a/note1.md`, `a/note.md`]));
    expect(plan.map((p) => p.status)).toEqual([`conflict`, `same`]);
  });

  it(`refuse un nom vide ou invalide`, () => {
    const o = defaultRenameOptions();
    o.find = `Plan`;
    o.replace = ``;
    expect(renamePlan([file(`Plan.md`)], o, none)[0].status).toBe(`empty`);
    o.replace = `a/b`;
    expect(renamePlan([file(`Plan.md`)], o, none)[0].status).toBe(`chars`);
  });
});

describe(`plan de deplacement`, () => {
  it(`calcule la destination et les conflits`, () => {
    const files = [file(`A/x.md`), file(`B/y.pdf`), file(`Cible/z.md`)];
    const plan = movePlan(files, `Cible`, new Set([`cible/y.pdf`]));
    expect(plan.map((p) => p.status)).toEqual([`ok`, `conflict`, `same`]);
    expect(plan[0].newPath).toBe(`Cible/x.md`);
  });

  it(`deplace vers la racine`, () => {
    expect(movePlan([file(`A/x.md`)], ``, none)[0].newPath).toBe(`x.md`);
  });

  it(`signale deux fichiers de meme nom vers le meme dossier`, () => {
    const plan = movePlan([file(`A/x.md`), file(`B/x.md`)], `C`, none);
    expect(plan.map((p) => p.status)).toEqual([`conflict`, `conflict`]);
  });
});

describe(`tags`, () => {
  it(`lit les trois ecritures de la propriete tags`, () => {
    expect(readTags([`a`, `#b`, ` c `])).toEqual([`a`, `b`, `c`]);
    expect(readTags(`a, b c`)).toEqual([`a`, `b`, `c`]);
    expect(readTags(undefined)).toEqual([]);
    expect(readTags(12)).toEqual([]);
  });

  it(`ajoute sans doublon et retire sans toucher aux tags enfants`, () => {
    const fm: Frontmatter = { tags: [`energie`, `chauffage/gaz`, `chauffage`] };
    const ch = applyTags(fm, [`Energie`, `#audit`], [`chauffage`]);
    expect(fm.tags).toEqual([`energie`, `chauffage/gaz`, `audit`]);
    expect(ch?.before).toEqual([[`tags`, [`energie`, `chauffage/gaz`, `chauffage`]]]);
  });

  it(`ne change rien quand il n y a rien a faire`, () => {
    const fm: Frontmatter = { tags: `a b` };
    expect(applyTags(fm, [`a`], [`zzz`])).toBeNull();
    expect(fm.tags).toBe(`a b`);
  });

  it(`cree la propriete quand elle manque`, () => {
    const fm: Frontmatter = {};
    applyTags(fm, [`nouveau`], []);
    expect(fm.tags).toEqual([`nouveau`]);
  });
});

describe(`proprietes`, () => {
  it(`remplace en respectant le type existant`, () => {
    const fm: Frontmatter = { surface: 12, actif: true, statut: `a faire` };
    applyPropOps(fm, [
      { key: `surface`, action: `set`, value: `15.5` },
      { key: `actif`, action: `set`, value: `false` },
      { key: `statut`, action: `set`, value: `En cours` },
      { key: `neuf`, action: `set`, value: `x` },
    ]);
    expect(fm).toEqual({ surface: 15.5, actif: false, statut: `En cours`, neuf: `x` });
  });

  it(`ajoute a une liste, cree une liste et convertit un texte`, () => {
    const fm: Frontmatter = { alias: [`a`], resp: `Marie` };
    applyPropOps(fm, [
      { key: `alias`, action: `add`, value: `b` },
      { key: `alias`, action: `add`, value: `a` },
      { key: `resp`, action: `add`, value: `Paul` },
      { key: `equipe`, action: `add`, value: `X` },
    ]);
    expect(fm).toEqual({ alias: [`a`, `b`], resp: [`Marie`, `Paul`], equipe: [`X`] });
  });

  it(`supprime une propriete ou une valeur de liste`, () => {
    const fm: Frontmatter = { ancien: 1, alias: [`a`, `b`], statut: `x` };
    const ch = applyPropOps(fm, [
      { key: `ancien`, action: `remove`, value: `` },
      { key: `alias`, action: `remove`, value: `a` },
      { key: `statut`, action: `remove`, value: `autre` },
      { key: `absent`, action: `remove`, value: `` },
    ]);
    expect(fm).toEqual({ alias: [`b`], statut: `x` });
    expect(ch?.before.map(([k]) => k).sort()).toEqual([`alias`, `ancien`]);
  });

  it(`ignore les cles dangereuses et renvoie null sans changement`, () => {
    const fm: Frontmatter = { a: 1 };
    expect(applyPropOps(fm, [{ key: `__proto__`, action: `set`, value: `x` }, { key: `constructor`, action: `set`, value: `x` }])).toBeNull();
    expect(Object.keys(fm)).toEqual([`a`]);
    expect(({} as Record<string, unknown>).x).toBeUndefined();
  });
});

function fake(failOn: string[] = []) {
  const files = new Map<string, Frontmatter>();
  const renames: Array<[string, string]> = [];
  const ops: FileOps = {
    rename: async (a, b) => {
      if (failOn.includes(a)) throw new Error(`verrouille`);
      renames.push([a, b]);
    },
    trash: async () => undefined,
    createFolder: async () => undefined,
    editFrontMatter: async (p, fn) => {
      if (failOn.includes(p)) throw new Error(`verrouille`);
      const fm = files.get(p) ?? {};
      files.set(p, fm);
      fn(fm);
    },
  };
  return { ops, files, renames };
}

describe(`execution et annulation`, () => {
  it(`execute les lignes ok, ignore les autres et continue apres une erreur`, async () => {
    const { ops, renames } = fake([`B/b.md`]);
    const plan = movePlan([file(`A/a.md`), file(`B/b.md`), file(`C/c.md`), file(`Dest/d.md`)], `Dest`, none);
    const rep = await runMoves(ops, plan, `Déplacer`);
    expect(renames).toEqual([
      [`A/a.md`, `Dest/a.md`],
      [`C/c.md`, `Dest/c.md`],
    ]);
    expect(rep.done).toBe(2);
    expect(rep.skipped).toBe(1);
    expect(rep.failed).toEqual([{ path: `B/b.md`, error: `verrouille` }]);
  });

  it(`annule un deplacement en sens inverse`, async () => {
    const { ops, renames } = fake();
    const rep = await runMoves(ops, movePlan([file(`A/a.md`), file(`B/b.md`)], `Dest`, none), `Déplacer`);
    renames.length = 0;
    const res = await undoEntry(ops, rep.undo!);
    expect(renames).toEqual([
      [`Dest/b.md`, `B/b.md`],
      [`Dest/a.md`, `A/a.md`],
    ]);
    expect(res).toEqual({ restored: 2, failed: 0 });
  });

  it(`annule une modification de proprietes et de tags`, async () => {
    const { ops, files } = fake();
    files.set(`n1.md`, { tags: [`a`], statut: `x` });
    files.set(`n2.md`, { statut: `x` });
    const rep = await runEdits(ops, [`n1.md`, `n2.md`, `n3.md`], (fm) => applyPropOps(fm, [{ key: `statut`, action: `set`, value: `y` }]), `Propriétés`);
    expect(rep.done).toBe(3);
    expect(files.get(`n3.md`)).toEqual({ statut: `y` });
    await undoEntry(ops, rep.undo!);
    expect(files.get(`n1.md`)).toEqual({ tags: [`a`], statut: `x` });
    expect(files.get(`n2.md`)).toEqual({ statut: `x` });
    expect(files.get(`n3.md`)).toEqual({});
  });

  it(`l annulation conserve une valeur modifiee depuis et la signale`, async () => {
    const { ops, files } = fake();
    files.set(`n1.md`, { statut: `x`, lot: `1` });
    const rep = await runEdits(ops, [`n1.md`], (fm) => applyPropOps(fm, [{ key: `statut`, action: `set`, value: `y` }, { key: `lot`, action: `set`, value: `2` }]), `Propriétés`);
    files.get(`n1.md`)!.statut = `saisi ensuite`;
    const res = await undoEntry(ops, rep.undo!);
    expect(files.get(`n1.md`)).toEqual({ statut: `saisi ensuite`, lot: `1` });
    expect(res).toEqual({ restored: 0, failed: 1 });
  });

  it(`compte les notes sans changement comme ignorees et ne cree pas d annulation vide`, async () => {
    const { ops, files } = fake();
    files.set(`n1.md`, { tags: [`a`] });
    const rep = await runEdits(ops, [`n1.md`], (fm) => applyTags(fm, [`a`], []), `Tags`);
    expect(rep.done).toBe(0);
    expect(rep.skipped).toBe(1);
    expect(rep.undo).toBeNull();
  });
});

describe(`corbeille`, () => {
  it(`met chaque fichier a la corbeille et continue apres une erreur`, async () => {
    const trashed: string[] = [];
    const ops: FileOps = {
      rename: async () => undefined,
      trash: async (p) => {
        if (p === `B.md`) throw new Error(`verrouille`);
        trashed.push(p);
      },
      createFolder: async () => undefined,
      editFrontMatter: async () => undefined,
    };
    const rep = await runTrash(ops, [`A.md`, `B.md`, `C.md`]);
    expect(trashed).toEqual([`A.md`, `C.md`]);
    expect(rep.done).toBe(2);
    expect(rep.failed).toEqual([{ path: `B.md`, error: `verrouille` }]);
    expect(rep.undo).toBeNull();
  });
});
