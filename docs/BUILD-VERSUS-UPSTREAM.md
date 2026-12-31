# Build surface: upstream vs the HarmonyOS shell fork

> Evidence base: vendored `stablyai/orca` at `android-v0.0.89` (`c24393c6`) vs this shell lineage.
> Anchors: `orca-upstream/README.md:327-341` (Developing / Signed Builds) · `orca-upstream/docs/development.md:62-92` (Installs and Builds) · `orca-upstream/mobile/package.json:6-18` (scripts) · a tree-wide grep for `harmony` over the vendor checkout returns only two unrelated hits (terminal IME comments) ⇒ **upstream ships no HarmonyOS build surface**; this fork supplies exactly that surface.

## 1. Upstream build surfaces (0.0.89)

- Desktop Electron: `pnpm build` / `build:mac` / `build:native`; code signing via SignPath (README:339-341).
- Mobile: Expo React Native — `expo run:android` / `expo run:ios` (mobile/package.json:8-9).
- `build:mobile-web`: workspace pages the desktop app serves to phones (development.md:92) — consumer is the desktop server, not a native shell.
- Engineering gates: vitest + parallel typecheck projects + oxlint/oxfmt (development.md:64-66).

## 2. This fork's build surface (differences)

| Surface | Upstream | This fork (orca-harmony shell lineage) |
|---|---|---|
| Mobile carrier | Expo RN native runtime / desktop-served web pages | ArkWeb full-bleed + virtual HTTPS origin + ArkTS native shell (ImmersiveTabBar / PasteButton / PrivacyConsentDialog) |
| Build chain | expo prebuild / gradle / xcodebuild / electron.vite | `build-harmony-web.mjs` bundles the 42+ upstream routes into rawfile → `hvigor assembleHap` → local `hap-sign-tool` signing → `hdc install -r` (single command: `deploy-harmony.mjs`) |
| Native module boundary | RN native modules / expo kit | web-adapter shims + typed JSBridge (coupling ledger enforced by `check-fork-couplings.mjs`) |
| Version source of truth | `mobile/app.json` expo.version | `harmony-version.json` → derived `0.0.89.2` / versionCode `8902` / `0.0.89-hm.2` via `sync-version.mjs` |
| Release artifacts / signing | APK / IPA / desktop artifacts · SignPath cloud | unsigned + signed HAP · local signing material (gitignored) · GitHub Release |
| Gates | vitest + typecheck + oxlint | coupling probe + vitest + localunit suite + tsc + hvigor + signing + on-device re-verification (CDP geometry / screenshot) |

## 3. What stays identical (non-invasive tracking discipline)

- `orca-upstream/` remains a clean checkout pinned by commit; business UI, routes and tests are inherited as-is (the vitest run includes upstream's own suites unmodified).
- All divergence is confined to `web-adapter/`, `harmony-app/`, `scripts/` and governance docs — the vendor tree is never edited.
- Versioning mirrors upstream: `expo.version` stays the mirror source; the fork only adds its HarmonyOS iteration bit (`harmonyRevision`).

## 4. Notes

- The differences are structural and necessary: upstream has no HarmonyOS carrier, so the shell fork supplies one without touching vendor code.
- Shell-lineage releases carry a bilingual CHANGELOG section per tag (`v<upstream>-hm.<rev>`); see `CHANGELOG.md`.
