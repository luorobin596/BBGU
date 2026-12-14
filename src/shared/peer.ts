import { watchEntry } from "./ownership.js";
import { createHash, createPublicKey, diffieHellman, generateKeyPairSync, hkdfSync, type KeyObject } from "node:crypto";
import { closeSync, constants, fstatSync, lstatSync, openSync, readFileSync, readdirSync, realpathSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Endpoint } from "./transport.js";
import { version } from "./protocol.js";

const clientName = /^client-[a-f0-9]{64}\.pub$/;
const hash = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");
const publicBytes = (key: KeyObject) => key.export({ type: "spki", format: "der" });

function checkDirectory(directory: string) {
  const stat = lstatSync(directory);
  if (!stat.isDirectory() || stat.uid !== process.getuid?.() || stat.mode & 0o077 ||
      realpathSync(directory) !== directory) throw Error("untrusted_directory");
}

function readPublic(file: string) {
  const fd = openSync(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const stat = fstatSync(fd);
    if (!stat.isFile() || stat.nlink !== 1 || stat.mode & 0o077 || stat.uid !== process.getuid?.() ||
        stat.size !== 44) throw Error("invalid_public_key");
    const bytes = readFileSync(fd);
    const key = createPublicKey({ key: bytes, type: "spki", format: "der" });
    if (key.asymmetricKeyType !== "x25519" || !publicBytes(key).equals(bytes)) throw Error("invalid_public_key");
    return { key, bytes };
  } finally { closeSync(fd); }
}

function derive(config: Endpoint, own: KeyObject, peer: KeyObject, server: Buffer, client: Buffer) {
  const shared = diffieHellman({ privateKey: own, publicKey: peer });
  const info = JSON.stringify([version, config.build, config.instance]);
  try {
    return Buffer.from(hkdfSync("sha256", shared, Buffer.concat([server, client]), info, 32));
  } finally { shared.fill(0); }
}

// Files are public by design. Only a trusted writer may introduce a new public key.
// The matching private key never leaves the originating process.
export function serverPeer(config: Endpoint) {
  checkDirectory(config.directory);
  const folder = watchEntry(config.directory, "directory");
  const pair = generateKeyPairSync("x25519");
  const server = publicBytes(pair.publicKey);
  const path = join(config.directory, "manager.pub");
  writeFileSync(path, server, { flag: "wx", mode: 0o600 });
  const owned = watchEntry(path, "file");
  return {
    accept(identity: string) {
      if (!/^[a-f0-9]{64}$/.test(identity)) return null;
      try {
        if (!folder.check() || !owned.check()) return null;
        const client = readPublic(join(config.directory, "client-" + identity + ".pub"));
        if (hash(client.bytes) !== identity || client.bytes.equals(server)) return null;
        return derive(config, pair.privateKey, client.key, server, client.bytes);
      } catch { return null; }
    },
    close() {
      try {
        if (folder.check() && owned.check()) prepareKeyCleanup(config.directory)();
      } catch { /* Leave uncertain files for explicit recovery. */ }
    },
  };
}

export function clientPeer(config: Endpoint) {
  checkDirectory(config.directory);
  const server = readPublic(join(config.directory, "manager.pub"));
  const folder = watchEntry(config.directory, "directory");
  const pair = generateKeyPairSync("x25519");
  const client = publicBytes(pair.publicKey);
  const identity = hash(client);
  const psk = derive(config, pair.privateKey, server.key, server.bytes, client);
  const file = join(config.directory, "client-" + identity + ".pub");
  writeFileSync(file, client, { flag: "wx", mode: 0o600 });
  const owned = watchEntry(file, "file");
  return { identity, psk, close() {
    psk.fill(0);
    try { if (folder.check()) owned.remove(); } catch { /* A stopped manager may already have removed it. */ }
  } };
}

// Only the owner of the exclusive manager lock may clean up after shutdown or recovery.
export function prepareKeyCleanup(directory: string) {
  checkDirectory(directory);
  const folder = watchEntry(directory, "directory");
  const keys = readdirSync(directory)
    .filter(file => file === "manager.pub" || clientName.test(file))
    .map(file => watchEntry(join(directory, file), "file"));
  return () => {
    if (!folder.check() || !keys.every(key => key.check())) throw Error("session_recovery_required");
    for (const key of keys) key.remove();
  };
}
