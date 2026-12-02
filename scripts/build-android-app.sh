#!/usr/bin/env bash
# Builds the Spellspeed Android app (android/) with the plain Android SDK tools: no Gradle.
# Packs the current Spellspeed files from extension/ as app assets.
# Output: outputs/Spellspeed-<version>.apk (app ID com.spellspeed.app), signed with your own key (see the end of this file).
# SPELLSPEED_APP_DEBUG=1 builds a debuggable app (WebView DevTools over USB) for diagnosis only.
# Needs bash, the Android SDK (platform 35, build-tools 35.0.0) at ANDROID_HOME, a JDK at JAVA_HOME and Python 3.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
SDK="${ANDROID_HOME:-${ANDROID_SDK_ROOT:-$LOCALAPPDATA/Android/Sdk}}"
BT="$SDK/build-tools/35.0.0"; JAR="$SDK/platforms/android-35/android.jar"
[ -f "$JAR" ] && [ -d "$BT" ] || { echo "Android SDK platform 35 / build-tools 35.0.0 not found under $SDK: set ANDROID_HOME" >&2; exit 1; }
APP="$ROOT/android"; EXT="$ROOT/extension"; WORK="$ROOT/work/android-build"
NOTICE="$EXT/NOTICE.txt"
if [ ! -f "$NOTICE" ]; then echo "NOTICE.txt not found: $NOTICE" >&2; exit 1; fi
export JAVA_HOME="${JAVA_HOME:?Set JAVA_HOME to your JDK directory}"
# A Python 3 for the two small helpers below (bare "python" is missing or too old on some PCs).
if command -v python3 >/dev/null 2>&1; then PY=python3; elif command -v python >/dev/null 2>&1 && python -c 'import sys; sys.exit(sys.version_info[0] < 3)' 2>/dev/null; then PY=python; else PY="py -3"; fi
VERSION=$(sed -n 's/.*"version": "\([0-9.]*\)".*/\1/p' "$EXT/manifest.json")
VERSION_NAME=$($PY -c 'import json, sys; print(json.load(open(sys.argv[1], encoding="utf-8"))["version_name"])' "$EXT/manifest.json")
# A fourth part (0.9.4.4) is not in the version code: only the first three count.
IFS=. read -r MAJ MIN PAT _ <<< "$VERSION"; CODE=$((MAJ * 10000 + MIN * 100 + PAT))

rm -rf "$WORK"; mkdir -p "$WORK/assets/dbetter" "$WORK/res/mipmap" "$WORK/classes" "$WORK/dex" "$WORK/gen"
# Spellspeed itself, exactly as the extension ships it.
cp "$EXT"/{rules,preferences,line,effects,effect-infer,effect-cause,effect-text,declare-effects,notes,notes-ui,workbench,constructor,starters-worker,sounds,content,touch,tour,guide,look-choice,screen-settings,app,looks,soundlab,db-mirror,db-layout,cast,rarity,space,appearance,chat-bubbles,forecast,reminders,watch,own-duel,replay-model,popup,rewind,rewind-ui,rewind-observer}.js "$EXT"/{night,popup}.css "$EXT"/sfx-*.wav "$EXT"/snd-*.wav "$EXT"/od-*.webp "$EXT"/icon128.png "$WORK/assets/dbetter/"
# The card cut-out pack (cast.js; cut-*.bin masks, not part of this repository), when there is one: from
# SPELLSPEED_CUTOUTS (a folder holding cut-*.bin) or in extension/. Without it the monsters do not rise from their cards.
CUTS="${SPELLSPEED_CUTOUTS:-$EXT}"
if compgen -G "$CUTS/cut-*.bin" > /dev/null; then cp "$CUTS"/cut-*.bin "$WORK/assets/dbetter/"; echo "Cut-out pack: $(ls "$CUTS"/cut-*.bin | wc -l) files"; else echo "No cut-out pack in $CUTS: built without it"; fi
cp "$APP/app-loader.js" "$APP/ext-host.js" "$WORK/assets/dbetter/"
# Export → Neuron (NeuronActivity): the My Deck form filler, injected only into Konami's Card Database pages, never into
# DuelingBook. SPELLSPEED_NEURON_FILL points at another copy (a test build); without one the build stops.
cp "${SPELLSPEED_NEURON_FILL:-$EXT/neuron-fill.js}" "$WORK/assets/dbetter/neuron-fill.js"
# The Konami card ids the deck builder maps a deck with (konami-ids.json), served beside its other files.
cp "$EXT/konami-ids.json" "$WORK/assets/dbetter/"
# The look choice's video (look-choice.js), when it is there; without it the card shows no video.
if compgen -G "$EXT/intro-*.mp4" > /dev/null; then cp "$EXT"/intro-*.mp4 "$WORK/assets/dbetter/"; fi
cp "$EXT/LICENSE" "$NOTICE" "$WORK/assets/dbetter/"
# Settings window: the extension's full settings page with chrome.storage provided by the app.
$PY - "$EXT/options.html" "$WORK/assets/dbetter/app-settings.html" <<'PY'
import sys
page = open(sys.argv[1], encoding='utf-8').read()
shim = """<script>
// Spellspeed for Android: chrome.storage and runtime for the settings page, backed by the app.
(() => {
  const app = window.DBETTERApp, listeners = [];
  // As app-loader.js: the duel view is on in the app until the player turns it off.
  const read = () => { let s; try { s = JSON.parse(app.getSettings() || '{}') || {}; } catch { s = {}; } return Object.hasOwn(s, 'ownDuelView') ? s : { ...s, ownDuelView: true }; };
  window.browser = {
    // Customize and the Guide open on DuelingBook's page (app-loader.js show), the settings window closing.
    runtime: { getManifest: () => ({ version: app.version() }), openOptionsPage() {},
      sendMessage: async message => ['DBETTER_CUSTOMIZE_OPEN', 'DBETTER_GUIDE_OPEN'].includes(message?.type) && app.showOnPage ? { opened: app.showOnPage(JSON.stringify(message)) } : undefined },
    storage: {
      local: {
        get: async () => ({ settings: read() }),
        set: async value => { const old = read(); app.setSettings(JSON.stringify(value.settings || {})); listeners.forEach(fn => fn({ settings: { oldValue: old, newValue: value.settings } }, 'local')); }
      },
      onChanged: { addListener: fn => listeners.push(fn) }
    }
  };
})();
</script>"""
back = '<button id="dbetter-app-back" type="button" onclick="DBETTERApp.closeSettings()">← Back to the game</button>'
# DuelingBook links: whether Android opens them in the app (MainActivity.linksState), and its Open by default screen.
links = """<section id="dbetter-app-page"><h2>DuelingBook page</h2><p class="note">Stuck on a message such as “Timed out due to inactivity”? Reload the page.</p><div class="actions"><button id="dbetter-app-reload" type="button" onclick="DBETTERApp.reload()">Reload DuelingBook</button></div></section>
<section id="dbetter-app-links"><h2>DuelingBook links</h2><p class="note" id="dbetter-links-state"></p><div class="actions"><button id="dbetter-links-setup" type="button" onclick="DBETTERApp.openLinkSettings()">Open by default…</button></div></section>
<script>
window.__dbetterLinks = () => {
  const state = DBETTERApp.linksState(), note = document.getElementById('dbetter-links-state');
  note.textContent = state === 'on' ? 'Replay, deck and other DuelingBook links you tap in Chrome or another app open in Spellspeed. An app that shows links in its own built-in browser (× at the top left) keeps them there: tap its share button, then Spellspeed.'
    : state === 'chooser' ? 'Android offers Spellspeed when you open a DuelingBook link: choose Spellspeed, then Always.'
    : 'DuelingBook links open in the browser. To open them in Spellspeed: Open by default…, then Add link and tick both duelingbook.com addresses.';
  document.getElementById('dbetter-links-setup').hidden = state === 'chooser';
};
window.__dbetterLinks();
</script>"""
# An optional companion deck editor app (MainActivity.deckEditor): the button shows only when that app is installed.
editor = """<section id="dbetter-app-editor" hidden><h2>Deck editor</h2><div class="actions"><button id="dbetter-app-editor-open" type="button" onclick="DBETTERApp.openDeckEditor()">Deck editor (offline)</button></div></section>
<script>document.getElementById('dbetter-app-editor').hidden = !(DBETTERApp.hasDeckEditor && DBETTERApp.hasDeckEditor());</script>"""
# Third-party extensions the player imports (Extensions.java): what a player loads is their own responsibility.
extensions = """<section id="dbetter-app-extensions"><h2>Extensions</h2><p class="note">Add a Chrome or Firefox extension made for DuelingBook, from its .zip file. It runs inside DuelingBook with your account, as on a computer: add only extensions you trust. Changes apply when DuelingBook reloads.</p>
<div id="dbetter-ext-list"></div><p class="note" id="dbetter-ext-status" role="status"></p>
<div class="actions"><button id="dbetter-ext-add" type="button" onclick="DBETTERApp.addExtension()">Add extension (.zip)…</button><button id="dbetter-ext-reload" type="button" onclick="DBETTERApp.reload()" hidden>Reload DuelingBook</button></div></section>
<script>
(() => {
  const list = document.getElementById('dbetter-ext-list'), status = document.getElementById('dbetter-ext-status'), reload = document.getElementById('dbetter-ext-reload');
  const say = (text, changed) => { status.textContent = text || ''; if (changed) reload.hidden = false; };
  const render = () => {
    let all = []; try { all = JSON.parse(DBETTERApp.extensionsList() || '[]'); } catch {}
    list.replaceChildren(...all.map(ext => {
      const row = document.createElement('div'); row.className = 'dbetter-ext';
      const head = document.createElement('label'); head.className = 'dbetter-ext-head';
      const box = document.createElement('input'); box.type = 'checkbox'; box.checked = ext.enabled !== false;
      box.addEventListener('change', () => { DBETTERApp.setExtensionEnabled(ext.id, box.checked); say(`${ext.name} is ${box.checked ? 'on' : 'off'} once DuelingBook reloads.`, true); });
      const name = document.createElement('b'); name.textContent = ext.name + (ext.version ? ' ' + ext.version : '');
      head.append(box, name);
      const remove = document.createElement('button'); remove.type = 'button'; remove.textContent = 'Remove';
      remove.addEventListener('click', () => { if (!confirm(`Remove ${ext.name} and its saved data?`)) return; DBETTERApp.removeExtension(ext.id); render(); say(`${ext.name} removed. Reload DuelingBook to stop it.`, true); });
      row.append(head, remove);
      if (ext.description) { const p = document.createElement('p'); p.className = 'note'; p.textContent = ext.description; row.append(p); }
      if (ext.missing?.length) { const p = document.createElement('p'); p.className = 'note'; p.textContent = 'Not in the app: ' + ext.missing.join(', ') + '.'; row.append(p); }
      return row;
    }));
    if (!all.length) { const p = document.createElement('p'); p.className = 'note'; p.textContent = 'No extensions yet.'; list.append(p); }
  };
  window.__dbetterExtensions = (ok, text) => { render(); say(text, ok); };
  render();
})();
</script>"""
style = '<style>.dbetter-ext{display:flex;flex-wrap:wrap;align-items:center;gap:6px 12px;padding:8px 0;border-bottom:1px solid rgba(127,127,127,.25)}.dbetter-ext-head{flex:1;display:flex;align-items:center;gap:8px;font-size:16px}.dbetter-ext .note{flex-basis:100%;margin:0}#dbetter-app-back{position:sticky;top:0;z-index:2;width:100%;margin:0 0 12px;padding:12px;font-size:16px;font-weight:600}#export,label.file-button,#import{display:none!important}</style>'
page = page.replace('<script src="rules.js">', shim + '<script src="rules.js">', 1)
page = page.replace('<main>', '<main>' + back, 1).replace('</main>', editor + extensions + links + '</main>', 1).replace('</head>', style + '</head>', 1)
assert 'DBETTERApp.closeSettings' in page and 'window.browser' in page and 'DBETTERApp.linksState' in page and 'DBETTERApp.addExtension' in page and 'DBETTERApp.openDeckEditor' in page
open(sys.argv[2], 'w', encoding='utf-8').write(page)
PY
# Launcher icon: adaptive (mark on the brand tile), with the tile image for older launchers. See android/res.
cp -r "$APP/res/." "$WORK/res/"

"$BT/aapt2.exe" compile --dir "$WORK/res" -o "$WORK/res.zip"
"$BT/aapt2.exe" link -o "$WORK/unaligned.apk" -I "$JAR" --manifest "$APP/AndroidManifest.xml" -R "$WORK/res.zip" -A "$WORK/assets" \
  --java "$WORK/gen" --min-sdk-version 26 --target-sdk-version 35 --version-code "$CODE" --version-name "$VERSION_NAME" --auto-add-overlay \
  $([ "${SPELLSPEED_APP_DEBUG:-}" = 1 ] && echo --debug-mode)
# The project path contains a space: pass file lists through arrays, never word splitting.
mapfile -t SOURCES < <(find "$APP/src" "$WORK/gen" -name '*.java')
"$JAVA_HOME/bin/javac" -nowarn -Xlint:-options -source 8 -target 8 -bootclasspath "$JAR" -d "$WORK/classes" "${SOURCES[@]}"
# d8.bat goes through cmd.exe, which mangles quoted paths with spaces: run it on relative paths.
mapfile -t CLASSES < <(cd "$WORK/classes" && find . -name '*.class')
(cd "$WORK/classes" && "$BT/d8.bat" --release --lib "$JAR" --min-api 26 --output ../dex "${CLASSES[@]}")
$PY - "$WORK/unaligned.apk" "$WORK/dex/classes.dex" <<'PY'
import sys, zipfile
with zipfile.ZipFile(sys.argv[1], 'a', zipfile.ZIP_DEFLATED) as apk: apk.write(sys.argv[2], 'classes.dex')
PY
"$BT/zipalign.exe" -f -p 4 "$WORK/unaligned.apk" "$WORK/aligned.apk"
# Signing. Android only installs an update that is signed with the same key as the installed app: keep your key.
#   SPELLSPEED_KEYSTORE   keystore file (default ~/.android/spellspeed-app.keystore; created on the first build if missing)
#   SPELLSPEED_KEY_ALIAS  key alias (default spellspeed)
#   SPELLSPEED_KEY_PASS or SPELLSPEED_KEY_PASS_FILE   its password, from the environment or from a file (never written here)
#   SPELLSPEED_APK_OUT    output file (default outputs/Spellspeed-<version>.apk)
KEY="${SPELLSPEED_KEYSTORE:-$HOME/.android/spellspeed-app.keystore}"
ALIAS="${SPELLSPEED_KEY_ALIAS:-spellspeed}"
if [ -n "${SPELLSPEED_KEY_PASS_FILE:-}" ]; then
  [ -f "$SPELLSPEED_KEY_PASS_FILE" ] || { echo "Password file not found: $SPELLSPEED_KEY_PASS_FILE" >&2; exit 1; }
  # "file:" paths are not converted for Windows tools; apksigner then uses the store password as the key password.
  PASSW="$(cygpath -m "$SPELLSPEED_KEY_PASS_FILE" 2>/dev/null || echo "$SPELLSPEED_KEY_PASS_FILE")"
  PASS_ARGS=(--ks-pass "file:$PASSW")
else
  export KEY_PASS="${SPELLSPEED_KEY_PASS:?Set SPELLSPEED_KEY_PASS (or SPELLSPEED_KEY_PASS_FILE) to your signing key password}"
  PASS_ARGS=(--ks-pass env:KEY_PASS --key-pass env:KEY_PASS)
  if [ ! -f "$KEY" ]; then
    mkdir -p "$(dirname "$KEY")"
    "$JAVA_HOME/bin/keytool" -genkeypair -keystore "$KEY" -alias "$ALIAS" -keyalg RSA -keysize 2048 -validity 10000 \
      -storepass "$KEY_PASS" -keypass "$KEY_PASS" -dname "CN=Spellspeed local build" >/dev/null
  fi
fi
[ -f "$KEY" ] || { echo "Keystore not found: $KEY" >&2; exit 1; }
mkdir -p "$ROOT/outputs"
OUT="${SPELLSPEED_APK_OUT:-$ROOT/outputs/Spellspeed-$VERSION.apk}"
"$BT/apksigner.bat" sign --ks "$KEY" --ks-key-alias "$ALIAS" "${PASS_ARGS[@]}" --out "$OUT" "$WORK/aligned.apk"
"$BT/apksigner.bat" verify "$OUT"
echo "Built $OUT ($(du -k "$OUT" | cut -f1) KB, versionCode $CODE)"
