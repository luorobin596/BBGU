import { createServer, connect, type TLSSocket } from "node:tls";
import { once } from "node:events";
import { createHash, randomUUID } from "node:crypto";
import { join } from "node:path";
import { clientPeer, serverPeer } from "./peer.js";
import { Operations, type Handler, type Request, type Reply } from "./protocol.js";

export type Endpoint = { directory: string; instance: string; build: string };
const limit = 256 * 1024;
const tls = {
  minVersion: "TLSv1.2", maxVersion: "TLSv1.2", ciphers: "PSK-AES256-GCM-SHA384",
} as const;

export function address(config: Endpoint) {
  if (process.platform === "win32") return "\\\\.\\pipe\\bbgu-" +
    createHash("sha256").update(config.directory).digest("hex").slice(0, 32);
  const path = join(config.directory, "manager.sock");
  if (Buffer.byteLength(path) >= 103) throw Error("endpoint_path_too_long");
  return path;
}

function receive(socket: TLSSocket, consume: (data: any) => void) {
  let frame = "";
  socket.setEncoding("utf8");
  socket.on("data", text => {
    frame += text;
    if (Buffer.byteLength(frame) > limit) { socket.destroy(); return; }
    const boundary = frame.indexOf("\n");
    if (boundary < 0) return;
    socket.removeAllListeners("data");
    try { consume(JSON.parse(frame.slice(0, boundary))); } catch { socket.destroy(); }
  });
}

export async function listen(config: Endpoint, run: Handler) {
  const operations = new Operations(run);
  const peer = serverPeer(config);
  const server = createServer({
    ...tls, handshakeTimeout: 5000,
    pskCallback: (_, identity) => peer.accept(identity),
  }, socket => {
    socket.on("error", () => socket.destroy());
    socket.setTimeout(5000, () => socket.destroy());
    const challenge = randomUUID();
    receive(socket, frame => {
      if (frame?.challenge !== challenge || socket.destroyed) { socket.destroy(); return; }
      socket.setTimeout(0);
      void operations.dispatch(frame.message, result => {
        if (!socket.destroyed) socket.end(JSON.stringify({ challenge, result }) + "\n");
      });
    });
    socket.write(JSON.stringify({ challenge }) + "\n");
  });
  try {
    server.listen(address(config));
    await once(server, "listening");
  } catch (error) { peer.close(); throw error; }
  server.once("close", () => peer.close());
  return server;
}

export function exchange(config: Endpoint, message: Request, signal?: AbortSignal): Promise<Reply> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(Error("cancelled"));
    let peer: ReturnType<typeof clientPeer> | undefined;
    const socket = connect({
      ...tls, path: address(config),
      // PSK-only cipher suite authenticates both peers; no certificate is exchanged.
      checkServerIdentity: () => undefined,
      pskCallback: () => {
        try {
          peer ??= clientPeer(config);
          return { identity: peer.identity, psk: peer.psk };
        } catch { return null; }
      },
    });
    socket.setTimeout(5000, () => socket.destroy());
    const abort = () => socket.destroy();
    signal?.addEventListener("abort", abort, { once: true });
    socket.once("close", () => {
      peer?.close();
      signal?.removeEventListener("abort", abort);
    });
    socket.once("error", reject);
    socket.once("close", () => reject(Error("session_disconnected")));
    socket.once("secureConnect", () => {
      peer?.close();
      peer = undefined;
      if (!socket.authorized) { socket.destroy(); return; }
      receive(socket, hello => {
        if (typeof hello?.challenge !== "string" || signal?.aborted) { socket.destroy(); return; }
        const challenge = hello.challenge;
        const frame = JSON.stringify({ challenge, message }) + "\n";
        if (Buffer.byteLength(frame) > limit) { socket.destroy(); return; }
        socket.setTimeout(15 * 60_000);
        receive(socket, reply => {
          if (reply?.challenge === challenge && typeof reply.result?.status === "string") resolve(reply.result);
          socket.destroy();
        });
        socket.write(frame);
      });
    });
  });
}
