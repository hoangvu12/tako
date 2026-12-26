# Tako mobile

The Android app: Capacitor around the React app, with the phone layer in `src/mobile/`.

## Web phone preview

```sh
pnpm mobile:preview --fixture                       # isolated fixture server, fake engine
pnpm mobile:preview --url http://127.0.0.1:8799     # a workspace already running here
```

Open http://127.0.0.1:5320/phone.html (390x844 and 430x932 frames, Dark and Pair screen toggles).

## Android emulator

```sh
cd apps/mobile
pnpm build && npx cap sync android
adb reverse tcp:5320 tcp:5320                          # dev only: lets the app reach the preview server
TAKO_MOBILE_DEV_URL=http://localhost:5320 npx cap copy android
cd android && ./gradlew assembleDebug && adb install -r app/build/outputs/apk/debug/app-debug.apk
```

`localhost` keeps the WebView a secure context (WebCrypto needs one); without `TAKO_MOBILE_DEV_URL` the app runs its
bundled build and pairs like a real phone.

## Store builds

```sh
pnpm mobile:release      # build the bundle, run the release gate, cap sync android
pnpm mobile:gate         # the gate alone, on apps/mobile/dist
```

The gate (`scripts/release-gate.mjs`) refuses a bundle that carries material flagged by the copy audit or development
leftovers. `VITE_TAKO_ALLOW_SIGNED_OUT=1` builds an app that pairs without the account sign-in screen.

- `apps/mobile/scripts/build-android-release.sh` builds the signed Play `.aab`. Signing, listings, privacy answers and
  the owner's console steps: `docs/store-launch.md`.
- `node apps/mobile/scripts/make-icons.mjs` redraws the app icon and launch images from `build/icon.svg`.
- The store screenshots in `docs/store/play` come from `apps/mobile/store/capture.ts` and
  `compose.ts` (`docs/store-launch.md`, Screenshots).
- Readiness notes: `docs/mobile-readiness.md`.
