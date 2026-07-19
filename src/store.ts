import type { MonitorState, PlatformId, PlatformState } from "./types.js";
import { emptyState } from "./types.js";

type Listener = (state: MonitorState) => void;

export class StateStore {
  private state: MonitorState;
  private listeners = new Set<Listener>();

  constructor(initial?: MonitorState) {
    this.state = initial ?? emptyState();
  }

  get(): MonitorState {
    return this.state;
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    listener(this.state);
    return () => this.listeners.delete(listener);
  }

  patchPlatform(id: PlatformId, partial: Partial<PlatformState>): void {
    const current = this.state[id];
    this.state = {
      ...this.state,
      [id]: { ...current, ...partial },
      updatedAt: new Date().toISOString(),
    };
    for (const listener of this.listeners) {
      listener(this.state);
    }
  }

  /** Replace entire state (rare). */
  set(next: MonitorState): void {
    this.state = { ...next, updatedAt: new Date().toISOString() };
    for (const listener of this.listeners) {
      listener(this.state);
    }
  }
}
