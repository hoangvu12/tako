import { expect, it } from "vite-plus/test";
import { withoutSecretsInAddresses, type ScreenPick } from "./screen-pick.ts";

const PICK: ScreenPick = { source: "screen", app: "Edge", window: "", page: "", url: "", kind: "link", label: "", value: "", link: "", text: "", selection: "", picture: "" };
const cleaned = (field: "url" | "link" | "window" | "page" | "label" | "value" | "text" | "selection", said: string) => withoutSecretsInAddresses({ ...PICK, [field]: said })[field];

it.each([
  ["https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=42s", "https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=42s"],
  ["https://shop.example/find?keywords=soup&author=ann&zipcode=1000", "https://shop.example/find?keywords=soup&author=ann&zipcode=1000"],
  ["https://en.example/wiki/Soup#History", "https://en.example/wiki/Soup#History"],
  ["https://ann:hunter2@example.com/", "https://example.com/"],
  ["https://app.example/in?code=4x&page=2&access_token=abc", "https://app.example/in?code=&page=2&access_token="],
  ["https://app.example/in?apiKey=abc&X-Amz-Signature=def&sessionId=ghi&oauth=jkl&user_password=m", "https://app.example/in?apiKey=&X-Amz-Signature=&sessionId=&oauth=&user_password="],
  ["https://app.example/in;jsessionid=A1B2?q=soup", "https://app.example/in;jsessionid=?q=soup"],
  ["https://app.example/in?%74oken=abc", "https://app.example/in?%74oken="],
  ["https://app.example/#access_token=abc&state=1", "https://app.example/"],
  ["https://app.example/login?next=https%3A%2F%2Fb.example%2F%3Ftoken%3Dabc%26q%3Dsoup", "https://app.example/login?next=https%3A%2F%2Fb.example%2F%3Ftoken%3D%26q%3Dsoup"],
  ["https://app.example/in?token=ab?cd&back=/a?key=1", "https://app.example/in?token=&back=/a?key="],
  ["javascript:alert(1)", ""],
  ["file:///C:/secret.txt", ""],
])("keeps the address %s as %s", (said, kept) => {
  expect(cleaned("url", said)).toBe(kept);
  expect(cleaned("link", said)).toBe(kept);
});

it("takes a key with a known shape out of any part of an address", () => {
  expect(cleaned("url", `https://app.example/hook/ghp_${"a1".repeat(12)}/run`)).toBe("https://app.example/hook/«redacted 28 chars»/run");
});

it("cleans a value, a text or a title that is itself an address, also without its https", () => {
  for (const field of ["value", "text", "selection", "label", "window", "page"] as const) {
    expect(cleaned(field, "app.example/in?token=abc&q=soup"), field).toBe("app.example/in?token=&q=soup");
  }
  expect(cleaned("window", "https://app.example/in?token=abc - Work - Edge")).toBe("https://app.example/in?token= - Work - Edge");
});

it("leaves other words alone", () => {
  const code = "if (a && b) key=1; // see Settings?code=2";
  expect(withoutSecretsInAddresses({ ...PICK, text: code, value: "ann@example.com", label: "Order 2;3" })).toEqual({ ...PICK, text: code, value: "ann@example.com", label: "Order 2;3" });
});
