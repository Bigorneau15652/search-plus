import { describe, expect, it } from "vitest";
import { SearchEngine, MAX_GRAPH_NODES } from "../src/core/engine";
import { safeFolder } from "../src/core/paths";
import { toBaseExpression } from "../src/core/base";
import { makeCondition } from "../src/core/conditions";
import { doc } from "./helpers";

describe(`securite`, () => {
  it(`le dossier des favoris reste dans le coffre`, () => {
    const d = `Search Plus`;
    expect(safeFolder(`../../etc`, d)).toBe(`etc`);
    expect(safeFolder(`a/../b`, d)).toBe(`a/b`);
    expect(safeFolder(`..`, d)).toBe(d);
    expect(safeFolder(`/`, d)).toBe(d);
    expect(safeFolder(`.obsidian/plugins`, d)).toBe(d);
    expect(safeFolder(`Mes recherches\\sous dossier`, d)).toBe(`Mes recherches/sous dossier`);
  });
  it(`l export Bases refuse une valeur non numerique pour supérieur et inférieur`, () => {
    const c = makeCondition(`property`, `gt`, { key: `surface`, value: `1 || true` });
    expect(toBaseExpression(c)).toBeNull();
    expect(toBaseExpression(makeCondition(`property`, `gt`, { key: `surface`, value: `120.5` }))).toContain(`> 120.5`);
  });
  it(`le graphique est borne pour une note tres liee`, () => {
    const e = new SearchEngine();
    const links: string[] = [];
    for (let i = 0; i < 2000; i++) links.push(`n${i}.md`);
    e.upsert(doc(`hub.md`, { links }));
    for (const l of links) e.upsert(doc(l, { links: [`hub.md`] }));
    const nb = e.neighborhood(`hub.md`, 3);
    expect(nb.nodes.length).toBeLessThanOrEqual(MAX_GRAPH_NODES);
    expect(nb.truncated).toBe(true);
  });
});

import { cleanSaved, parseFavorites } from "../src/core/favorites";
import { evaluateConditions } from "../src/core/query";

describe(`fichiers modifies a la main`, () => {
  it(`une valeur de mauvais type ne fait pas echouer la recherche`, () => {
    const md = "## Test\n\n```needle\n" + JSON.stringify({ query: `a`, level: `contains`, sort: `relevance`, conditions: [{ id: `x`, field: `name`, op: `contains`, mode: `AND`, value: 42, key: { a: 1 }, off: `oui` }] }) + "\n```\n";
    const list = parseFavorites(md);
    expect(list).toHaveLength(1);
    const c = list[0].conditions[0];
    expect(c.value).toBe(`42`);
    expect(c.key).toBeUndefined();
    expect(c.off).toBeUndefined();
    const ctx = { backlinks: new Map<string, Set<string>>(), now: Date.now() };
    expect(() => evaluateConditions(doc(`n.md`, {}), list[0].conditions, ctx)).not.toThrow();
  });
  it(`l historique des reglages est nettoye`, () => {
    expect(cleanSaved(`n importe quoi`)).toEqual([]);
    expect(cleanSaved([null, 3, { query: 5, conditions: `x` }])).toHaveLength(1);
    expect(cleanSaved(Array.from({ length: 50 }, () => ({ query: `a` })))).toHaveLength(10);
  });
});

import { zipSync } from "fflate";
import { mergeSettings } from "../src/obsidian/settings";
import { readZipEntries } from "../src/core/extractors/zip";

describe(`reglages abimes ou modifies a la main`, () => {
  it(`une valeur de mauvais type ne desactive pas le plafond de taille des fichiers`, () => {
    const s = mergeSettings({ maxFileSizeMB: `abc`, maxResults: `x`, excludedFolders: `dossier`, defaultJoin: `n importe quoi`, language: 42, indexDocuments: `oui` } as never);
    expect(s.maxFileSizeMB).toBe(50);
    expect(s.maxResults).toBe(100);
    expect(Array.isArray(s.excludedFolders)).toBe(true);
    expect(s.defaultJoin).toBe(`OR`);
    expect(s.language).toBe(`auto`);
    expect(s.indexDocuments).toBe(true);
    expect(500 * 1024 * 1024 > s.maxFileSizeMB * 1024 * 1024).toBe(true);
  });
  it(`les nombres hors limites sont ramenes dans l intervalle`, () => {
    expect(mergeSettings({ maxFileSizeMB: -5 }).maxFileSizeMB).toBe(0.1);
    expect(mergeSettings({ maxFileSizeMB: 1e9 }).maxFileSizeMB).toBe(1000);
    expect(mergeSettings({ maxFileSizeMB: NaN }).maxFileSizeMB).toBe(50);
    expect(mergeSettings({ maxResults: 100000 }).maxResults).toBe(1000);
    expect(mergeSettings({ maxResults: 3 }).maxResults).toBe(10);
  });
  it(`une liste de dossiers exclus est nettoyee`, () => {
    expect(mergeSettings({ excludedFolders: [`a`, 3, null, `b`] } as never).excludedFolders).toEqual([`a`, `b`]);
  });
  it(`une cle __proto__ du fichier de reglages ne modifie pas les objets`, () => {
    const hostile = JSON.parse(`{"__proto__":{"polluted":true},"maxResults":50}`);
    const s = mergeSettings(hostile);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    expect((s as unknown as Record<string, unknown>).polluted).toBeUndefined();
    expect(s.maxResults).toBe(50);
  });
});

/** Archive Word minimale dont l entree XML contient `size` octets nuls (tres compressible). */
function bigZip(size: number, name = `word/document.xml`): Uint8Array {
  return zipSync({ [name]: new Uint8Array(size) }, { level: 1 });
}

describe(`archives piegees (Word, Excel, PowerPoint)`, () => {
  it(`une entree qui annonce honnetement plus de 40 Mo est ignoree`, () => {
    const out = readZipEntries(bigZip(41 * 1024 * 1024), () => true);
    expect(out.size).toBe(0);
  });
  it(`une entree de taille raisonnable est lue`, () => {
    const out = readZipEntries(bigZip(1024), () => true);
    expect(out.size).toBe(1);
  });
  it(`une taille annoncee falsifiee ne fait pas gonfler la memoire`, () => {
    const z = bigZip(20 * 1024 * 1024);
    const v = new DataView(z.buffer, z.byteOffset, z.byteLength);
    let patched = 0;
    for (let i = 0; i + 30 < z.length; i++) {
      if (v.getUint32(i, true) === 0x04034b50) {
        v.setUint32(i + 22, 1000, true);
        patched++;
      } else if (v.getUint32(i, true) === 0x02014b50) {
        v.setUint32(i + 24, 1000, true);
        patched++;
      }
    }
    expect(patched).toBe(2);
    const out = readZipEntries(z, () => true);
    // la bibliotheque s arrete a la taille annoncee : les 20 Mo reels ne sont jamais decompresses
    expect(out.get(`word/document.xml`)?.length).toBeLessThanOrEqual(1000);
  }, 30_000);
  it(`le texte indexe d un document est borne a 400 000 caracteres`, () => {
    const e = new SearchEngine();
    const filler = `mot `.repeat(150_000);
    e.upsert(doc(`long.md`, { content: `debutunique ` + filler + ` finunique` }));
    const hit = (q: string) => e.search({ query: q, conditions: [] }).hits.length;
    expect(hit(`debutunique`)).toBe(1);
    expect(hit(`finunique`)).toBe(0);
  });
});
