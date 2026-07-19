import type { IncomingMessage, ServerResponse } from "node:http";
import type { StateStore } from "./store.js";
import type { MonitorState } from "./types.js";

export function attachSse(store: StateStore, req: IncomingMessage, res: ServerResponse): void {
  res.writeHead(200, {
    "Content-Type": "text/event-stream",
    "Cache-Control": "no-cache, no-transform",
    Connection: "keep-alive",
    "Access-Control-Allow-Origin": "*",
  });
  res.write("\n");

  const send = (state: MonitorState) => {
    res.write(`event: state\ndata: ${JSON.stringify(state)}\n\n`);
  };

  const unsubscribe = store.subscribe(send);
  const keepalive = setInterval(() => {
    res.write(`: ping ${Date.now()}\n\n`);
  }, 15_000);

  req.on("close", () => {
    clearInterval(keepalive);
    unsubscribe();
  });
}
