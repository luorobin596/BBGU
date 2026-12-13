import { fork, type ChildProcess } from "node:child_process";
import type { Server } from "@modelcontextprotocol/sdk/server/index.js";
import type { RegisterLaunchGrant } from "../records/register-launches.js";

function launch() {
  return fork(new URL("../cli/query-worker.js", import.meta.url), [], {
    execArgv: [], detached: true, stdio: ["ignore", "ignore", "ignore", "ipc"],
    env: { PATH: "/usr/bin:/bin:/usr/sbin:/sbin" },
  });
}

export class QueryConnection {
  private child?: ChildProcess;
  private busy = false;
  constructor(private readonly start = launch) {}

  private release(child: ChildProcess) {
    if (this.child === child) this.child = undefined;
    if (child.connected) child.disconnect();
    child.unref();
  }

  get reusable() { return !!this.child?.connected && !this.busy; }

  close() {
    if (this.child) this.release(this.child);
  }

  private async exchange(child: ChildProcess, message: object) {
    this.busy = true;
    try {
      return await new Promise<unknown>((resolve, reject) => {
        const stop = () => { cleanup(); reject(Error("worker_disconnected")); };
        const reply = (data: unknown) => { cleanup(); resolve(data); };
        const cleanup = () => {
          child.off("message", reply);
          child.off("error", stop);
          child.off("disconnect", stop);
        };
        child.once("message", reply);
        child.once("error", stop);
        child.once("disconnect", stop);
        child.send(message, error => { if (error) stop(); });
      });
    } finally { this.busy = false; }
  }

  async query(input: unknown) {
    if (this.busy) throw Error("session_busy");
    if (!this.child?.connected) {
      const child = this.start();
      this.child = child;
      child.once("disconnect", () => { if (this.child === child) this.child = undefined; });
      child.on("error", () => this.release(child));
      child.unref();
    }
    const child = this.child;
    try {
      const response = await this.exchange(child, { command: "case-query", input });
      if (!response || typeof response !== "object" || !("result" in response)) throw Error("invalid_response");
      if (!("reusable" in response) || response.reusable !== true) this.release(child);
      return response.result;
    } catch (error) { this.release(child); throw error; }
  }

  async remove(command: "cancel" | "change", requestId: string, input: unknown) {
    if (this.busy) throw Error("session_busy");
    const child = this.child;
    if (!child?.connected) return false;
    try {
      if (await this.exchange(child, { command, requestId, input }) !== requestId) throw Error("invalid_response");
      return true;
    } finally { this.release(child); }
  }

  register(grant: RegisterLaunchGrant) {
    if (this.busy) throw Error("session_busy");
    const child = this.child;
    if (!child?.connected) return;
    this.child = undefined;
    let failed = false;
    child.send({ command: "register", requestId: grant.localId, input: grant }, error => {
      failed = !!error;
      this.release(child);
    });
    return () => failed || child.exitCode !== null || child.signalCode !== null;
  }
}

const connections = new WeakMap<Server, QueryConnection>();
export function queryConnection(server: Server) {
  let connection = connections.get(server);
  if (!connection) {
    connection = new QueryConnection();
    connections.set(server, connection);
  }
  return connection;
}
