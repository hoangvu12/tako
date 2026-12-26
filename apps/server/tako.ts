import { main } from "./cli.ts";
import { exitAfterFlush } from "./exit.ts";
import "./server-line-packs.ts";

main().then(exitAfterFlush, (error) => {
  console.error(error instanceof Error ? error.message : String(error));
  exitAfterFlush(1);
});
