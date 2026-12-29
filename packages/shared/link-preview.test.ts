import { expect, it } from "vite-plus/test";
import { isPersonalLink } from "./link-preview.ts";

it.each([
  "/login", "/users/sign_in", "/unsubscribe/abc", "/?action=unsubscribe&key=abc", "/reset-password", "/account/verify_email?u=1", "/verify/9f8e7d", "/confirm/abcdefghijklmnop", "/invite?team=7", "/join?token=abc",
])("leaves https://shop.example%s to the person", (path) => {
  expect(isPersonalLink(new URL(path, "https://shop.example"))).toBe(true);
});

it.each([
  "/", "/product?code=ABC123", "/guides/reset", "/docs/auth/setup", "/blog/best-password-managers", "/watch?v=abc", "/verify", "/search?q=desk",
])("lets the app read https://shop.example%s", (path) => {
  expect(isPersonalLink(new URL(path, "https://shop.example"))).toBe(false);
});
