import { LocalBackend, WorkerBackend, type SearchBackend, type WorkerLike } from "../core/backend";

/** Code du processus de recherche, fabrique a la construction du plugin et embarque dans main.js. */
declare const __SP_WORKER__: string;

/** Cree le processus separe ; en cas d echec (ou si on ne veut pas de processus), la recherche reste sur le fil principal. */
export function createBackend(wantWorker: boolean): SearchBackend {
  if (wantWorker && typeof Worker !== `undefined` && typeof Blob !== `undefined` && typeof URL !== `undefined` && typeof __SP_WORKER__ === `string` && __SP_WORKER__.length > 0) {
    try {
      const url = URL.createObjectURL(new Blob([__SP_WORKER__], { type: `text/javascript` }));
      const worker = new Worker(url);
      const like = worker as unknown as WorkerLike;
      const backend = new WorkerBackend({
        postMessage: (m) => like.postMessage(m),
        get onmessage() {
          return like.onmessage;
        },
        set onmessage(f) {
          like.onmessage = f;
        },
        get onerror() {
          return like.onerror;
        },
        set onerror(f) {
          like.onerror = f;
        },
        terminate: () => {
          worker.terminate();
          URL.revokeObjectURL(url);
        },
      });
      backend.watch(8000);
      return backend;
    } catch (e) {
      console.warn(`Search Plus : processus de recherche indisponible, la recherche reste sur le fil principal.`, e);
    }
  }
  return new LocalBackend();
}
