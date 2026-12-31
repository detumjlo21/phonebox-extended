# PhoneBox Extended update channel (Windows + Android)

The Extended fork is pinned to **detumjlo21/phonebox-extended** for both update checks and the Android pairing APK. The old upstream/custom update channel is migrated with automatic installation turned off. The existing Settings → Updates → Check now / Update now works after the initial installation; optionally turn on automatic installation. The updater verifies the release's SHA256SUMS before swapping installed Windows files or installing Android through ADB. This is not Authenticode signing for Windows; Windows security protections should remain enabled.

## One-time release signing (repo owner only)

The debug app from earlier Actions builds may have a different key on every runner; an APK signed by another key cannot be upgraded in place. Do not disable Android signature checks or uninstall the old app without saving its settings. Generate one permanent Android key and keep a secure offline backup.

1. On your own Windows PC, use a trusted JDK 17 (Temurin portable JDK is fine). Run `tools/setup-extended-signing.ps1` from this repository. If Java is not on PATH, pass `-Keytool "C:\path\to\jdk\bin\keytool.exe"`.
2. The helper keeps the encrypted keystore and the private secret bundle at `%LOCALAPPDATA%\PhoneBoxExtendedSigning` and copies the bundle to the clipboard without displaying it. Do not send the bundle or password in chat, upload it as a public artifact, or commit it.
3. In the fork's Settings → Secrets and variables → Actions → New repository secret, create **PHONEBOX_EXTENDED_SIGNING** and paste the clipboard as its value. Clear clipboard after saving. Keep the two local files in a secure offline backup; losing this key prevents future APK upgrades.
4. Run **Extended release** on the main branch under Actions. The workflow first requires the signing secret and a new version; it runs all Android, Windows, Linux and browser checks (the macOS-only build/signing job remains in regular CI but is not required for this Windows/Android release), creates a signed Android release, checks the certificate against the preceding published release, packages the tested Windows x64/ARM64 binaries and publishes the release with SHA-256 checksums. It refuses to overwrite a version/tag. No upstream signing secrets or key sharing are needed.

## First installation, only once

- Back up `%APPDATA%\PhoneBox` and export your pages using Settings.
- Stop the previous agent completely. Download the Windows zip from the Extended release (not the upstream release or the debug Actions artifact) and extract its contents into `%LOCALAPPDATA%\PhoneBox\app`, so `PhoneBoxAgent.exe` is directly inside that directory. Run it from there. The stock updater needs the installed location (not a random Downloads or source-build folder); existing ADB, FFmpeg, virtual-display driver and saved PC config stay in place.
- Use the signed APK from the same Extended release. If Android reports a mismatched signature with the temporarily installed debug app, first preserve the PC settings and phone pairing details, then uninstall that debug APK and install the signed release once. A new pairing may be needed on the phone; later releases signed with this key can update in place. Never force an APK signed differently over the existing app.
- From the installed agent, open Settings → General → Updates. Press Check now / Update now when a newer version exists. With trusted USB connected the agent installs the newer APK before restarting itself; Wi-Fi clients can follow the existing update prompt. Auto install is opt-in.

For each new release, bump the numeric version in the agent csproj and Android versionName, increment Android versionCode, and add a dated CHANGELOG section before running the workflow. The released filenames must remain compatible with UpdateService. Preserve the Android key and publish only through the verified release workflow.
