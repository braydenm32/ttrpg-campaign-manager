# The desktop and phone apps

The Warded Atlas is a web app first (wardedatlas.com). The same app also comes as:

- **A desktop app** for Windows, macOS and Linux.
- **An Android app**, installed from a link (it is not in the Play Store yet).

iPhones and iPads use the web app with **Share › Add to Home Screen**, which works offline like an app.

All of them keep worlds on the device itself and sync through your account the same way. The apps are built from the `src-tauri` folder (Tauri 2) by the **Desktop and phone apps** workflow on GitHub (`.github/workflows/desktop.yml`).

## Making a new version

1. On GitHub, open **Actions › Desktop and phone apps**.
2. Press **Run workflow**, then the green **Run workflow** button.
3. About 20 minutes later a new release appears under **Releases**, named "The Warded Atlas 1.0.<number>". It holds the installers for each computer and the Android app (`.apk`).

Once a version is published:

- **Desktop apps update themselves.** About 20 seconds after opening (and every 6 hours while open) the app looks for a newer version, downloads it quietly, and shows "Version … of the Warded Atlas app is ready" with **Restart now**.
- **The Android app says when a newer one is out**, with **Get it**, which downloads the new `.apk`. Open it to install it over the old one. Your worlds stay.

The web app (wardedatlas.com) needs none of this: it updates whenever a change is merged.

## The keys (one-time setup)

Two keys sign the apps. They live in the repository's secrets, never in its files (the repository is public). Add them under **Settings › Secrets and variables › Actions › New repository secret**:

| Secret | What it is |
| --- | --- |
| `TAURI_SIGNING_PRIVATE_KEY` | Signs desktop updates. Installed apps only accept an update signed with it. |
| `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` | Its password. |
| `ANDROID_KEYSTORE` | Signs the Android app (the keystore file, as base64 text). |
| `ANDROID_KEYSTORE_PASSWORD` | Its password (the same one opens the file and the key in it). |

The key inside the Android keystore must be named `warded-atlas` (the workflow asks for it by that name). A new keystore made by hand: `keytool -genkeypair -keystore upload.jks -storetype PKCS12 -alias warded-atlas -keyalg RSA -keysize 4096 -validity 10000`, then `base64 -w0 upload.jks` for the secret. Only **Run workflow** is given the secrets; the builds a pull request starts never see them.

Keep a copy of all four somewhere safe, like a password manager. **If they are lost:**

- Without the update key, installed desktop apps can't update themselves any more: everyone has to download and install the next version by hand once (a new key goes into the secrets and its public half into `plugins.updater.pubkey` in `src-tauri/tauri.conf.json`).
- Without the Android key, a new Android app can't be installed over the old one. Taking the old one off the phone first **deletes the worlds on that phone**, so sync or back up first.

Without the secrets the workflow still builds every app (pull requests use this to check the apps still build), but it can't publish a version.

## Installing

- **Windows:** download the `.exe` (or `.msi`). The app isn't signed by a paid certificate yet, so Windows may say "Windows protected your PC": choose **More info › Run anyway**.
- **Mac:** download the `.dmg`, drag the app into Applications. The first time, **right-click (or Control-click) the app › Open › Open**, because it isn't signed with an Apple developer account yet.
- **Linux:** the `.AppImage` (mark it as runnable) or the `.deb`.
- **Android:** open the release on the phone, tap the `.apk`, and allow your browser to install apps when asked.

## What is different in the apps

- **Saving files** (backups, exports, map pictures, stories, spreadsheets) asks where to save, as any program does. A browser downloads them instead. (`src/saveFile.ts`)
- **Links to other websites** open in your own browser, and email links in your mail program. (`src/appShell.ts`)
- **Signing in** is with email and password; Google sign-in only works in the browser for now.
- **Recording** asks for the microphone the first time, like a browser does.

## Not done yet

- The Play Store and the App Store: both need a paid developer account (Google US$25 once, Apple US$99 a year). Google also asks new personal accounts to test an app with 12 people for 14 days before it can go public.
- An iPhone app: the project can be made on a Mac once there is an Apple developer account.
- Paid signing for the Windows and Mac installers (it removes the warnings above).
