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
  ["https://app.example/in?api_key=abc&client-secret=def&refreshToken=ghi", "https://app.example/in?api_key=&client-secret=&refreshToken="],
  ["https://zoo.example/find?monkey=capuchin&hockey=ice&sortKey=date&tokens=3", "https://zoo.example/find?monkey=capuchin&hockey=ice&sortKey=date&tokens=3"],
  ["https://a.example/?next=https%3A%2F%2Fann%3Ahunter2%40b.example%2Fin", "https://a.example/?next=https%3A%2F%2Fb.example%2Fin"],
  ["https://a.example/?next=https%3A%2F%2Fb.example%2Fin%23state%3Dabc&q=soup", "https://a.example/?next=https%3A%2F%2Fb.example%2Fin&q=soup"],
  ["https://a.example/?next=https://ann:hunter2@b.example/in", "https://a.example/?next=https://b.example/in"],
  ["https://a.example/?next=localhost%3A3000%2Fin%23token%3Dabc", "https://a.example/?next=localhost%3A3000%2Fin"],
  [`https://a.example/?next=${encodeURIComponent(`https://b.example/?next=${encodeURIComponent("https://ann:hunter2@c.example/?token=abc&q=soup#state=1")}`)}`,
    `https://a.example/?next=${encodeURIComponent(`https://b.example/?next=${encodeURIComponent("https://c.example/?token=&q=soup")}`)}`],
  [`https://a.example/?next=https%3A%2F%2Fb.example%2Fhook%2Fghp%5F${"a1".repeat(12)}%2Frun&q=soup`, `https://a.example/?next=${encodeURIComponent("https://b.example/hook/«redacted 28 chars»/run")}&q=soup`],
  ["https://a.example/watch?next=https%3A%2F%2Fb.example%2Fwatch%3Fv%3Dx1%23part-2", "https://a.example/watch?next=https%3A%2F%2Fb.example%2Fwatch%3Fv%3Dx1%23part-2"],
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

it("cleans the address of a program on this computer or network", () => {
  expect(cleaned("value", "localhost:3000/?token=abc&q=soup")).toBe("localhost:3000/?token=&q=soup");
  expect(cleaned("window", "nas:8080/in?token=abc - Edge")).toBe("nas:8080/in?token= - Edge");
  expect(cleaned("text", "[::1]:3000/#access_token=abc")).toBe("[::1]:3000/");
});

it("leaves other words alone", () => {
  const code = "if (a && b) key=1; // see Settings?code=2";
  expect(withoutSecretsInAddresses({ ...PICK, text: code, value: "ann@example.com", label: "Order 2;3" })).toEqual({ ...PICK, text: code, value: "ann@example.com", label: "Order 2;3" });
});
