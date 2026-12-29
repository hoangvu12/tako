export const PROJECT_NAME_MAX = 80;

/** A folder or repository that bots work in, the same one on every linked computer that has a copy. */
export interface WireProject {
  id: string;
  name: string;
  /** Host and path of its repository, such as `github.com/acme/garden`. Absent without a remote. */
  address?: string;
  /** Ids it had on other computers before they turned out to be the same project. */
  formerIds?: string[];
  copies: Array<{ deviceId: string; path: string }>;
}
