import { Notice, TFile, TFolder, type App } from "obsidian";
import { undoEntry, type FileOps, type Frontmatter, type UndoEntry } from "../core/bulk";
import type { BulkHost } from "../ui/host";

/** Derniere modification en masse, gardee pour pouvoir l annuler (la session d Obsidian seulement). */
export interface UndoState {
  entry: UndoEntry | null;
  /** Une modification en masse est en cours (partage par toutes les fenetres de recherche). */
  busy: boolean;
}

export function makeBulkHost(app: App, state: UndoState): BulkHost {
  const need = (path: string) => {
    const f = app.vault.getAbstractFileByPath(path);
    if (!f) throw new Error(`introuvable : ` + path);
    return f;
  };
  const ops: FileOps = {
    rename: (from, to) => app.fileManager.renameFile(need(from), to),
    trash: async (path) => void (await app.fileManager.trashFile(need(path))),
    createFolder: async (path) => void (await app.vault.createFolder(path)),
    editFrontMatter: async (path, fn) => {
      const f = app.vault.getFileByPath(path);
      if (!f) throw new Error(`introuvable : ` + path);
      await app.fileManager.processFrontMatter(f, (fm: Frontmatter) => fn(fm));
    },
  };
  const begin = (label: string, total: number) => {
    if (state.busy) return null;
    state.busy = true;
    let done = 0;
    const notice = total > 1 ? new Notice(`${label} : 0 / ${total}`, 0) : null;
    const tick = async (step: Promise<void>): Promise<void> => {
      try {
        await step;
      } finally {
        notice?.setMessage(`${label} : ${++done} / ${total}`);
      }
    };
    return {
      ops: {
        ...ops,
        rename: (from: string, to: string) => tick(ops.rename(from, to)),
        trash: (path: string) => tick(ops.trash(path)),
        editFrontMatter: (path: string, fn: (fm: Frontmatter) => void) => tick(ops.editFrontMatter(path, fn)),
      },
      end: () => {
        state.busy = false;
        notice?.hide();
      },
    };
  };
  return {
    begin,
    busy: () => state.busy,
    notify: (text) => void new Notice(text, 10000),
    filesIn: (folder) => app.vault.getFiles().filter((f) => f.path.startsWith(folder + `/`)).map((f) => f.path),
    existingLower: () => new Set(app.vault.getAllLoadedFiles().map((f) => f.path.toLowerCase())),
    folders: () => {
      const counts = new Map<string, number>();
      for (const f of app.vault.getFiles()) {
        for (let p = f.parent; p && !p.isRoot(); p = p.parent) counts.set(p.path, (counts.get(p.path) ?? 0) + 1);
      }
      const out: Array<{ path: string; count: number }> = [];
      for (const f of app.vault.getAllLoadedFiles()) {
        // les dossiers caches (.obsidian, .trash) ne sont pas proposes
        if (f instanceof TFolder && !f.isRoot() && !f.path.split(`/`).some((seg) => seg.startsWith(`.`))) out.push({ path: f.path, count: counts.get(f.path) ?? 0 });
      }
      return out;
    },
    frontMatter: (path) => app.metadataCache.getCache(path)?.frontmatter ?? null,
    incomingLinks: (paths) => {
      const target = new Set(paths);
      let n = 0;
      for (const [source, links] of Object.entries(app.metadataCache.resolvedLinks)) {
        if (target.has(source)) continue;
        for (const [dest, c] of Object.entries(links)) if (target.has(dest)) n += c;
      }
      return n;
    },
    linkFor: (path) => {
      const f = app.vault.getAbstractFileByPath(path);
      return f instanceof TFile ? app.fileManager.generateMarkdownLink(f, ``) : `[[` + path + `]]`;
    },
    setUndo: (entry) => {
      state.entry = entry;
    },
    canUndo: () => state.entry !== null,
    undo: async () => {
      const entry = state.entry;
      if (!entry) return null;
      const total = entry.kind === `move` ? entry.moves.length : entry.edits.length;
      const job = begin(entry.label, total);
      if (!job) return `busy`;
      state.entry = null;
      try {
        const r = await undoEntry(job.ops, entry);
        return { restored: r.restored, total, label: entry.label };
      } finally {
        job.end();
      }
    },
    copy: (text) => navigator.clipboard.writeText(text),
  };
}
