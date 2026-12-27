import type { FileOps, Frontmatter, UndoEntry } from "../core/bulk";
import type { SearchHub } from "../core/hub";
import type { SavedSearch } from "../core/favorites";
import type { Condition, SortDir, SortKey, TextLevel } from "../core/types";

export interface UiState {
  query: string;
  conditions: Condition[];
  sort: SortKey;
  sortDir?: SortDir;
  level: TextLevel;
}

/** Resultat d un apercu : a liberer quand il n est plus affiche. */
export interface PreviewHandle {
  dispose: () => void;
}

/** Messages entre la recherche et la fenetre flottante du graphique. */
export interface GraphBus {
  /** Un fichier a ete choisi dans le graphique. */
  emitSelect: (path: string) => void;
  /** Un fichier a ete choisi dans la liste de recherche. */
  emitFocus: (path: string) => void;
  /** La fenetre flottante est refermee : le graphique revient sous le volet. */
  emitDock: () => void;
  subscribe: (handlers: { select?: (path: string) => void; focus?: (path: string) => void; dock?: () => void }) => () => void;
}

/** Modifications de fichiers en masse ; absent si l hote ne sait pas le faire. */
/** Une modification en masse en cours : `ops` fait avancer la progression, `end` libere la place. */
interface Job {
  ops: FileOps;
  end: () => void;
}

export interface BulkHost {
  /** Reserve la place pour une modification et affiche sa progression ; null si une autre est deja en cours. */
  begin: (label: string, total: number) => Job | null;
  busy: () => boolean;
  /** Message affiche meme si la recherche a ete fermee. */
  notify: (text: string) => void;
  /** Fichiers contenus dans un dossier, sous-dossiers compris. */
  filesIn: (folder: string) => string[];
  /** Tous les chemins du coffre (fichiers et dossiers) en minuscules, pour detecter les noms deja pris. */
  existingLower: () => Set<string>;
  /** Dossiers visibles avec le nombre de fichiers qu ils contiennent (sous-dossiers compris). */
  folders: () => Array<{ path: string; count: number }>;
  /** Proprietes d une note telles qu Obsidian les a lues ; null si elle n en a pas. */
  frontMatter: (path: string) => Frontmatter | null;
  /** Nombre de liens internes qui pointent vers ces fichiers depuis d autres fichiers. */
  incomingLinks: (paths: string[]) => number;
  /** Lien interne vers le fichier, ecrit comme le reglage d Obsidian le demande. */
  linkFor: (path: string) => string;
  /** Garde la derniere operation pour pouvoir l annuler (une seule). */
  setUndo: (entry: UndoEntry) => void;
  canUndo: () => boolean;
  /** `busy` : une modification est en cours ; null : rien a annuler. */
  undo: () => Promise<{ restored: number; total: number; label: string } | `busy` | null>;
  copy: (text: string) => Promise<void>;
}

/** Ce dont l interface a besoin ; Obsidian le fournit, les tests le simulent. */
export interface UiHost {
  engine: SearchHub;
  defaultJoin: () => `OR` | `AND`;
  maxResults: () => number;
  /** Les 10 dernieres recherches (sans nom). */
  history: () => SavedSearch[];
  pushHistory: (entry: SavedSearch) => void;
  /** Favoris, lus dans le fichier .md choisi dans les reglages. */
  favorites: () => Promise<SavedSearch[]>;
  saveFavorite: (entry: SavedSearch) => Promise<void>;
  removeFavorite: (name: string) => Promise<void>;
  renameFavorite: (oldName: string, newName: string) => Promise<void>;
  open: (path: string, newTab: boolean) => void;
  openGraph: (path: string, depth: number, state: UiState) => void;
  /** Graphique dans sa propre fenetre ; absent si l hote ne sait pas le faire (mobile). */
  openGraphWindow?: (path: string, depth: number) => void;
  bus?: GraphBus;
  /** Echelle de la taille des points du graphique (1 = normale). */
  graphPointScale?: () => number;
  /**
   * Apercu du fichier dans l element donne (note rendue, PDF, image).
   * Renvoie null si ce type de fichier n a pas d apercu.
   */
  preview?: (el: HTMLElement, path: string) => Promise<PreviewHandle | null>;
  bulk?: BulkHost;
  exportBase: (content: string, name: string) => Promise<void>;
  /** Fenetre detachee (ecran secondaire) ; absent si l hote ne sait pas le faire. */
  detach?: (state: UiState) => void;
  close?: () => void;
  /** Telephone : presentation compacte. */
  phone?: boolean;
  /** Telephone ou tablette : le clavier ne s ouvre que sur demande. */
  touch?: boolean;
  openAdvanced?: (state: UiState) => void;
}
