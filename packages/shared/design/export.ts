export const DESIGN_PICTURE_FORMATS = ["png", "jpeg", "webp"] as const;
export type DesignPictureFormat = (typeof DESIGN_PICTURE_FORMATS)[number];

export const DESIGN_EXPORT_FORMATS = [...DESIGN_PICTURE_FORMATS, "svg", "pdf", "html"] as const;
export type DesignExportFormat = (typeof DESIGN_EXPORT_FORMATS)[number];

export const isPictureFormat = (format: DesignExportFormat): format is DesignPictureFormat => (DESIGN_PICTURE_FORMATS as readonly DesignExportFormat[]).includes(format);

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
  | { state: "ready"; file: string; /** A sentence for the person about what became a picture in an SVG. */ note?: string }
  | { state: "failed"; error: string }
);
