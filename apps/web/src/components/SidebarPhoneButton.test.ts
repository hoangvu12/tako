import { expect, it } from "vite-plus/test";

import { sidebarPhoneConnected } from "./SidebarPhoneButton";

const device = { id: "phone-1", name: "iPhone", createdAt: 1, lastSeenAt: 1, cloudDesktopAccess: false, browserControlAccess: false };

it("counts a phone as connected only for a paired device with a live stream, while remote access is on and answering", () => {
  const live = { enabled: true, devices: [device, { ...device, id: "phone-2" }], connectedDeviceIds: ["phone-1"] };
  expect(sidebarPhoneConnected(live)).toBe(true);
  expect(sidebarPhoneConnected({ ...live, connectedDeviceIds: [] })).toBe(false);
  expect(sidebarPhoneConnected({ ...live, devices: [] })).toBe(false);
  expect(sidebarPhoneConnected({ ...live, enabled: false })).toBe(false);
  expect(sidebarPhoneConnected({ ...live, error: "not responding" })).toBe(false);
  expect(sidebarPhoneConnected(null)).toBe(false);
});
