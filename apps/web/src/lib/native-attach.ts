export interface NativeAttach {
  photos(): Promise<File[]>;
  files(): Promise<File[]>;
  camera?(): Promise<File[]>;
}

export class PickProblem extends Error {
  readonly files: File[];
  readonly failed: number;
  readonly tooLarge: readonly string[];
  constructor(files: File[], failed: number, tooLarge: readonly string[]) {
    super("some picked items were left out");
    this.name = "PickProblem";
    this.files = files;
    this.failed = failed;
    this.tooLarge = tooLarge;
  }
}

let native: NativeAttach | null = null;

export function setNativeAttach(next: NativeAttach | null): void {
  native = next;
}

export function nativeAttach(): NativeAttach | null {
  return native;
}

const ATTACH_FILES_EVENT = "tako:attach-files";

export function attachToComposer(files: File[]): void {
  if (files.length) window.dispatchEvent(new CustomEvent<File[]>(ATTACH_FILES_EVENT, { detail: files }));
}

export function onAttachToComposer(listener: (files: File[]) => void): () => void {
  const handle = (event: Event) => listener((event as CustomEvent<File[]>).detail);
  window.addEventListener(ATTACH_FILES_EVENT, handle);
  return () => window.removeEventListener(ATTACH_FILES_EVENT, handle);
}
