# Spellspeed for Android

An Android app that opens duelingbook.com with Spellspeed built in, as a full-screen landscape game.

## What it is

- **DuelingBook in a game window**: landscape, full screen, screen kept on. Back asks for a second press before
  leaving. Replays and decks opened from links replace the main page; a ⌂ button and Back lead to DuelingBook's main
  page.
- **Marked as a game** (`android:appCategory="game"`, `android:isGame="true"`), so game modes and launchers can list it.
- **Spellspeed inside**: the same files as the extension, from `extension/`, packed into the app and served from an
  address the app answers itself (`https://appassets.androidplatform.net/`); nothing is downloaded. `app-loader.js`
  does what the extension's loader and content scripts do. The card cut-out masks (`cut-*.bin`, which this repository
  does not hold) are packed too when a folder with them is given at build time (`SPELLSPEED_CUTOUTS`).
- **Settings**: the ⚙ button opens Spellspeed's full settings page over the game. Settings are stored by the app.
- **No ads**: requests to ad and tracking hosts (`AD_HOSTS` in `MainActivity`) get an empty reply and their slots are
  hidden. DuelingBook's own servers, Cloudflare's replay check and reCAPTCHA are never blocked. The browser extension
  does not block ads.
- **DuelingBook links** open in the app (replays, decks, the front page), from any app or through *Share →
  Spellspeed*. From Android 12, select the duelingbook.com addresses under the app's *Open by default*; the app offers
  to open that screen once after its first start.
- **Stays connected in the background**: when the player leaves the app while it is connected to DuelingBook, a
  foreground service (`KeepConnection`, with a "Still connected" notification) keeps the app's process alive and a
  pulse keeps DuelingBook's heartbeat going, so a short switch to another app does not log the player off; it stops
  when the player returns or the connection closes. Some phone makers freeze background apps harder: on
  HyperOS, set *App info → Battery saver → No restrictions* for the app.
- **Extensions**: ⚙ settings → *Extensions* → **Add extension (.zip)…** imports a Chrome or Firefox extension made for
  DuelingBook from its .zip file (`Extensions.java`, `ext-host.js`). It runs inside DuelingBook with the player's
  account, as on a computer, so add only extensions you trust; changes apply when DuelingBook reloads.
- **Export → Neuron**: the deck builder can send a deck to Konami's Card Database ("Neuron"). It is opt-in and asks
  first. Konami's site opens in its own screen (`NeuronActivity`), the player signs in there, and the app (`NeuronFlow`,
  `neuron-fill.js`) adds one new deck and fills in its name and cards; the player presses Save. The app never sees the
  Konami password, and the screen has no JavaScript interface of its own.
- **Reload**: ⚙ settings → *DuelingBook page* → **Reload DuelingBook**, for pages stuck on a timeout message.
- **Links to other sites** open in the phone's default browser. The app keeps its own DuelingBook login.

## Build

Needs the Android SDK (platform 35, build-tools 35.0.0) at `ANDROID_HOME`, a JDK at `JAVA_HOME` and Python 3. No Gradle.

```bash
SPELLSPEED_KEY_PASS=<your key password> bash scripts/build-android-app.sh
```

Signing: `SPELLSPEED_KEYSTORE` (default `~/.android/spellspeed-app.keystore`, created on the first build if it does not
exist), `SPELLSPEED_KEY_ALIAS` (default `spellspeed`) and the password in `SPELLSPEED_KEY_PASS` or in a file named by
`SPELLSPEED_KEY_PASS_FILE`. Keep the key: Android only installs an update that is signed with the same key as the
installed app. `SPELLSPEED_APK_OUT` sets the output file. `SPELLSPEED_APP_DEBUG=1` builds a debuggable app whose WebView
can be inspected over USB; use it for diagnosis only.

Output: `outputs/Spellspeed-<version>.apk` (`version` from `extension/manifest.json`; the Android version code is
major × 10000 + minor × 100 + patch, so 0.9.5 is 905, and the shown version is `version_name`).

## Install

`adb install -r outputs/Spellspeed-<version>.apk`, or copy the APK to the phone and open it there.
