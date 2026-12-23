import { api } from "@/state/store";
import { detectionCount, type SetupDetection, type SetupImportRequest, type SetupImportResult } from "../../../../packages/shared/setup-import";

export interface SetupImportClient {
  detect(signal: AbortSignal): Promise<SetupDetection>;
  apply(request: SetupImportRequest): Promise<SetupImportResult>;
}

export const setupImportApi: SetupImportClient = {
  detect: (signal) => api<SetupDetection>("/api/setup-import", { signal }),
  apply: (request) => api<SetupImportResult>("/api/setup-import", { method: "POST", body: JSON.stringify(request), timeoutMs: 120_000 }),
};

export function localSetupImport(): boolean {
  const remote = globalThis.window?.duskDesktop?.remoteClient;
  return remote !== undefined && remote.active !== true;
}

export const DETECT_TIME_BOX_MS = 2_000;

function isDetection(value: unknown): value is SetupDetection {
  const record = value as Partial<SetupDetection> | null;
  return Boolean(record) && Array.isArray(record!.tools);
}

/** Settles within the time box: a slow, failed or empty look skips the step rather than holding up the welcome flow. */
export function detectSetupWithin(client: SetupImportClient, ms = DETECT_TIME_BOX_MS): { found: Promise<SetupDetection | null>; cancel(): void } {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<null>((resolve) => {
    timer = setTimeout(() => {
      controller.abort();
      resolve(null);
    }, ms);
  });
  const look = client.detect(controller.signal).then(
    (detection) => (isDetection(detection) && detectionCount(detection) > 0 ? detection : null),
    () => null,
  );
  return {
    found: Promise.race([look, late]).finally(() => clearTimeout(timer)),
    cancel: () => {
      clearTimeout(timer);
      controller.abort();
    },
  };
}
