export function localSetupImport(): boolean {
  return globalThis.window?.takoDesktop?.app?.ownPage === true;
}
