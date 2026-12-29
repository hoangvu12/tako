import { expect, it } from "vite-plus/test";
import { briefPath } from "./brief-path";

it("writes a path from Home, and keeps its last two folders when it is long", () => {
  expect([
    "/home/sample", "/home/sample/dev/garden", "/Users/sample/backups/2024/garden-old", "/srv/garden", "/", "C:\\Users\\sample\\garden", "C:\\Users\\Sample Person\\garden", "D:\\archive\\work\\2024\\garden-old", "D:\\",
  ].map(briefPath)).toEqual(["~", "~/dev/garden", "~/…/2024/garden-old", "/srv/garden", "/", "~\\garden", "~\\garden", "D:\\…\\2024\\garden-old", "D:"]);
});
