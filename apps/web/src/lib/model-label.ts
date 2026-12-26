import type { InstanceInfo } from "@/state/store";

export function modelName(model: string, instances: readonly InstanceInfo[]): string {
  for (const instance of instances) {
    const label = instance.models?.options?.find((option) => option.id === model)?.label;
    if (label) return label;
  }
  return model;
}
