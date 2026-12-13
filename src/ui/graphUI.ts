import { btn, div, span } from "./dom";
import { GraphPanel } from "./graphPanel";
import type { UiHost } from "./host";
import { s } from "./strings";

export interface GraphState {
  path: string;
  depth: number;
  query: string;
  conditions: unknown[];
  /** Vrai quand le graphique est ouvert comme fenetre flottante liee a la recherche. */
  floating?: boolean;
}

/** Graphique des liens dans un onglet ou une fenetre : meme vue que celle du volet de recherche. */
export class GraphUI {
  readonly root: HTMLElement;
  private panel: GraphPanel;
  private off: (() => void) | null = null;

  constructor(parent: HTMLElement, host: UiHost, state: GraphState, onDock?: () => void) {
    this.root = div(parent, `sp-graph-ui`);
    if (state.floating && onDock) {
      const bar = div(this.root, `sp-gfloat-bar`);
      span(bar, `sp-grow`);
      btn(bar, `sp-btn`, s(`graphDock`), () => onDock(), s(`graphDockTip`));
    }
    this.panel = new GraphPanel(this.root, host, {
      depth: state.depth,
      onNavigate: (p) => {
        if (state.floating) host.bus?.emitSelect(p);
      },
    });
    this.panel.setRoot(state.path);
    // la recherche choisit un autre fichier : le graphique repart de celui-ci
    this.off = state.floating ? (host.bus?.subscribe({ focus: (p) => this.panel.setRoot(p) }) ?? null) : null;
  }

  setState(state: GraphState): void {
    this.panel.setRoot(state.path);
  }

  destroy(): void {
    this.off?.();
    this.panel.destroy();
    this.root.remove();
  }
}
