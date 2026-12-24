const shown = ({ enabled, keepAwake, devices, connectedDeviceIds = [], error }) => ({
  on: enabled,
  keepAwake,
  phones: devices.map(({ id, name, cloudDesktopAccess, browserControlAccess }) => ({
    id, name, connected: connectedDeviceIds.includes(id), seesComputer: cloudDesktopAccess, controlsBrowser: browserControlAccess,
  })),
  ...(error ? { error } : {}),
});

export function addPhoneCommands(commands, { state, start, stop, setKeepAwake, revoke, allowComputer, allowBrowser }) {
  const phone = async (id, name) => {
    const { on, phones } = shown(await state());
    if (!on) throw new Error("Phones' remote access to this computer is off.");
    const found = phones.find(one => one.id === id && one.name === name);
    if (!found) throw new Error("No paired phone has this id and name.");
    return found;
  };
  commands.add("phone-access/state", async () => shown(await state()));
  commands.add("phone-access/on", async () => {
    const now = shown(await start());
    if (!now.on || now.error) throw new Error(now.error ?? "Remote access did not start.");
    return now;
  });
  commands.add("phone-access/off", async () => shown(await stop()));
  commands.add("phone-access/phone-may", async ({ phoneId, phoneName, seeComputer, controlBrowser }) => {
    await phone(phoneId, phoneName);
    if (seeComputer !== undefined) await allowComputer(phoneId, seeComputer);
    if (controlBrowser !== undefined) await allowBrowser(phoneId, controlBrowser);
    const now = await phone(phoneId, phoneName);
    if ((seeComputer ?? now.seesComputer) !== now.seesComputer || (controlBrowser ?? now.controlsBrowser) !== now.controlsBrowser) throw new Error("The app could not change what this phone may do.");
    return now;
  });
  commands.add("phone-access/remove-phone", async ({ phoneId, phoneName }) => {
    await phone(phoneId, phoneName);
    const now = shown(await revoke(phoneId));
    if (now.error || now.phones.some(one => one.id === phoneId)) throw new Error("The app could not remove this phone.");
    return now;
  });
  commands.add("phone-keep-awake", async ({ on }) => ({ on: (on === undefined ? await state() : await setKeepAwake(on)).keepAwake }));
}
