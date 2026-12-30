import type { BotDefaultsProfile } from "../../../../packages/shared/new-bot-defaults";

export interface BotPreset {
  id: string;
  source: "file" | "org";
  key: string;
  name: string;
  description?: string;
  packageName: string;
  release: string;
  publisherName?: string;
  bot: {
    name?: string;
    title?: string;
    description?: string;
    soul?: string;
    appearance?: {
      color: NonNullable<BotDefaultsProfile["color"]>;
      mascotExpression?: string;
      mascotBody?: string;
      avatar?: { mime: "image/png" | "image/jpeg" | "image/webp"; data: string; crop: "circle" | "rounded" | "square" };
    };
  };
  skills: Array<{ name: string; description: string }>;
  skillsEnabled: boolean;
  playbooks: string[];
  notes: string[];
}

export interface ChosenPreset {
  id: string;
  skills: string[];
  notes: string[];
}

export interface PresetGroup {
  label: string;
  presets: BotPreset[];
}
