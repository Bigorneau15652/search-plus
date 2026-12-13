import type { SavedSearch } from "../core/favorites";
import type { IndexReport } from "../core/report";

export type OpenMode = `modal` | `window` | `tab`;

export interface SPSettings {
  excludedFolders: string[];
  indexDocuments: boolean;
  indexDocumentsOnMobile: boolean;
  indexOtherFilesByName: boolean;
  maxFileSizeMB: number;
  maxResults: number;
  defaultJoin: `OR` | `AND`;
  language: `auto` | `fr` | `en`;
  history: SavedSearch[];
  favoritesFolder: string;
  /** Ou s ouvre la recherche : fenetre flottante au centre, fenetre separee ou onglet du panneau principal. */
  openMode: OpenMode;
  /** Ouvre la recherche au demarrage d Obsidian. */
  openOnStartup: boolean;
  /** Affiche un bouton de recherche sur l ecran des nouveaux onglets vides. */
  emptyStateButton: boolean;
  /** Taille des points du graphique, en pourcentage (100 = taille normale). */
  graphPointSize: number;
  /** Dernier rapport d indexation ayant reellement extrait du texte (le plus utile pour comprendre une premiere indexation lente). */
  lastIndexReport: IndexReport | null;
}

export const DEFAULT_SETTINGS: SPSettings = {
  excludedFolders: [`.trash`],
  indexDocuments: true,
  indexDocumentsOnMobile: false,
  indexOtherFilesByName: true,
  maxFileSizeMB: 50,
  maxResults: 100,
  defaultJoin: `OR`,
  language: `auto`,
  history: [],
  favoritesFolder: `Search Plus`,
  openMode: `window`,
  openOnStartup: false,
  emptyStateButton: true,
  graphPointSize: 100,
  lastIndexReport: null,
};

/** Fusionne les reglages enregistres avec les valeurs par defaut, migre l ancien reglage et borne les valeurs. */
export function mergeSettings(saved: (Partial<SPSettings> & { openInWindow?: boolean }) | null | undefined): SPSettings {
  const out: SPSettings = { ...DEFAULT_SETTINGS, ...(saved ?? {}) };
  // l ancien reglage « fenetre separee » (oui ou non) devient un mode
  if (saved && !(`openMode` in saved)) out.openMode = saved.openInWindow === false ? `modal` : `window`;
  if (out.openMode !== `modal` && out.openMode !== `window` && out.openMode !== `tab`) out.openMode = DEFAULT_SETTINGS.openMode;
  const size = Number(out.graphPointSize);
  out.graphPointSize = Number.isFinite(size) ? Math.max(30, Math.min(200, Math.round(size))) : DEFAULT_SETTINGS.graphPointSize;
  out.openOnStartup = out.openOnStartup === true;
  out.emptyStateButton = out.emptyStateButton !== false;
  return out;
}

/** Reprend les reglages de « Needle in a haystack » (lecture unique) : seules les cles connues sont gardees. */
export function importLegacy(raw: unknown): Partial<SPSettings> | null {
  if (!raw || typeof raw !== `object` || Array.isArray(raw)) return null;
  const src = raw as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const k of [...Object.keys(DEFAULT_SETTINGS), `openInWindow`]) {
    if (k !== `lastIndexReport` && k in src) out[k] = src[k];
  }
  return out;
}

