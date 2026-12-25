export type DriverErrorCode = "timeout" | "navigation" | "closed" | "forbidden-method";

export class DriverError extends Error {
  readonly code: DriverErrorCode;
  readonly detail: Readonly<Record<string, unknown>> | undefined;

  constructor(code: DriverErrorCode, message: string, detail?: Record<string, unknown>) {
    super(message);
    this.name = "DriverError";
    this.code = code;
    this.detail = detail;
  }
}

export class CdpProtocolError extends Error {
  readonly method: string;

  constructor(method: string, message: string) {
    super(`${method}: ${message}`);
    this.name = "CdpProtocolError";
    this.method = method;
  }
}
