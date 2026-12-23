/** One global shortcut the person can turn on or off and choose the keys of. */
export function createShortcut({ globalShortcut, keys, saved, available, onPress }) {
  const list = Object.entries(keys).map(([id, { label }]) => ({ id, label }));
  let registered = null, taken = false, offered = false;
  const release = () => {
    if (registered) globalShortcut.unregister(registered);
    registered = null;
    taken = false;
  };
  const apply = () => {
    release();
    offered = available();
    if (!offered || !saved.isOn()) return;
    const { accelerator } = keys[saved.key()];
    if (globalShortcut.register(accelerator, onPress)) registered = accelerator;
    else taken = true;
  };
  apply();
  const state = () => ({ available: available(), enabled: saved.isOn(), key: saved.key(), keys: list, taken });
  return {
    state,
    set(change) {
      if (!available()) return state();
      if (typeof change?.enabled === "boolean") saved.turn(change.enabled);
      if (change?.key !== undefined) saved.setKey(change.key);
      apply();
      return state();
    },
    refresh() {
      if (available() !== offered) apply();
    },
    close: release,
  };
}
