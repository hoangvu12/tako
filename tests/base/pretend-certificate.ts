import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll } from "vite-plus/test";

export interface PretendCertificate { file: string; cert: string; key: string }

export function certificateForThisFile(names = "IP:127.0.0.1"): PretendCertificate {
  const folder = mkdtempSync(join(tmpdir(), "tako-pretend-certificate-"));
  afterAll(() => rmSync(folder, { recursive: true, force: true }));
  const file = join(folder, "certificate.pem"), keyFile = join(folder, "key.pem");
  execFileSync("openssl", [
    "req", "-x509", "-newkey", "ec", "-pkeyopt", "ec_paramgen_curve:prime256v1", "-nodes", "-days", "2",
    "-subj", "/CN=Pretend services", "-addext", `subjectAltName=${names}`, "-keyout", keyFile, "-out", file,
  ], { stdio: "pipe" });
  return { file, cert: readFileSync(file, "utf8"), key: readFileSync(keyFile, "utf8") };
}
