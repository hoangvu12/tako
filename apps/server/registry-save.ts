import { registrySaveFailure } from "../../packages/shared/registry-save-failure.ts";

export class RegistrySaveError extends Error {
  constructor(action: string, cause: unknown) {
    super(registrySaveFailure(action, (cause as { code?: unknown } | null)?.code), { cause });
  }
}

export function saveRegistryFor(action: string, save: () => void): void {
  try { save(); } catch (error) { throw new RegistrySaveError(action, error); }
}

/** Memory changes only once the file holds them; a failed save restores the record and its threads in place. */
export function commitRegistryChange(record: { tasks?: object[] }, action: string, save: () => void,
  change: () => void, onRollback?: () => void): void {
  const rollback = snapshot(record);
  change();
  try { save(); } catch (error) {
    rollback();
    onRollback?.();
    throw new RegistrySaveError(action, error);
  }
}

function snapshot(record: { tasks?: object[] }): () => void {
  const { tasks, ...fields } = record;
  const saved = structuredClone(fields);
  const list = tasks ? [...tasks] : undefined;
  const states = list?.map((task) => structuredClone(task));
  return () => {
    restore(record, tasks ? { ...saved, tasks } : saved);
    if (tasks && list) tasks.splice(0, tasks.length, ...list);
    list?.forEach((task, index) => restore(task, states![index]!));
  };
}

function restore(target: object, saved: object): void {
  for (const key of Object.keys(target)) {
    if (!Object.hasOwn(saved, key)) delete (target as Record<string, unknown>)[key];
  }
  Object.assign(target, saved);
}
