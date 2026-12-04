import { errorKindAndCode } from "../log-fields.js";
import { EGRESS_PORT } from "./policy.js";
import { createEgressServer, logLine } from "./server.js";

const server = createEgressServer();
// A failed listen (EADDRINUSE) ends the process; `restart: unless-stopped` starts it again.
server.on("error", (error) => {
  logLine({ event: "egress-server-error", error: errorKindAndCode(error) });
  process.exit(1);
});
server.listen(EGRESS_PORT, "0.0.0.0");
