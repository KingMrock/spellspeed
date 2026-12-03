/* DBETTER for Android, GPL-3.0-only. DuelingBook in a full-screen game window with DBETTER built in. */
package com.spellspeed.app;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.provider.Settings;
import android.view.View;
import android.view.Window;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.view.WindowManager;
import android.webkit.CookieManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.Toast;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.Collections;
import java.util.HashMap;
import java.util.Map;

public class MainActivity extends Activity {
  // DBETTER's files are served from this address; it never leaves the device.
  static final String ASSET_ORIGIN = "https://appassets.androidplatform.net";
  static final String HOME = "https://www.duelingbook.com/";
  private WebView game, settings;
  private FrameLayout root;
  private SharedPreferences prefs;
  private String loader;
  private long backAt;
  private boolean linksAsking;
  // The page's duel server connection (Bridge.connected) and whether the app is on screen (KeepConnection).
  private boolean connected, inFront, keeping;
  // The page reports every second (content.js). If it goes silent while the connection is kept (its renderer frozen
  // after all), keeping the connection open only keeps a session no one answers: DuelingBook's server then refused a
  // new DUEL for minutes (2026-11-23). After WATCH_SILENCE without a report the app lets the connection go.
  private long lastPing;
  private static final long WATCH_SILENCE = 90000;
  private final Handler watch = new Handler();
  private final Runnable watchdog = new Runnable() { public void run() {
    if (!keeping) return;
    if (android.os.SystemClock.elapsedRealtime() - lastPing > WATCH_SILENCE) { connected = false; keepConnection(false); return; }
    // Chromium freezes the hidden page after 60 s; this call reaches it anyway and sends DuelingBook's heartbeat (content.js).
    try { game.evaluateJavascript("window.DBLitePulse&&window.DBLitePulse()", null); } catch (RuntimeException e) {}
    watch.postDelayed(this, 10000);
  } };
  // A deck sent by Card Editor (ydke:// code and name), kept until the page has opened DuelingBook's Import with it.
  // Each deck has its own id, so the page's answer about one deck never clears a newer one.
  private String deckCode, deckName;
  private int deckId;
  // Imported third-party extensions (Extensions.java), and the page's file pickers (<input type="file">).
  private Extensions extensions;
  private android.webkit.ValueCallback<Uri[]> fileCallback;
  private static final int PICK_FILE = 7, PICK_EXTENSION = 8, SAVE_FILE = 9;
  // A file a page is saving (app-loader.js downloads), kept until the player has chosen where in Android's Save as.
  private byte[] saveBytes;
  private String saveName;

  @SuppressLint({"SetJavaScriptEnabled", "AddJavascriptInterface"})
  @Override protected void onCreate(Bundle state) {
    super.onCreate(state);
    // Only debug builds (DBETTER_APP_DEBUG=1) can be inspected with WebView DevTools over USB.
    if ((getApplicationInfo().flags & android.content.pm.ApplicationInfo.FLAG_DEBUGGABLE) != 0) WebView.setWebContentsDebuggingEnabled(true);
    prefs = getSharedPreferences("dbetter", Context.MODE_PRIVATE);
    extensions = new Extensions(this);
    // Extensions still starting when the app last stopped (app-loader.js extStarting, never extStarted): one of them
    // most likely froze DuelingBook, so they start switched off and the player can switch them back on in ⚙.
    String stuck = prefs.getString("extPending", "");
    if (!stuck.isEmpty()) {
      prefs.edit().remove("extPending").commit();
      StringBuilder names = new StringBuilder();
      org.json.JSONArray all = extensions.list();
      for (String id : stuck.split(",")) for (int i = 0; i < all.length(); i++) {
        org.json.JSONObject e = all.optJSONObject(i);
        if (e != null && id.equals(e.optString("id")) && e.optBoolean("enabled", true)) {
          extensions.setEnabled(id, false); names.append(names.length() > 0 ? ", " : "").append(e.optString("name"));
        }
      }
      if (names.length() > 0) Toast.makeText(this, "Switched off " + names + ": DuelingBook did not finish loading with it last time. Switch it back on in ⚙ → Extensions.", Toast.LENGTH_LONG).show();
    }
    // The replay capture must hook DuelingBook's request before the replay loads: it runs with the loader as each
    // page starts (it does nothing outside replays, and only once per page).
    loader = readAsset("dbetter/rewind-observer.js") + "\n;" + readAsset("dbetter/app-loader.js");
    Window window = getWindow();
    window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
    if (Build.VERSION.SDK_INT >= 28) window.getAttributes().layoutInDisplayCutoutMode = WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
    root = new FrameLayout(this);
    root.setBackgroundColor(Color.BLACK);
    game = makeWebView();
    game.addJavascriptInterface(new Bridge(), "DBETTERApp");
    game.setWebViewClient(new GameClient());
    root.addView(game, new FrameLayout.LayoutParams(-1, -1));
    setContentView(root);
    CookieManager.getInstance().setAcceptCookie(true);
    CookieManager.getInstance().setAcceptThirdPartyCookies(game, true);
    // A deck code shared to a fresh start opens on the main page (the else below). Not again when Android restores the
    // app or it is reopened from Recents, which deliver the same intent once more.
    boolean fresh = state == null && (getIntent().getFlags() & Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) == 0;
    if (fresh && gameLink(getIntent()) == null) keepDeck(getIntent());
    // A deck still waiting when Android stopped the app (onSaveInstanceState) waits on.
    if (state != null && state.getString("deckCode") != null) { deckCode = state.getString("deckCode"); deckName = state.getString("deckName", ""); deckId = state.getInt("deckId"); }
    String link = gameLink(getIntent());
    if (link != null) game.loadUrl(link); else if (state != null) game.restoreState(state); else game.loadUrl(HOME);
    immersive();
    // Once, a few seconds after the first start: offer to open DuelingBook links here.
    if (linksState().equals("off") && !prefs.getBoolean("linksAsked", false)) {
      new Handler().postDelayed(new Runnable() { public void run() { if (!isFinishing()) askLinks(); } }, 4000);
    }
  }

  /** DuelingBook links (user, 2026-10-28: they should open in DBETTER by default). They cannot be verified App Links
   *  (that needs a file on duelingbook.com), so from Android 12 they open in the browser until the user selects the
   *  duelingbook.com addresses under the app's Open by default; Android 8 to 11 offer the app in their chooser.
   *  "on", "off" or "chooser". */
  String linksState() {
    if (Build.VERSION.SDK_INT < 31) return "chooser";
    try {
      android.content.pm.verify.domain.DomainVerificationUserState user =
        getSystemService(android.content.pm.verify.domain.DomainVerificationManager.class).getDomainVerificationUserState(getPackageName());
      if (user == null || !user.isLinkHandlingAllowed()) return "off";
      for (Integer state : user.getHostToStateMap().values())
        if (state == android.content.pm.verify.domain.DomainVerificationUserState.DOMAIN_STATE_NONE) return "off";
      return "on";
    } catch (Exception e) { return "off"; }
  }

  void askLinks() {
    prefs.edit().putBoolean("linksAsked", true).apply();
    new android.app.AlertDialog.Builder(this).setTitle("Open DuelingBook links in Spellspeed?")
      .setMessage("Replay and deck links from Chrome, Discord or any other app can open straight in Spellspeed. Android needs your OK once: on the next screen, tap Add link, then select both DuelingBook addresses.")
      .setPositiveButton("Open link settings", new android.content.DialogInterface.OnClickListener() {
        @Override public void onClick(android.content.DialogInterface dialog, int which) { openLinkSettings(); }
      })
      .setNegativeButton("Not now", null).show();
  }

  void openLinkSettings() {
    linksAsking = true;
    try { startActivity(new Intent(Settings.ACTION_APP_OPEN_BY_DEFAULT_SETTINGS, Uri.parse("package:" + getPackageName()))); }
    catch (Exception e) {
      try { startActivity(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + getPackageName()))); } catch (Exception ignored) { }
    }
  }

  @SuppressLint("SetJavaScriptEnabled")
  private WebView makeWebView() {
    WebView view = new WebView(this);
    WebSettings s = view.getSettings();
    s.setJavaScriptEnabled(true);
    s.setDomStorageEnabled(true);
    s.setDatabaseEnabled(true);
    s.setMediaPlaybackRequiresUserGesture(false);
    s.setLoadWithOverviewMode(true);
    s.setUseWideViewPort(true);
    s.setSupportZoom(false);
    s.setBuiltInZoomControls(false);
    s.setSupportMultipleWindows(false);
    s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
    // Raster the whole visible page ahead of time, so parts of the board are never shown as
    // not-yet-drawn (black) areas while animations and card moves repaint it.
    s.setOffscreenPreRaster(true);
    view.setBackgroundColor(Color.BLACK);
    view.setWebChromeClient(new FileChrome());
    view.setOverScrollMode(View.OVER_SCROLL_NEVER);
    return view;
  }

  /** Serves the packaged DBETTER files, like an extension's own URLs. */
  WebResourceResponse asset(Uri url) {
    if (url == null || !ASSET_ORIGIN.equals(url.getScheme() + "://" + url.getHost())) return null;
    String path = url.getPath() == null ? "" : url.getPath().replaceFirst("^/", "");
    if (path.contains("..")) return null;
    boolean ext = path.startsWith("ext/");
    if (!ext && !path.startsWith("dbetter/")) return null;
    try {
      InputStream in;
      if (ext) {
        // An imported extension's own files (ext/<id>/<path>) and its generated bundles (Extensions.file).
        String[] parts = path.split("/", 3);
        in = parts.length == 3 ? extensions.file(parts[1], parts[2], url.getQueryParameter("page")) : null;
        if (in == null) return null;
      } else in = getAssets().open(path);
      WebResourceResponse response = new WebResourceResponse(mime(path), mime(path).startsWith("text/") || path.endsWith(".js") ? "utf-8" : null, in);
      Map<String, String> headers = new HashMap<>();
      // duelingbook.com loads these files; allow it like web_accessible_resources.
      headers.put("Access-Control-Allow-Origin", "*");
      headers.put("Cache-Control", "no-cache");
      response.setResponseHeaders(headers);
      return response;
    } catch (IOException e) {
      if (ext) return null;
      return new WebResourceResponse("text/plain", "utf-8", 404, "Not Found",
          Collections.singletonMap("Access-Control-Allow-Origin", "*"), new java.io.ByteArrayInputStream(new byte[0]));
    }
  }

  /** DuelingBook's card art, kept on the device after the first view, so the deck constructor and duels
   *  show it at once even after the WebView's own (small) cache has dropped it. Public, unchanging images
   *  only (images.duelingbook.com, .jpg/.png/.webp); Android may clear the cache folder when space runs low. */
  WebResourceResponse cachedImage(WebResourceRequest request) {
    Uri url = request.getUrl();
    String path = url == null || url.getPath() == null ? "" : url.getPath();
    if (!"GET".equals(request.getMethod()) || !"https".equals(url.getScheme()) || !"images.duelingbook.com".equals(url.getHost())
        || url.getQuery() != null || !path.matches("/[A-Za-z0-9_/-]+\\.(jpg|png|webp)")) return null;
    File file = new File(new File(getCacheDir(), "images"), path.substring(1).replace('/', '_'));
    try {
      if (!file.isFile()) {
        HttpURLConnection connection = (HttpURLConnection) new URL(url.toString()).openConnection();
        connection.setConnectTimeout(10000); connection.setReadTimeout(20000);
        if (connection.getResponseCode() != 200) { connection.disconnect(); return null; }
        file.getParentFile().mkdirs();
        File part = new File(file.getPath() + "." + Thread.currentThread().getId() + ".part");
        try (InputStream in = connection.getInputStream(); FileOutputStream out = new FileOutputStream(part)) {
          byte[] buffer = new byte[16384]; int n;
          while ((n = in.read(buffer)) > 0) out.write(buffer, 0, n);
        } finally { connection.disconnect(); }
        if (!part.renameTo(file)) { part.delete(); if (!file.isFile()) return null; }
      }
      String type = path.endsWith(".png") ? "image/png" : path.endsWith(".webp") ? "image/webp" : "image/jpeg";
      WebResourceResponse response = new WebResourceResponse(type, null, new FileInputStream(file));
      Map<String, String> headers = new HashMap<>();
      headers.put("Access-Control-Allow-Origin", "*");
      headers.put("Cache-Control", "public, max-age=31536000");
      response.setResponseHeaders(headers);
      return response;
    } catch (IOException | RuntimeException e) { return null; }
  }

  static String mime(String path) {
    if (path.endsWith(".js")) return "text/javascript";
    if (path.endsWith(".css")) return "text/css";
    if (path.endsWith(".html")) return "text/html";
    if (path.endsWith(".wav")) return "audio/wav";
    if (path.endsWith(".png")) return "image/png";
    if (path.endsWith(".json")) return "application/json";
    if (path.endsWith(".svg")) return "image/svg+xml";
    if (path.endsWith(".jpg") || path.endsWith(".jpeg")) return "image/jpeg";
    if (path.endsWith(".gif")) return "image/gif";
    if (path.endsWith(".webp")) return "image/webp";
    if (path.endsWith(".woff2")) return "font/woff2";
    if (path.endsWith(".woff")) return "font/woff";
    if (path.endsWith(".ttf")) return "font/ttf";
    if (path.endsWith(".mp3")) return "audio/mpeg";
    if (path.endsWith(".ogg")) return "audio/ogg";
    if (path.endsWith(".txt")) return "text/plain";
    return "application/octet-stream";
  }

  String readAsset(String path) {
    try (InputStream in = getAssets().open(path)) {
      ByteArrayOutputStream out = new ByteArrayOutputStream(); byte[] buffer = new byte[8192]; int n;
      while ((n = in.read(buffer)) > 0) out.write(buffer, 0, n);
      return out.toString(StandardCharsets.UTF_8.name());
    } catch (IOException e) { return ""; }
  }

  String settingsJson() { return prefs.getString("settings", "{}"); }

  /** Sends changed settings to the duel page, as the extension's storage listener does. */
  void pushSettings() {
    String json = settingsJson();
    game.evaluateJavascript("window.__dbetterApp&&window.__dbetterApp.settings(" + json + ");", null);
  }

  private boolean isDuelingBook(Uri url) {
    String host = url == null ? null : url.getHost();
    return host != null && (host.equals("duelingbook.com") || host.endsWith(".duelingbook.com"));
  }

  /** Ads (user, 2026-10-28: they covered the board and made the app close to unusable). DuelingBook's pages load
   *  Ezoic, Google's ad network and header-bidding and tracking services; the app answers those requests itself
   *  with nothing. DuelingBook's own servers, Cloudflare's replay check and google.com (reCAPTCHA) are not on it. */
  static final String[] AD_HOSTS = {
    "ezoic.net", "ezoic.com", "ezojs.com", "ezodn.com", "ezoicanalytics.com", "ezoiccdn.com", "humix.com", "gatekeeperconsent.com",
    "doubleclick.net", "googlesyndication.com", "googleadservices.com", "googletagservices.com", "googletagmanager.com",
    "google-analytics.com", "analytics.google.com", "adtrafficquality.google", "fundingchoicesmessages.google.com", "imasdk.googleapis.com",
    "amazon-adsystem.com", "rubiconproject.com", "pubmatic.com", "criteo.com", "criteo.net", "3lift.com", "media.net", "smartadserver.com",
    "onetag-sys.com", "teads.tv", "adsrvr.org", "a-mx.com", "ad.gt", "crwdcntrl.net", "quantserve.com", "quantcount.com", "id5-sync.com",
    "ccgateway.net", "ingage.tech", "bidsystem.ai", "analytics.yahoo.com", "adnxs.com", "openx.net", "sharethrough.com", "indexww.com",
    "casalemedia.com", "lijit.com", "sovrn.com", "yieldmo.com", "taboola.com", "outbrain.com", "primis.tech", "connatix.com", "aniview.com",
    "sonobi.com", "gumgum.com", "33across.com", "bidswitch.net", "rlcdn.com", "everesttech.net", "mathtag.com", "adsafeprotected.com",
    "moatads.com", "doubleverify.com", "scorecardresearch.com", "adform.net",
    // Loaded by DuelingBook's replay page (seen 2026-10-29).
    "powerad.ai", "vntsm.com"
  };
  static boolean isAd(Uri url) {
    String host = url == null ? null : url.getHost();
    if (host == null) return false;
    for (String ad : AD_HOSTS) if (host.equals(ad) || host.endsWith("." + ad)) return true;
    return false;
  }
  static WebResourceResponse nothing() {
    return new WebResourceResponse("text/plain", "utf-8", 204, "No Content", new HashMap<String, String>(), new java.io.ByteArrayInputStream(new byte[0]));
  }

  class GameClient extends WebViewClient {
    @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
      if (isAd(request.getUrl())) return nothing();
      WebResourceResponse own = asset(request.getUrl());
      return own != null ? own : cachedImage(request);
    }
    @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
      Uri url = request.getUrl();
      if (isDuelingBook(url) || ASSET_ORIGIN.equals(url.getScheme() + "://" + url.getHost())) return false;
      // Card databases, replays on other sites, social links: the phone's browser.
      try { startActivity(new Intent(Intent.ACTION_VIEW, url)); } catch (Exception ignored) { }
      return true;
    }
    @Override public void onPageStarted(WebView view, String url, android.graphics.Bitmap favicon) {
      // A new page started: the previous one's extensions did not freeze it (app-loader.js extStarting).
      prefs.edit().remove("extPending").apply();
      offline(false);
      if (isDuelingBook(Uri.parse(url))) view.evaluateJavascript(loader + "\n;window.__dbetterAppStart&&window.__dbetterAppStart('early');", null);
    }
    @Override public void onPageFinished(WebView view, String url) {
      if (isDuelingBook(Uri.parse(url))) view.evaluateJavascript(loader + "\n;window.__dbetterAppStart&&window.__dbetterAppStart('ready');", null);
    }
    // The page could not load (no network): the user's offline deck editor, when it is installed (offline()).
    @Override public void onReceivedError(WebView view, WebResourceRequest request, android.webkit.WebResourceError error) {
      if (request.isForMainFrame()) offline(true);
    }
  }

  /** The page side of chrome.storage.local and the settings window. */
  class Bridge {
    @JavascriptInterface public String getSettings() { return settingsJson(); }
    @JavascriptInterface public void setSettings(String json) {
      prefs.edit().putString("settings", json == null ? "{}" : json).apply();
      runOnUiThread(new Runnable() { public void run() { pushSettings(); } });
    }
    @JavascriptInterface public void openSettings() { runOnUiThread(new Runnable() { public void run() { showSettings(); } }); }
    @JavascriptInterface public void closeSettings() { runOnUiThread(new Runnable() { public void run() { hideSettings(); } }); }
    // A stuck page (user, 2026-10-29: "Timed out due to inactivity" and no way to reload in the app).
    @JavascriptInterface public void reload() { runOnUiThread(new Runnable() { public void run() { hideSettings(); game.reload(); } }); }
    @JavascriptInterface public String linksState() { return MainActivity.this.linksState(); }
    @JavascriptInterface public void openLinkSettings() { runOnUiThread(new Runnable() { public void run() { MainActivity.this.openLinkSettings(); } }); }
    // Card Editor's deck: the page reads it (app-loader.js) and says when DuelingBook's Import has it, or the user cancelled.
    @JavascriptInterface public String pendingDeck() { return MainActivity.this.pendingDeck(); }
    @JavascriptInterface public void deckDone(int id) { MainActivity.this.deckDone(id); }
    // content.js: whether the page holds an open duel server connection (KeepConnection).
    @JavascriptInterface public void connected(final boolean open) {
      runOnUiThread(new Runnable() { public void run() {
        connected = open; lastPing = android.os.SystemClock.elapsedRealtime();
        if (!open) keepConnection(false); else if (!inFront) keepConnection(true);
      } });
    }
    // Export → Neuron (2026-12-01): the deck builder has shown the warning and the cards Konami has no id for; this
    // opens Konami's Card Database in its own screen (NeuronActivity). "ok", or "error: " and the reason to show.
    @JavascriptInterface public String openNeuron(String deckJson) { return MainActivity.this.openNeuron(deckJson); }
    @JavascriptInterface public String version() {
      try { return getPackageManager().getPackageInfo(getPackageName(), 0).versionName; } catch (Exception e) { return ""; }
    }
    // Imported extensions at run time (app-loader.js, ext-host.js). Adding, removing and switching them is only on the
    // settings window's bridge (SettingsBridge), never on DuelingBook's page.
    @JavascriptInterface public String extensionsFor(String url) {
      Uri page = Uri.parse(url == null ? "" : url);
      return isDuelingBook(page) && "https".equals(page.getScheme()) ? extensions.forPage(url).toString() : "[]";
    }
    // These run in DuelingBook's page, where the page's own scripts can call them too (a WebView has no separate
    // extension world): each serves only installed, switched-on extensions.
    @JavascriptInterface public String extStorage(String id, String area) { return extensions.enabled(id) ? extensions.storage(id, area) : "{}"; }
    @JavascriptInterface public void extStorageSet(String id, String area, String json) { if (extensions.enabled(id)) extensions.setStorage(id, area, json); }
    @JavascriptInterface public void extInstalled(String id) { extensions.installed(id); }
    // A page's download (blob: or data: link): Android's Save as screen, then the file where the player chose.
    @JavascriptInterface public void saveFile(final String name, final String mime, final String base64) {
      final byte[] bytes;
      try { bytes = android.util.Base64.decode(base64 == null ? "" : base64, android.util.Base64.DEFAULT); } catch (IllegalArgumentException e) { return; }
      if (bytes.length > (25 << 20)) return;
      runOnUiThread(new Runnable() { public void run() {
        saveBytes = bytes; saveName = name == null || name.isEmpty() ? "download" : name;
        Intent save = new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
          .setType(mime == null || mime.isEmpty() ? "application/octet-stream" : mime.replaceFirst(";.*", "")).putExtra(Intent.EXTRA_TITLE, saveName);
        try { startActivityForResult(save, SAVE_FILE); } catch (Exception e) { saveBytes = null; Toast.makeText(MainActivity.this, "No app to save files on this phone.", Toast.LENGTH_LONG).show(); }
      } });
    }
    @JavascriptInterface public void extStarting(String ids) { prefs.edit().putString("extPending", ids == null ? "" : ids).commit(); }
    @JavascriptInterface public void extStarted() { prefs.edit().remove("extPending").apply(); }
    // The answer goes back by its request name (the page's own random prefix and a number), so a reply that comes after
    // the page changed reaches nothing.
    @JavascriptInterface public void extFetch(final String request, final String id, final String json) {
      if (request == null || !request.matches("[A-Za-z0-9_-]{1,64}")) return;
      new Thread(new Runnable() { public void run() {
        final String result = extensions.fetch(id, json).toString();
        runOnUiThread(new Runnable() { public void run() {
          game.evaluateJavascript("window.__spellspeedExt&&window.__spellspeedExt.fetchDone(" + org.json.JSONObject.quote(request) + "," + result + ");", null);
        } });
      } }, "extension-fetch").start();
    }
  }

  /** The settings window's bridge: everything Bridge has, plus managing imported extensions. */
  class SettingsBridge extends Bridge {
    @JavascriptInterface public String extensionsList() { return extensions.list().toString(); }
    @JavascriptInterface public void addExtension() { runOnUiThread(new Runnable() { public void run() {
      Intent pick = new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*");
      pick.putExtra(Intent.EXTRA_MIME_TYPES, new String[] { "application/zip", "application/x-zip-compressed", "application/x-chrome-extension", "application/octet-stream" });
      try { startActivityForResult(pick, PICK_EXTENSION); } catch (Exception e) { extensionsMessage(false, "No file picker on this phone."); }
    } }); }
    @JavascriptInterface public void setExtensionEnabled(String id, boolean on) { extensions.setEnabled(id, on); }
    @JavascriptInterface public void removeExtension(String id) { extensions.remove(id); }
    // The user's own Card Editor app (offline deck editor), only when it is installed; never on DuelingBook's page.
    @JavascriptInterface public boolean hasDeckEditor() { return deckEditor() != null; }
    @JavascriptInterface public void openDeckEditor() { runOnUiThread(new Runnable() { public void run() { MainActivity.this.openDeckEditor(); } }); }
    // The settings page's Customize and Guide buttons: the settings close and DuelingBook's page opens it (app-loader.js show).
    @JavascriptInterface public boolean showOnPage(String json) {
      final String message;
      try { message = new org.json.JSONObject(json == null ? "{}" : json).toString(); } catch (org.json.JSONException e) { return false; }
      runOnUiThread(new Runnable() { public void run() {
        hideSettings();
        game.evaluateJavascript("window.__dbetterApp&&window.__dbetterApp.show&&window.__dbetterApp.show(" + message + ");", null);
      } });
      return true;
    }
  }

  /** Export → Neuron: the deck checked (NeuronActivity.normalize), then the Neuron screen, one at a time and only while
   *  the game shows a DuelingBook page (the bridge is reachable by the page's own scripts too). */
  String openNeuron(String deckJson) {
    final String deck;
    try { deck = NeuronActivity.normalize(deckJson); } catch (IllegalArgumentException e) { return "error: " + e.getMessage(); }
    // The confirm shows the deck's name and size (the bridge is reachable by page scripts and imported extensions too).
    String name = ""; int count = 0;
    try {
      org.json.JSONObject d = new org.json.JSONObject(deck); name = d.getString("name");
      for (String[] group : NeuronActivity.GROUPS) { org.json.JSONArray rows = d.getJSONArray(group[0]); for (int i = 0; i < rows.length(); i++) count += rows.getJSONObject(i).getInt("count"); }
    } catch (org.json.JSONException e) { return "error: " + NeuronActivity.UNREADABLE; }
    final String message = "Open Konami's Card Database and fill a new deck named \"" + name + "\" (" + count + " cards)?";
    final String[] answer = { "error: Could not open the Neuron screen." };
    final java.util.concurrent.CountDownLatch done = new java.util.concurrent.CountDownLatch(1);
    runOnUiThread(new Runnable() { public void run() {
      try {
        Uri page = Uri.parse(game.getUrl() == null ? "" : game.getUrl());
        if (NeuronActivity.open || neuronAsk != null || android.os.SystemClock.elapsedRealtime() - neuronAt < 3000) answer[0] = "error: The Neuron screen is already open.";
        else if (isFinishing() || !"https".equals(page.getScheme()) || !isDuelingBook(page)) answer[0] = "error: Could not open the Neuron screen.";
        else {
          // Never started silently: the player confirms natively first; Cancel only closes the dialog.
          neuronAsk = new android.app.AlertDialog.Builder(MainActivity.this).setTitle("Send this deck to Neuron").setMessage(message)
            .setPositiveButton("Continue", new android.content.DialogInterface.OnClickListener() {
              @Override public void onClick(android.content.DialogInterface dialog, int which) {
                if (NeuronActivity.open || isFinishing()) return;
                try { startActivity(new Intent(MainActivity.this, NeuronActivity.class).putExtra(NeuronActivity.EXTRA_DECK, deck)
                  .putExtra(NeuronActivity.EXTRA_DEADLINE, android.os.SystemClock.elapsedRealtime() + NeuronActivity.RUN_MS)); neuronAt = android.os.SystemClock.elapsedRealtime(); }
                catch (RuntimeException e) { Toast.makeText(MainActivity.this, "Could not open the Neuron screen.", Toast.LENGTH_LONG).show(); }
              }
            })
            .setNegativeButton("Cancel", null)
            .setOnDismissListener(new android.content.DialogInterface.OnDismissListener() {
              @Override public void onDismiss(android.content.DialogInterface dialog) { neuronAsk = null; immersive(); }
            }).create();
          neuronAsk.show();
          answer[0] = "ok";
        }
      } catch (RuntimeException e) { answer[0] = "error: Could not open the Neuron screen."; }
      finally { done.countDown(); }
    } });
    try { done.await(5, java.util.concurrent.TimeUnit.SECONDS); } catch (InterruptedException e) { Thread.currentThread().interrupt(); }
    return answer[0];
  }
  // When the last Neuron screen was started: a second call before it has opened is refused too.
  private long neuronAt = -10000;
  // The confirm before the Neuron screen, while it is shown (one at a time).
  private android.app.AlertDialog neuronAsk;

  /** The user's own Card Editor (com.mrock.cardeditor, an offline deck editor; not shipped): its launcher, or null when
   *  it is not installed. Card Editor's "Send to Spellspeed" comes back here as a shared ydke:// code (keepDeck). */
  static final String CARD_EDITOR = "com.mrock.cardeditor";
  Intent deckEditor() {
    try { return getPackageManager().getLaunchIntentForPackage(CARD_EDITOR); } catch (RuntimeException e) { return null; }
  }
  void openDeckEditor() {
    Intent open = deckEditor();
    if (open == null) return;
    hideSettings();
    try { startActivity(open); } catch (RuntimeException e) { Toast.makeText(this, "Could not open the deck editor.", Toast.LENGTH_LONG).show(); }
  }
  /** DuelingBook could not load (offline): a "Deck editor (offline)" button over the WebView's error page, only when Card
   *  Editor is installed. Hidden again when the next page starts. */
  private android.widget.Button offlineEditor;
  void offline(boolean failed) {
    if (!failed) { if (offlineEditor != null) offlineEditor.setVisibility(View.GONE); return; }
    if (deckEditor() == null) return;
    if (offlineEditor == null) {
      offlineEditor = new android.widget.Button(this);
      offlineEditor.setText("Deck editor (offline)");
      offlineEditor.setAllCaps(false);
      offlineEditor.setOnClickListener(new View.OnClickListener() { @Override public void onClick(View v) { openDeckEditor(); } });
      float dp = getResources().getDisplayMetrics().density;
      FrameLayout.LayoutParams at = new FrameLayout.LayoutParams(-2, -2, android.view.Gravity.BOTTOM | android.view.Gravity.CENTER_HORIZONTAL);
      at.bottomMargin = (int) (24 * dp);
      root.addView(offlineEditor, root.indexOfChild(game) + 1, at);
    }
    offlineEditor.setVisibility(View.VISIBLE);
  }

  /** Tells the settings window how an import went (its Extensions section, build-android-app.sh). */
  void extensionsMessage(final boolean ok, final String text) {
    runOnUiThread(new Runnable() { public void run() {
      if (settings != null) settings.evaluateJavascript("window.__dbetterExtensions&&window.__dbetterExtensions(" + ok + "," + org.json.JSONObject.quote(text) + ");", null);
    } });
  }

  void importExtension(final Uri uri) {
    new Thread(new Runnable() { public void run() {
      try (InputStream in = getContentResolver().openInputStream(uri)) {
        if (in == null) throw new IOException("Could not open the file.");
        ByteArrayOutputStream out = new ByteArrayOutputStream(); byte[] buffer = new byte[16384]; int n;
        while ((n = in.read(buffer)) > 0) { if (out.size() + n > Extensions.MAX_ZIP) throw new IOException("The file is too large. Choose an extension ZIP of " + (Extensions.MAX_ZIP >> 20) + " MiB or less."); out.write(buffer, 0, n); }
        org.json.JSONObject e = extensions.install(out.toByteArray());
        String version = e.optString("version");
        extensionsMessage(true, ("update".equals(e.optString("reason")) ? "Updated " : "Added ") + e.optString("name") + (version.isEmpty() ? "" : " " + version) + ". Reload DuelingBook to start it.");
      } catch (Exception e) {
        extensionsMessage(false, e instanceof org.json.JSONException ? "Its manifest.json could not be read: " + e.getMessage() : e.getMessage() == null ? "The import failed." : e.getMessage());
      }
    } }, "extension-import").start();
  }

  /** File pickers in pages (<input type="file">): an extension's image upload, DuelingBook's own Browse image. */
  class FileChrome extends WebChromeClient {
    @Override public boolean onShowFileChooser(WebView view, android.webkit.ValueCallback<Uri[]> callback, FileChooserParams params) {
      if (fileCallback != null) fileCallback.onReceiveValue(null);
      fileCallback = callback;
      try { startActivityForResult(params.createIntent(), PICK_FILE); return true; }
      catch (Exception e) { fileCallback = null; return false; }
    }
  }

  @Override protected void onActivityResult(int request, int result, Intent data) {
    super.onActivityResult(request, result, data);
    if (request == PICK_FILE) {
      // Only content:// documents a picker hands over, never file:// paths (which could point at the app's own files).
      Uri[] picked = WebChromeClient.FileChooserParams.parseResult(result, data);
      java.util.List<Uri> safe = new java.util.ArrayList<>();
      for (int i = 0; picked != null && i < picked.length; i++) {
        Uri u = picked[i]; String authority = u == null ? null : u.getAuthority();
        if (u != null && "content".equals(u.getScheme()) && authority != null && !authority.equals(getPackageName()) && !authority.startsWith(getPackageName() + ".")) safe.add(u);
      }
      if (fileCallback != null) fileCallback.onReceiveValue(safe.isEmpty() ? null : safe.toArray(new Uri[0]));
      fileCallback = null;
    } else if (request == SAVE_FILE) {
      final byte[] bytes = saveBytes; final String name = saveName; saveBytes = null;
      if (result == RESULT_OK && data != null && data.getData() != null && bytes != null) {
        try (java.io.OutputStream out = getContentResolver().openOutputStream(data.getData())) {
          if (out == null) throw new IOException("no stream");
          out.write(bytes);
          Toast.makeText(this, "Saved " + name, Toast.LENGTH_SHORT).show();
        } catch (IOException | RuntimeException e) { Toast.makeText(this, "Could not save " + name, Toast.LENGTH_LONG).show(); }
      }
    } else if (request == PICK_EXTENSION && result == RESULT_OK && data != null && data.getData() != null) importExtension(data.getData());
    immersive();
  }

  @SuppressLint("AddJavascriptInterface")
  void showSettings() {
    if (settings == null) {
      settings = makeWebView();
      settings.setBackgroundColor(Color.parseColor("#111b18"));
      settings.addJavascriptInterface(new SettingsBridge(), "DBETTERApp");
      settings.setWebViewClient(new WebViewClient() {
        @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) { return asset(request.getUrl()); }
        @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
          Uri url = request.getUrl();
          if (ASSET_ORIGIN.equals(url.getScheme() + "://" + url.getHost())) return false;
          try { startActivity(new Intent(Intent.ACTION_VIEW, url)); } catch (Exception ignored) { }
          return true;
        }
      });
      root.addView(settings, new FrameLayout.LayoutParams(-1, -1));
    }
    settings.loadUrl(ASSET_ORIGIN + "/dbetter/app-settings.html");
    settings.setVisibility(View.VISIBLE);
  }

  void hideSettings() {
    if (settings != null) { settings.setVisibility(View.GONE); settings.loadUrl("about:blank"); }
    pushSettings();
    immersive();
  }

  @Override public void onBackPressed() {
    if (settings != null && settings.getVisibility() == View.VISIBLE) { hideSettings(); return; }
    // The page first (phone QA 2026-12-02): Spellspeed's Customize panel, or its sub-page, closes on Back ("spellspeed-back",
    // appearance.js / screen-settings.js); only when nothing took it does Back go on as before.
    game.evaluateJavascript("(function(){try{var e=new Event('spellspeed-back',{cancelable:true});window.dispatchEvent(e);return e.defaultPrevented;}catch(x){return false;}})()", new android.webkit.ValueCallback<String>() {
      @Override public void onReceiveValue(String value) { if (!"true".equals(value)) pageBack(); }
    });
  }

  void pageBack() {
    // From a replay, a deck or any page but the main one, Back leads to DuelingBook's main page, as the ⌂ button does,
    // but never straight out of a duel (a Solo started from a deck page).
    String url = game.getUrl();
    if (url != null && url.matches("https://(?:www\\.)?duelingbook\\.com/[^?#].*")) {
      game.evaluateJavascript("!!(window.duel_active && window.duelist && !window.replay)", new android.webkit.ValueCallback<String>() {
        @Override public void onReceiveValue(String value) { if ("true".equals(value)) backTwice(); else game.loadUrl(HOME); }
      });
      return;
    }
    backTwice();
  }

  void backTwice() {
    long now = System.currentTimeMillis();
    if (now - backAt < 2000) { super.onBackPressed(); return; }
    backAt = now;
    Toast.makeText(this, "Press back again to leave DuelingBook", Toast.LENGTH_SHORT).show();
  }

  /** A DuelingBook link opened with or shared to DBETTER (user, 2026-10-28): a replay's address, another DuelingBook
   *  page (a deck, the front page ...), or null. */
  static String gameLink(Intent intent) {
    if (intent == null) return null;
    String text = null;
    if (Intent.ACTION_VIEW.equals(intent.getAction()) && intent.getData() != null) text = intent.getData().toString();
    else if (Intent.ACTION_SEND.equals(intent.getAction())) text = intent.getStringExtra(Intent.EXTRA_TEXT);
    if (text == null) return null;
    // A replay link keeps its replay notes (#n=…, Spellspeed's shared notes) when it is rebuilt.
    java.util.regex.Matcher match = java.util.regex.Pattern.compile("https?://(?:www\\.)?duelingbook\\.com/replay(?:\\.php)?/?\\?(?:[^\\s#]*&)?id=(\\d+(?:-\\d+)?)[^\\s#]*(#n=[A-Za-z0-9_~.%-]+)?").matcher(text);
    if (match.find()) return HOME + "replay?id=" + match.group(1) + (match.group(2) == null ? "" : match.group(2));
    match = java.util.regex.Pattern.compile("https://(?:www\\.)?duelingbook\\.com(?:[/?#][^\\s]*)?(?![\\w.:-])").matcher(text);
    return match.find() ? match.group() : null;
  }

  /** Card Editor's "Send to Spellspeed" (2026-11-23): a shared ydke:// deck code (main!extra!side!, base64 passcodes),
   *  with the deck's name as the subject. Only text that is not a DuelingBook link (gameLink comes first). */
  static final java.util.regex.Pattern YDKE = java.util.regex.Pattern.compile("ydke://([A-Za-z0-9+/=]*)!([A-Za-z0-9+/=]*)!([A-Za-z0-9+/=]*)!?");
  static String ydkeCode(Intent intent) {
    if (intent == null || !Intent.ACTION_SEND.equals(intent.getAction())) return null;
    String text = intent.getStringExtra(Intent.EXTRA_TEXT);
    if (text == null) return null;
    java.util.regex.Matcher match = YDKE.matcher(text);
    // DuelingBook reads main!extra!side! (its extractURLs wants the last "!").
    return match.find() ? "ydke://" + match.group(1) + "!" + match.group(2) + "!" + match.group(3) + "!" : null;
  }

  /** Keeps a shared deck until DuelingBook's Import has read its code (never dropped on the way): true if the intent
   *  carried one. A new one replaces a deck still waiting, and says so. */
  boolean keepDeck(Intent intent) {
    String code = ydkeCode(intent);
    if (code == null) return false;
    String name = intent.getStringExtra(Intent.EXTRA_SUBJECT), replaced;
    synchronized (this) {
      replaced = deckCode != null && !deckCode.equals(code) ? deckName : null;
      deckCode = code; deckName = name == null ? "" : name.trim(); deckId++;
    }
    if (replaced != null) Toast.makeText(this, "This deck replaces " + (replaced.isEmpty() ? "the deck" : "“" + replaced + "”") + " still waiting to be imported.", Toast.LENGTH_LONG).show();
    return true;
  }
  synchronized String pendingDeck() {
    if (deckCode == null) return "";
    try { return new org.json.JSONObject().put("id", deckId).put("code", deckCode).put("name", deckName).toString(); } catch (org.json.JSONException e) { return ""; }
  }
  synchronized void deckDone(int id) { if (id == deckId) { deckCode = null; deckName = null; } }

  /** The page takes the deck on DuelingBook's main page (it waits for the sign-in and the Deck Constructor there);
   *  from a replay or a deck page the app opens the main page first, asking before it leaves a duel. */
  void openDeck() {
    if (settings != null && settings.getVisibility() == View.VISIBLE) hideSettings();
    game.evaluateJavascript("window.__dbetterApp&&window.__dbetterApp.deck?window.__dbetterApp.deck():'none'", new android.webkit.ValueCallback<String>() {
      @Override public void onReceiveValue(String value) {
        if ("\"here\"".equals(value)) return;
        // The main page still loading: its loader takes the deck once it starts; reloading would only restart it.
        String url = game.getUrl();
        if ("\"none\"".equals(value) && url != null && url.matches("https://(?:www\\.)?duelingbook\\.com/?(?:[?#].*)?")) return;
        if (!"\"duel\"".equals(value)) { game.loadUrl(HOME); return; }
        new android.app.AlertDialog.Builder(MainActivity.this).setTitle("Leave the duel?")
          .setMessage("You are in a duel. Importing the deck leaves it.")
          .setPositiveButton("Import deck", new android.content.DialogInterface.OnClickListener() {
            @Override public void onClick(android.content.DialogInterface dialog, int which) { game.loadUrl(HOME); }
          })
          .setNegativeButton("Stay", new android.content.DialogInterface.OnClickListener() {
            @Override public void onClick(android.content.DialogInterface dialog, int which) {
              Toast.makeText(MainActivity.this, "The deck waits: it opens in the Deck Constructor from DuelingBook's main page (⌂).", Toast.LENGTH_LONG).show();
            }
          }).show();
      }
    });
  }

  @Override protected void onNewIntent(Intent intent) {
    super.onNewIntent(intent);
    setIntent(intent);
    final String link = gameLink(intent);
    if (link == null) {
      if (keepDeck(intent)) { openDeck(); return; }
      if (Intent.ACTION_SEND.equals(intent.getAction())) Toast.makeText(this, "Not a DuelingBook link", Toast.LENGTH_SHORT).show();
      return;
    }
    if (settings != null && settings.getVisibility() == View.VISIBLE) hideSettings();
    // Never leave a duel in progress without asking.
    // (No lambdas: the build compiles against android.jar, which has no LambdaMetafactory.)
    game.evaluateJavascript("!!(window.duel_active && window.duelist && !window.replay)", new android.webkit.ValueCallback<String>() {
      @Override public void onReceiveValue(String value) {
        if (!"true".equals(value)) { game.loadUrl(link); return; }
        new android.app.AlertDialog.Builder(MainActivity.this).setTitle("Leave the duel?")
          .setMessage("You are in a duel. Opening the link leaves it.")
          .setPositiveButton("Open link", new android.content.DialogInterface.OnClickListener() {
            @Override public void onClick(android.content.DialogInterface dialog, int which) { game.loadUrl(link); }
          })
          .setNegativeButton("Stay", null).show();
      }
    });
  }

  @Override public void onWindowFocusChanged(boolean focused) { super.onWindowFocusChanged(focused); if (focused) immersive(); }
  @Override protected void onSaveInstanceState(Bundle out) {
    super.onSaveInstanceState(out); game.saveState(out);
    synchronized (this) { if (deckCode != null) { out.putString("deckCode", deckCode); out.putString("deckName", deckName); out.putInt("deckId", deckId); } }
  }
  // While the page is connected, leaving the app starts KeepConnection (Android would otherwise cut the connection
  // about 5 s later); coming back stops it. Started here, while the app is still on screen: Android refuses a
  // foreground service started from the background.
  @Override protected void onPause() {
    super.onPause(); inFront = false; CookieManager.getInstance().flush();
    // WebView.onPause stopped the page's timers about 45 s later on the Xiaomi (2026-11-23), heartbeats included: skipped
    // while the connection is kept.
    if (connected) keepConnection(true); else game.onPause();
  }
  @Override protected void onDestroy() { keepConnection(false); KeepConnection.stop(this); super.onDestroy(); }
  // The service keeps the app process alive, but off screen the WebView waives its binding to its renderer process
  // (where DuelingBook's page runs), which then drops to a cached process: on the Xiaomi (2026-11-23) the page's timers
  // stopped about a minute after leaving, the heartbeats with them, and the connection was gone on return. While the
  // connection is kept, the renderer keeps its importance off screen too.
  void keepConnection(boolean keep) {
    if (keep == keeping) return;
    keeping = keep;
    if (keep) KeepConnection.start(this); else KeepConnection.stop(this);
    try { game.setRendererPriorityPolicy(WebView.RENDERER_PRIORITY_IMPORTANT, !keep); } catch (RuntimeException e) {}
    watch.removeCallbacks(watchdog);
    if (keep) { lastPing = android.os.SystemClock.elapsedRealtime(); watch.postDelayed(watchdog, 10000); }
  }
  @Override protected void onResume() {
    super.onResume(); inFront = true; keepConnection(false); game.onResume(); immersive();
    // Back from Open by default: say whether links now open here, and update the settings window.
    if (linksAsking) {
      linksAsking = false;
      Toast.makeText(this, linksState().equals("on") ? "DuelingBook links now open in Spellspeed" : "DuelingBook links still open in the browser. Spellspeed settings → DuelingBook links to change it.", Toast.LENGTH_LONG).show();
    }
    if (settings != null && settings.getVisibility() == View.VISIBLE) settings.evaluateJavascript("window.__dbetterLinks&&window.__dbetterLinks();", null);
  }

  /** Full screen: system bars hidden, a swipe from the edge shows them briefly. */
  @SuppressWarnings("deprecation")
  void immersive() {
    Window window = getWindow();
    // A swipe near an edge (dragging a hand card upwards, for example) shows the bars briefly.
    // Android normally lays a dark contrast scrim behind them, which looked like part of the
    // board flashing dark: keep the bars transparent and without that scrim.
    window.addFlags(WindowManager.LayoutParams.FLAG_DRAWS_SYSTEM_BAR_BACKGROUNDS);
    window.setStatusBarColor(Color.TRANSPARENT);
    window.setNavigationBarColor(Color.TRANSPARENT);
    if (Build.VERSION.SDK_INT >= 29) { window.setStatusBarContrastEnforced(false); window.setNavigationBarContrastEnforced(false); }
    if (Build.VERSION.SDK_INT >= 30) {
      window.setDecorFitsSystemWindows(false);
      WindowInsetsController controller = window.getInsetsController();
      if (controller != null) {
        controller.setSystemBarsBehavior(WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
        // Hiding bars that are already hidden still starts an insets change; only hide when shown.
        WindowInsets insets = window.getDecorView().getRootWindowInsets();
        if (insets == null || insets.isVisible(WindowInsets.Type.systemBars())) controller.hide(WindowInsets.Type.systemBars());
      }
    } else {
      window.getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY | View.SYSTEM_UI_FLAG_FULLSCREEN |
        View.SYSTEM_UI_FLAG_HIDE_NAVIGATION | View.SYSTEM_UI_FLAG_LAYOUT_STABLE | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION);
    }
  }
}
