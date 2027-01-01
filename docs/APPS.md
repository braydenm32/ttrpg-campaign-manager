# The desktop and phone apps

The Warded Atlas is a web app first (wardedatlas.com). The same app also comes as:

- **A desktop app** for Windows, macOS and Linux, from the repository's GitHub releases.
- **An Android app**, from Google Play.
- **An iPhone and iPad app**, from the App Store.

All of them keep worlds on the device itself and sync through your account the same way. The apps are built from the `src-tauri` folder (Tauri 2) by the **Desktop and phone apps** workflow on GitHub (`.github/workflows/desktop.yml`). In both stores the app's id is **com.wardedatlas.atlas** (it can never change once the app is in a store: phones and computers keep everyone's worlds under it, so every build checks it, `scripts/app-identity.mjs`; an id ending in `.app` clashes with how a Mac names programs, so it isn't that).

## Making a new version

1. On GitHub, open **Actions › Desktop and phone apps**.
2. Press **Run workflow**, then the green **Run workflow** button.
3. About 20 minutes later a new release appears under **Releases**, named "The Warded Atlas 1.0.<number>". It holds the installers for each computer and the Android app bundle for Google Play (`The-Warded-Atlas-1.0.<number>-for-Google-Play.aab`).

Then:

- **Desktop apps update themselves.** About 20 seconds after opening (and every 6 hours while open) the app looks for a newer version, downloads it quietly, and shows "Version … of the Warded Atlas app is ready" with **Restart now**.
- **Android:** once the Google Play key is in the secrets (below), the workflow sends the new version to Google Play's **Internal testing** track by itself, and your own testers' phones get it from Google Play within minutes. To give it to everyone else, open the app in the [Play Console](https://play.google.com/console) › **Test and release › Internal testing** › **Promote release** › Closed testing or Production. Without the key (and always for the very first version) it is by hand: download the `.aab` from the release, then **Test and release** › a track › **Create new release** › upload it › **Next** › **Save and publish**.
- **iPhone and iPad:** the workflow sends the new version to [App Store Connect](https://appstoreconnect.apple.com) by itself. After 15–30 minutes it shows under the app's **TestFlight** tab, where testers in your own team get it at once (testers outside it after a short check by Apple). To put it in the App Store, open the app's version under **iOS App** on the left: the first time it is the one already there, called 1.0; after that, the **+** beside iOS App adds one. Its number has to be exactly the build's, such as `1.0.57` (the number of the run), or the build isn't offered. Under **Build**, pick it, then **Add for Review**.

The web app (wardedatlas.com) needs none of this: it updates whenever a change is merged.

## The keys and accounts (one-time setup)

Everything that signs the apps lives in the repository's secrets, never in its files (the repository is public). Add each under **Settings › Secrets and variables › Actions › New repository secret**:

| Secret | What it is | Without it |
| --- | --- | --- |
| `TAURI_SIGNING_PRIVATE_KEY` | Signs desktop updates. Installed apps only accept an update signed with it. | Nothing is published |
| `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` | Its password. | |
| `ANDROID_KEYSTORE` | Google Play's upload key (the keystore file, as base64 text). | Nothing is published |
| `ANDROID_KEYSTORE_PASSWORD` | Its password (the same one opens the file and the key in it). | |
| `PLAY_SERVICE_ACCOUNT_JSON` | The key that lets the workflow send each version to Google Play: the whole text of a service account's `.json` file ("Sending each version to Google Play by itself", below). | You upload the `.aab` by hand |
| `APPLE_DEVELOPMENT_TEAM` | Your Apple Team ID (10 letters and digits). | No iPhone app is sent |
| `APPLE_API_ISSUER` | The App Store Connect API key's Issuer ID. | No iPhone app is sent, and the Mac app isn't notarized |
| `APPLE_API_KEY` | That key's Key ID. | |
| `APPLE_API_KEY_P8` | The text of that key's `.p8` file (all of it, BEGIN and END lines too). | |
| `APPLE_CERTIFICATE` | The Developer ID Application certificate, as a `.p12` file in base64. | The Mac app isn't signed, so a Mac warns before opening it |
| `APPLE_CERTIFICATE_PASSWORD` | Its password. | |

The key inside the Android keystore must be named `warded-atlas` (the workflow asks for it by that name). A new keystore made by hand: `keytool -genkeypair -keystore upload.jks -storetype PKCS12 -alias warded-atlas -keyalg RSA -keysize 4096 -validity 10000`, then `base64 -w0 upload.jks` for the secret. Only **Run workflow** is given the secrets; the builds a pull request starts never see them. Each Apple part, and the Google Play one, waits until its secrets are there, so the apps can be published before those accounts are ready.

Keep a copy of every key somewhere safe, like a password manager. **If one is lost:**

- Without the update key, installed desktop apps can't update themselves any more: everyone has to download and install the next version by hand once (a new key goes into the secrets and its public half into `plugins.updater.pubkey` in `src-tauri/tauri.conf.json`).
- Without the Android upload key, Google can reset it: Play Console › the app › **Test and release › App integrity › App signing** › **Request upload key reset**. (Google signs the app people install with its own key, which is never lost.)
- The Google Play key (the service account's `.json`) can be made again at any time: Google Cloud › the service account › **Keys** › **Add key**, then delete the old one there.
- The Apple key and certificate can be made again in your Apple account at any time.

### Google Play

1. Make a Google Play developer account at [play.google.com/console/signup](https://play.google.com/console/signup): **Yourself** (a personal account), US$25 once. Google checks your ID, and asks you to confirm you have an Android phone with the Play Console app.
2. **Create app**: name "The Warded Atlas", default language, **App**, **Free**.
3. Work through **Set up your app** on the app's Dashboard: the store listing (words, icon, pictures), the privacy policy (`https://wardedatlas.com/privacy.html`), data safety, content rating and target audience.
4. **Test and release › Testing › Internal testing › Create new release** › upload the `.aab` from the latest release. The first one has to be uploaded by hand. When asked about app signing, keep **Google-managed key** (the key in the secrets is then the "upload key").
5. A new personal account has to run a **closed test** before the app can be public: **Closed testing › Create track**, add at least **12 testers** (their Google account emails), and they have to stay opted in for **14 days in a row**. Then **Apply for production** from the Dashboard; Google answers within about a week.

#### Sending each version to Google Play by itself

Do steps 1 to 4 above first. **Google refuses this until the app exists in the Play Console and its first `.aab` was uploaded there by hand.** Then, once:

1. **Make a robot account.** Open [Google Cloud](https://console.cloud.google.com), signed in with the Google account you use for the Play Console. At the top, **Select a project › New project**, name it "Warded Atlas", **Create**, and pick it. (It is free and asks for no card.)
2. **Switch on the one service it uses.** Open [Google Play Android Developer API](https://console.cloud.google.com/apis/library/androidpublisher.googleapis.com) and press **Enable**.
3. Open [Service accounts](https://console.cloud.google.com/iam-admin/serviceaccounts) › **Create service account** › name "github-upload" › **Create and continue** › leave the two optional parts empty › **Done**. It now has an email address ending in `gserviceaccount.com`: copy it.
4. **Make its key.** Click that account › **Keys** › **Add key › Create new key** › **JSON** › **Create**. A `.json` file is downloaded. It is a password: anyone who has it can send versions to your testers. (If Google says keys are switched off by a policy, tell Claude what the message says.)
5. **Let it into the Play Console.** [Play Console](https://play.google.com/console) › **Users and permissions** › **Invite new users** › paste the email address › **App permissions** › **Add app** › The Warded Atlas › tick only **View app information** and **Release apps to testing tracks** › **Apply** › **Invite user**. It can take up to a day before Google counts it.
6. **Give the key to GitHub.** Open the `.json` file with a text editor, copy all of it, and add it under **Settings › Secrets and variables › Actions › New repository secret** with the name `PLAY_SERVICE_ACCOUNT_JSON`. Then keep the file in your password manager or delete it.

From the next **Run workflow** on, the last job, **play**, sends the bundle to the Internal testing track. It runs after the release is out, so if Google says no, the job is red, its note says why in plain words, and nothing else is held back. Until Google has let your first release through, it may take new versions only as a draft: the note says so, and one press in the Play Console (**Internal testing** › the draft › **Save and publish**) sends it out.

### The App Store

1. Join the Apple Developer Program at [developer.apple.com/programs/enroll](https://developer.apple.com/programs/enroll) as an **individual** (about A$149 a year; the App Store shows your own name as the seller). Approval can take a day or two.
2. Your **Team ID** is under [Membership details](https://developer.apple.com/account#MembershipDetailsCard): that is `APPLE_DEVELOPMENT_TEAM`.
3. Register the app's id: [Identifiers](https://developer.apple.com/account/resources/identifiers/list) › **+** › **App IDs** › **App** › Description "The Warded Atlas", **Explicit** Bundle ID `com.wardedatlas.atlas` › **Continue › Register**.
4. In [App Store Connect](https://appstoreconnect.apple.com) › **Apps** › **+** › **New App**: iOS, name "The Warded Atlas", the Bundle ID from step 3, SKU `warded-atlas`, **Full Access**.
5. The API key: App Store Connect › **Users and Access › Integrations › App Store Connect API** (the first time, press **Request Access** and agree) › **Team Keys** › **+** › name "GitHub", access **Admin** (it has to be able to make the signing certificates). The page shows the **Issuer ID** (`APPLE_API_ISSUER`) and the key's **Key ID** (`APPLE_API_KEY`); **Download** the `.p8` once (it can't be downloaded again) and paste its text as `APPLE_API_KEY_P8`.
6. The Mac certificate: [Certificates](https://developer.apple.com/account/resources/certificates/list) › **+** › **Developer ID Application** › **Continue** › upload the certificate signing request `apple/warded-atlas.certSigningRequest` from the `app-signing` project files › **Download** the `.cer` file. `apple/make-p12.sh` in the same folder pairs it with the private key kept there and writes the base64 text for `APPLE_CERTIFICATE` and a password for `APPLE_CERTIFICATE_PASSWORD`. (A request made anywhere else won't pair with that key.)

The iPhone app itself needs no certificate of yours: with the API key, Xcode makes the App Store one in the cloud as it builds.

## Installing the desktop app

- **Windows:** download the `.exe` (or `.msi`). It isn't signed by a paid certificate, so Windows may say "Windows protected your PC": choose **More info › Run anyway**.
- **Mac:** download the `.dmg` and drag the app into Applications. Until the Apple certificate is in the secrets, a Mac refuses to open it the first time: open **System Settings › Privacy & Security**, scroll down to the note about The Warded Atlas, and press **Open Anyway** (on macOS 14 and older, right-click the app › **Open › Open** does it too).
- **Linux:** the `.AppImage` (mark it as runnable) or the `.deb`.

## What is different in the apps

- **Saving files** (backups, exports, map pictures, stories, spreadsheets) asks where to save, as any program does. A browser downloads them instead. (`src/saveFile.ts`)
- **Links to other websites** open in your own browser, and email links in your mail program. Privacy, Terms and Delete your data open there too, at wardedatlas.com. (`src/appShell.ts`)
- **The table screen** opens in a second window on a computer: drag it to the TV or second monitor and maximise it, and your own screen stays beside it. Closing the app closes both. On a phone or tablet it fills the app instead; tap for the “Leave the table screen” button. (`src/appShell.ts`, `src/tvScreen.tsx`)
- **Printing** works in the desktop apps. A phone's or tablet's app can't print, so Print is gone there and the app says to use a computer or wardedatlas.com. (`src/printButton.tsx`)
- **Worlds** are the app's own: one made in a browser stays in that browser, even on the same computer, until sync or a backup file brings it over. The app's front page says so once. (`src/browserWorlds.tsx`)
- **PDFs** in Files are downloaded and read in your own PDF reader; a browser opens them in a tab.
- **Links you send** (invites, the public wiki, sign-up emails) always start with https://wardedatlas.com/. (`appUrl` in `src/cloud/client.ts`)
- **Signing in** is with email and password; Google sign-in only works in the browser for now, so someone who signed up with Google presses “Forgot password” in the app to set a password for the same email. (So the App Store's rule that an app with Google sign-in must offer Sign in with Apple doesn't apply.)
- **Recording** asks for the microphone the first time, like a browser does. The words it shows are in `src-tauri/Info.plist` (Mac) and `src-tauri/Info.ios.plist` (iPhone and iPad). The screen stays on while it records; locking the phone still stops it. (`src/stayAwake.ts`)
- **Updates:** the desktop app updates itself from GitHub (`src/appUpdate.tsx`); the phone apps leave it to their store (Apple allows no other way).

## How the store builds are made

- **Android:** `src-tauri/gen/android` is kept in the repository (package `com.wardedatlas.atlas`). The workflow builds an app bundle (`--aab`) for the three kinds of phone processor Google Play asks for, signed with the upload key; `scripts/play-upload.mjs` then sends that same bundle to the internal testers through Google's publishing API (no real run of it yet: it was only tried against a stand-in for Google, `tests/apps.spec.ts`). Its version code grows with every run (1.0.<number>), which Play needs. Google's automatic copy of the app's data is off, since it would hold the sign-in and the AI keys (`data_extraction_rules.xml`), so on a new phone worlds come back by sync or a backup file.
- **iPhone and iPad:** the Xcode project can only be made on a Mac, so it isn't kept: the workflow makes it fresh (`tauri ios init`) on a Mac runner each time, with the icons from `src-tauri/icons/ios` (no see-through corners: the App Store refuses them) and the privacy manifest `src-tauri/PrivacyInfo.xcprivacy` (no tracking, and why the app reads its own files' dates, times things and keeps settings). With the Apple secrets it builds for the App Store and sends it with `altool`; without them, for the iPhone simulator, only to check it builds. It isn't part of the GitHub release, so a problem there never holds back the desktop apps.
- **Mac:** signed with the Developer ID certificate and notarized with the API key when both are there (`src-tauri/Entitlements.plist` lets the signed app use the microphone).

## The map pieces: one switch to turn on first

**Do this before the first app goes out.** The map builder's own pieces (walls, trees, houses) are kept at Cloudflare, which today hands them only to wardedatlas.com. The apps ask from addresses of their own, so they are refused, and the map builder says the pieces couldn't be fetched. To let the apps in:

1. Open [the Cloudflare dashboard](https://dash.cloudflare.com) › **R2 Object Storage** › the bucket **warded-atlas-pack** › **Settings**.
2. Under **CORS Policy**, press **Edit** (or **Add CORS policy** if there is none).
3. In the `"AllowedOrigins"` list, keep what is there and add these two, with a comma between entries: `"tauri://localhost"` (Mac, iPhone, iPad and Linux) and `"http://tauri.localhost"` (Windows and Android).
4. **Save**. It can take a minute, and a device that was refused may need the app closed and opened again.

If Cloudflare won't take `"tauri://localhost"` (its guide only shows addresses beginning http or https, and we couldn't try it), put `"*"` in the list instead, which means everyone. That is safe here: the pieces are public pictures.

To check: in an app, open a map in the map builder › **Place** › **Your packs**. The pieces should show; if not, press **Try again** under the message.

## Not done yet

- Recording while a phone is locked (it needs each phone's own background recording).
- Paid signing for the Windows installer (it removes the warning above).
