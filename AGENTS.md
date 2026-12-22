# Orca HarmonyOS NEXT — Workspace Rules

## Mandatory Post-Change Workflow (Build, Sign & Install)

Every time code under `web-adapter/` or `harmony-app/` is modified, **always** run the full rebuild, verification, packaging, signing, and device installation pipeline before finishing:

```bash
node scripts/deploy-harmony.mjs
```

This single command automatically performs:
1. `web-adapter` bundle build (`build-harmony-web.mjs`), TypeScript check (`tsc --noEmit`), Vitest unit tests, and HarmonyOS project audit (`audit-harmony-project.mjs`).
2. `hvigorw assembleHap` (default `release` mode) -> copies unsigned HAP to `dist/orca-harmony-release-unsigned.hap`.
3. Automatic local signing via `hap-sign-tool.jar` -> `dist/orca-hm-release-signed.hap` when `harmony-app/signing/signing.local.json` (or `ORCA_HM_STORE_PWD` + `ORCA_HM_KEY_ALIAS`) is configured locally.
4. Automatic `hdc install -r` and app restart (`aa force-stop` + `aa start`) whenever a HarmonyOS device is connected.

- If `signing.local.json` is not configured or no device is attached over `hdc`, still complete steps 1–2 and clearly inform the user what was skipped (signing or device install).
- Never modify files inside `orca-upstream/`; keep all HarmonyOS adaptations inside `web-adapter/` and `harmony-app/`.
- Never commit secrets, certificates, `harmony-app/signing/`, `tools/`, `dist/`, `orca-upstream/`, or `harmony-app/entry/src/main/resources/rawfile/web/`.
