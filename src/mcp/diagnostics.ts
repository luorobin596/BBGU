import { createConnection } from "node:net";
import { isAbsolute } from "node:path";

const socketPath = process.argv[2];
if (process.argv.length !== 3 || !socketPath || !isAbsolute(socketPath)) {
  process.stderr.write("BBGU_DIAGNOSTIC_SOCKET_REQUIRED\n");
  process.exitCode = 2;
} else {
  const socket = createConnection(socketPath);
  socket.once("error", () => {
    process.stderr.write("BBGU_DIAGNOSTIC_SERVICE_UNAVAILABLE\n");
    process.exitCode = 1;
  });
  socket.once("connect", () => {
    process.stdin.pipe(socket);
    socket.pipe(process.stdout, { end: false });
  });
  socket.once("close", () => {
    process.stdin.unpipe(socket);
    process.stdin.pause();
  });
}
