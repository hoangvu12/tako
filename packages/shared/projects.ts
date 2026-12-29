import type { ClearingRules, ProjectClearing } from "./worktree-clearing.ts";

export const PROJECT_NAME_MAX = 80;

/** A folder or repository that bots work in, the same one on every linked computer that has a copy. */
export interface WireProject {
  id: string;
  name: string;
  /** Host and path of its repository, such as `github.com/acme/garden`. Absent without a remote. */
  address?: string;
  /** Ids it had on other computers before they turned out to be the same project. */
  formerIds?: string[];
  /** One command that Tako runs once in every new worktree of it. */
  setupCommand?: string;
  clearing?: ProjectClearing;
  clearingRules?: Partial<ClearingRules>;
  copies: Array<{ deviceId: string; path: string }>;
}

/** The body of `PATCH /api/projects/:projectId`; null takes a value away, and `clearingRules` changes only the rules it names. */
export interface ProjectChange {
  name?: string;
  setupCommand?: string | null;
  clearing?: ProjectClearing | null;
  clearingRules?: Partial<ClearingRules>;
}

export interface FolderPlace { name: string; path: string }

export interface ProjectPlaces { home: string; drives: string[]; github: boolean }

export interface RecentFolder extends FolderPlace { deviceId: string; at: number }

export interface OwnRepository { name: string; address: string }

/** What a computer shows of its disk and of its owner's repositories, for picking a project. */
export interface ProjectLookAnswer {
  places?: ProjectPlaces;
  folders?: FolderPlace[];
  repositories?: OwnRepository[];
  recent?: RecentFolder[];
}
