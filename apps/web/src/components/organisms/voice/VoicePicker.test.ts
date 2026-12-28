// @vitest-environment happy-dom
import { act, createElement, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import { VoicePicker, type PickerVoice } from "./VoicePicker";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const NARRATOR: PickerVoice = {
  id: "a".repeat(32),
  label: "British Narrator",
  description: "A calm, measured male voice with a strong, clear delivery for long reads, audiobooks and explainers.",
};
const STUDIO: PickerVoice = { id: "b".repeat(32), label: "Studio Voice" };
const LIBRARY: PickerVoice = { id: "lib-1", label: "Library Rachel", description: "irish", publicOwnerId: "owner2" };

type Props = Parameters<typeof VoicePicker>[0];

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  document.documentElement.dataset.reducedMotion = "true";
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  delete document.documentElement.dataset.reducedMotion;
});

function Harness(props: Partial<Props>) {
  const [query, setQuery] = useState("");
  return createElement(VoicePicker, {
    value: "",
    voices: [NARRATOR, STUDIO],
    loading: false,
    query,
    onQuery: setQuery,
    onPick: () => {},
    defaultLabel: "Pick a voice",
    ariaLabel: "Pepper's voice",
    ...props,
  });
}

const mount = (props: Partial<Props> = {}) => act(async () => root.render(createElement(Harness, props)));
const trigger = () => host.querySelector<HTMLButtonElement>("[data-voice-picker]")!;
const list = () => document.querySelector<HTMLElement>("[data-dropdown-list]:not([hidden]) [role=listbox]");
const search = () => document.querySelector<HTMLInputElement>("[data-dropdown-list] input");
const options = () => [...document.querySelectorAll<HTMLElement>("[role=option]")];
const highlighted = () => document.getElementById(search()!.getAttribute("aria-activedescendant") ?? "")?.textContent;
const open = () => act(async () => trigger().click());
const press = (key: string) => act(async () => { search()!.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true })); });
const type = (text: string) =>
  act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(search(), text);
    search()!.dispatchEvent(new Event("input", { bubbles: true }));
  });

describe("VoicePicker", () => {
  it("opens with the cursor in the search box and says which voice is chosen", async () => {
    await mount({ value: NARRATOR.id });
    expect(list()).toBeNull();
    await open();
    expect(trigger().getAttribute("aria-expanded")).toBe("true");
    expect(document.activeElement).toBe(search());
    expect(search()!.placeholder).toBe("Search voices or paste a link");
    expect(options().map((row) => row.getAttribute("aria-selected"))).toEqual(["false", "true", "false"]);
    expect(options()[1]!.title).toBe(NARRATOR.description);
  });

  it("walks the rows with the arrow keys and picks the highlighted one with Enter", async () => {
    const onPick = vi.fn();
    await mount({ value: NARRATOR.id, onPick });
    await open();
    expect(highlighted()).toContain("British Narrator");
    await press("ArrowDown");
    expect(highlighted()).toBe("Studio Voice");
    await press("Enter");
    expect(onPick).toHaveBeenCalledWith(STUDIO);
    expect(list()).toBeNull();
    expect(document.activeElement).toBe(trigger());
  });

  it("clears the search on the first Escape and closes on the second", async () => {
    await mount();
    await open();
    await type("stu");
    expect(search()!.value).toBe("stu");
    await press("Escape");
    expect(search()!.value).toBe("");
    await press("Escape");
    expect(list()).toBeNull();
    expect(document.activeElement).toBe(trigger());
  });

  it("will not pick from a list that has not caught up with the search yet", async () => {
    const onPick = vi.fn();
    await mount({ onPick, loading: true, query: "stud" });
    await open();
    expect(options()).toHaveLength(2);
    expect(list()!.getAttribute("aria-busy")).toBe("true");
    await press("Enter");
    await act(async () => options()[1]!.click());
    expect(onPick).not.toHaveBeenCalled();
  });

  it("shows skeleton rows while the first list loads, and a short note when nothing matches", async () => {
    await mount({ value: "c".repeat(32), voices: [], loading: true });
    expect(trigger().textContent).toBe("Loading voices…");
    await open();
    expect(document.querySelectorAll("[data-voice-skeleton]")).toHaveLength(4);
    expect(options()).toHaveLength(0);

    await mount({ voices: [], query: "zzzz" });
    expect(options()).toHaveLength(0);
    expect(document.body.textContent).toContain("No voices match");
    expect(document.body.textContent).toContain("Try another name, or paste a link to the voice.");
  });

  it("puts your own voices above the ElevenLabs library and says once what picking a library voice does", async () => {
    await mount({ voices: [LIBRARY, STUDIO], query: "ra" });
    await open();

    expect(options().map((row) => row.textContent)).toEqual(["Studio Voice", "Library Rachelirish"]);
    const text = list()!.textContent!;
    expect(text.indexOf("Your voices")).toBeLessThan(text.indexOf("Studio Voice"));
    expect(text.indexOf("ElevenLabs voice library")).toBeLessThan(text.indexOf("Library Rachel"));
    expect(text.match(/Picking one adds it to your voices\./g)).toHaveLength(1);

    await mount({ voices: [STUDIO], query: "stu" });
    expect(document.body.textContent).not.toContain("Your voices");
  });

  it("names a selected voice the list has not loaded yet", async () => {
    await mount({ value: "c".repeat(32), voices: [] });
    expect(trigger().textContent).toBe("Current bot voice");
  });

  it("shows the library voice being added in the field and holds the field until it is", async () => {
    await mount({ value: STUDIO.id, pending: LIBRARY });
    expect(trigger().textContent).toBe("Library Rachel: Adding…");
    expect(trigger().disabled).toBe(true);
  });
});
