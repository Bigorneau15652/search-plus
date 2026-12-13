import { describe, expect, it } from "vitest";
import { DEFAULT_SETTINGS, importLegacy, mergeSettings } from "../src/obsidian/settings";

describe(`reglages : mode d ouverture et taille des points`, () => {
  it(`un premier demarrage utilise les valeurs par defaut`, () => {
    const s = mergeSettings(null);
    expect(s.openMode).toBe(`window`);
    expect(s.openOnStartup).toBe(false);
    expect(s.graphPointSize).toBe(100);
  });

  it(`migre l ancien reglage fenetre separee`, () => {
    expect(mergeSettings({ openInWindow: true } as never).openMode).toBe(`window`);
    expect(mergeSettings({ openInWindow: false } as never).openMode).toBe(`modal`);
  });

  it(`garde le mode choisi et ne le migre pas`, () => {
    expect(mergeSettings({ openMode: `tab`, openInWindow: false } as never).openMode).toBe(`tab`);
  });

  it(`corrige un mode ou une taille invalide`, () => {
    expect(mergeSettings({ openMode: `autre` } as never).openMode).toBe(DEFAULT_SETTINGS.openMode);
    expect(mergeSettings({ graphPointSize: 5 }).graphPointSize).toBe(30);
    expect(mergeSettings({ graphPointSize: 900 }).graphPointSize).toBe(200);
    expect(mergeSettings({ graphPointSize: `x` as never }).graphPointSize).toBe(100);
  });
});

describe(`bouton de l ecran vide`, () => {
  it(`est actif par defaut et reste desactivable`, () => {
    expect(mergeSettings(null).emptyStateButton).toBe(true);
    expect(mergeSettings({ emptyStateButton: false }).emptyStateButton).toBe(false);
    expect(mergeSettings({ emptyStateButton: `x` as unknown as boolean }).emptyStateButton).toBe(true);
  });
});


describe(`reprise des reglages de Needle in a haystack`, () => {
  it(`garde les cles connues, ignore le reste et le rapport d indexation`, () => {
    const out = importLegacy({ favoritesFolder: `Needle in a haystack`, openMode: `tab`, maxResults: 50, lastIndexReport: { x: 1 }, inconnu: 1 });
    expect(out).toEqual({ favoritesFolder: `Needle in a haystack`, openMode: `tab`, maxResults: 50 });
  });

  it(`garde l ancien reglage de fenetre pour la migration`, () => {
    expect(mergeSettings(importLegacy({ openInWindow: false })).openMode).toBe(`modal`);
  });

  it(`refuse tout ce qui n est pas un objet`, () => {
    for (const bad of [null, undefined, 3, `x`, [1]]) expect(importLegacy(bad)).toBeNull();
  });

  it(`le dossier des favoris repris reste celui de Needle`, () => {
    expect(mergeSettings(importLegacy({ favoritesFolder: `Needle in a haystack` })).favoritesFolder).toBe(`Needle in a haystack`);
    expect(mergeSettings(null).favoritesFolder).toBe(`Search Plus`);
  });
});
