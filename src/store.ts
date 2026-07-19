import type { MonitorState } from "./types.js";
import { emptyState } from "./types.js";

type Listener = (state: MonitorState) => void;

export class StateStore {
  private state: MonitorState = emptyState();
  private listeners = new Set<Listener>();

  get(): MonitorState {
    return this.state;
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    listener(this.state);
    return () => this.listeners.delete(listener);
  }

  patch(partial: Partial<MonitorState>): void {
    this.state = {
      ...this.state,
      ...partial,
      updatedAt: new Date().toISOString(),
    };
    for (const listener of this.listeners) {
      listener(this.state);
    }
  }
}
