export const DESIGN_EXPORT_FORMATS = ["png", "jpeg", "webp", "html"] as const;
export type DesignExportFormat = (typeof DESIGN_EXPORT_FORMATS)[number];
export type DesignPictureFormat = Exclude<DesignExportFormat, "html">;

/** Pixels of a picture for each pixel of the Design. */
export const DESIGN_EXPORT_SCALES = [1, 2, 3] as const;
export type DesignExportScale = (typeof DESIGN_EXPORT_SCALES)[number];

export interface DesignExportRequest {
  format: DesignExportFormat;
  /** For pictures, 1 when absent. */
  scale?: DesignExportScale;
  /** The id of the one Screen to export. Absent for all of them. */
  screen?: string;
}

/** An export the person started, while the server has it. */
export type DesignExport = { id: string; /** Screens. */ done: number; of: number } & (
  | { state: "working" }
  | { state: "ready"; file: string }
  | { state: "failed"; error: string }
);
