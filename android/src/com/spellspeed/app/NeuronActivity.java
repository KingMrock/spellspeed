/* Spellspeed for Android, GPL-3.0-only. Export → Neuron (2026-12-01): Konami's Card Database in a WebView of its own.
 * Java port of Card Editor's NeuronActivity (docs/CONTRACTS.md, "Send to Neuron"). The player signs in on Konami's page
 * (the app never sees the password); NeuronFlow then opens My Deck, adds one new deck, opens its edit form and fills it
 * with neuron-fill.js; the player checks it and presses Konami's Save. The WebView has no JavaScript interface, loads
 * only https pages and resources of NeuronFlow.DOMAINS, and gets neuron-fill.js only on the Card Database's top page and
 * My Deck pages. Nothing runs on a timer but the 1 s pause before each automatic page load. The warning and the list of
 * cards Konami has no id for are shown by the deck builder before it calls DBETTERApp.openNeuron. */
package com.spellspeed.app;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.graphics.Color;
import android.graphics.drawable.GradientDrawable;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.util.Log;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.view.WindowInsets;
import android.webkit.CookieManager;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.LinearLayout;
import android.widget.TextView;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.Collections;
import java.util.HashMap;
import java.util.HashSet;
import java.util.Set;
import java.util.regex.Pattern;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

public class NeuronActivity extends Activity {
  static final String EXTRA_DECK = "deck";
  /** SystemClock.elapsedRealtime() at which the run ends: 15 minutes from the player's Continue. */
  static final String EXTRA_DEADLINE = "deadline";
  static final long RUN_MS = 15 * 60 * 1000;
  static final String ASSET = "dbetter/neuron-fill.js";
  private static final String TAG = "SpellspeedNeuron";
  private static final long PAUSE_MS = 1000;
  /** One Neuron screen at a time (DBETTERApp.openNeuron refuses a second). */
  static volatile boolean open;

  private WebView web;
  private TextView status, notice;
  private final Handler handler = new Handler(Looper.getMainLooper());
  private Runnable pendingLoad;
  private NeuronFlow flow;
  private String deck, asset = "";
  /** Bumped at each probe: an older probe result is dropped. */
  private int probeSeq;
  /** Bumped at each main-frame navigation: a delayed load or a probe answer from an earlier page is dropped. */
  private int navSeq;
  private long deadline;
  private final Set<String> loggedHosts = Collections.synchronizedSet(new HashSet<String>());

  // ---- The deck the page sends (DBETTERApp.openNeuron).

  /** Group key, rows My Deck's edit form has for it, its name in messages. */
  static final String[][] GROUPS = { { "monster", "65", "Monster" }, { "spell", "65", "Spell" }, { "trap", "65", "Trap" },
    { "extra", "20", "Extra Deck" }, { "side", "20", "Side Deck" } };
  private static final Pattern CID = Pattern.compile("[0-9]{1,9}");
  static final String UNREADABLE = "The deck could not be read.";

  /** The deck builder's { name, monster, spell, trap, extra, side: [{ cid, name, count }] } (other keys, such as missing,
   *  are ignored), checked as Card Editor's parseNeuronDeck: name 1–100 characters after trimming, the five arrays, cid
   *  1–9 digits (string or integer), card name 1–200 characters, count 1–3, a cid once per group, at most 65/65/65/20/20
   *  rows, at least one card. Returns the normalized JSON given to fill(), or throws with the reason to show. */
  static String normalize(String json) throws IllegalArgumentException {
    JSONObject root;
    try { root = new JSONObject(json == null ? "" : json); } catch (JSONException e) { throw new IllegalArgumentException(UNREADABLE); }
    Object rawName = root.opt("name");
    if (!(rawName instanceof String)) throw new IllegalArgumentException(UNREADABLE);
    String name = ((String) rawName).trim();
    if (name.isEmpty() || name.length() > 100) throw new IllegalArgumentException("The deck name must have 1 to 100 characters.");
    JSONObject out = new JSONObject();
    int cards = 0;
    try {
      out.put("name", name);
      for (String[] group : GROUPS) {
        JSONArray array = root.optJSONArray(group[0]);
        if (array == null) throw new IllegalArgumentException(UNREADABLE);
        int max = Integer.parseInt(group[1]);
        if (array.length() > max) throw new IllegalArgumentException("My Deck takes at most " + max + " different " + group[2] + " cards.");
        JSONArray rows = new JSONArray();
        Set<String> seen = new HashSet<>();
        for (int i = 0; i < array.length(); i++) {
          JSONObject row = array.optJSONObject(i);
          if (row == null) throw new IllegalArgumentException(UNREADABLE);
          Object c = row.opt("cid"), n = row.opt("name"), k = row.opt("count");
          String cid = c instanceof String ? (String) c : c instanceof Integer || c instanceof Long ? String.valueOf(c) : null;
          if (cid == null || !CID.matcher(cid).matches()) throw new IllegalArgumentException(UNREADABLE);
          String cardName = n instanceof String ? ((String) n).trim() : "";
          if (cardName.isEmpty() || cardName.length() > 200) throw new IllegalArgumentException(UNREADABLE);
          if (!(k instanceof Integer || k instanceof Long)) throw new IllegalArgumentException(UNREADABLE);
          long count = ((Number) k).longValue();
          if (count < 1 || count > 3) throw new IllegalArgumentException(cardName + ": My Deck takes 1 to 3 copies of a card.");
          if (!seen.add(cid)) throw new IllegalArgumentException(UNREADABLE);
          rows.put(new JSONObject().put("cid", cid).put("name", cardName).put("count", (int) count));
          cards += count;
        }
        out.put(group[0], rows);
      }
    } catch (JSONException e) { throw new IllegalArgumentException(UNREADABLE); }
    if (cards == 0) throw new IllegalArgumentException("None of these cards have a Konami card id.");
    return out.toString();
  }

  // ---- The screen.

  @SuppressLint("SetJavaScriptEnabled")
  @Override protected void onCreate(Bundle state) {
    super.onCreate(state);
    open = true;
    float dp = getResources().getDisplayMetrics().density;
    final LinearLayout root = new LinearLayout(this);
    root.setOrientation(LinearLayout.VERTICAL);
    root.setBackgroundColor(Color.parseColor("#0d1716"));
    // A plain bar at the top: the status, a second line for a blocked link, and Close.
    LinearLayout bar = new LinearLayout(this);
    bar.setOrientation(LinearLayout.HORIZONTAL);
    bar.setGravity(Gravity.CENTER_VERTICAL);
    bar.setBackgroundColor(Color.parseColor("#111b18"));
    bar.setPadding((int) (12 * dp), (int) (6 * dp), (int) (8 * dp), (int) (6 * dp));
    LinearLayout texts = new LinearLayout(this);
    texts.setOrientation(LinearLayout.VERTICAL);
    status = new TextView(this);
    status.setTextColor(Color.parseColor("#e6efec"));
    status.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14);
    notice = new TextView(this);
    notice.setTextColor(Color.parseColor("#a9bab5"));
    notice.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13);
    notice.setMaxLines(1);
    notice.setVisibility(View.GONE);
    texts.addView(status);
    texts.addView(notice);
    bar.addView(texts, new LinearLayout.LayoutParams(0, -2, 1f));
    TextView close = new TextView(this);
    close.setText("Close");
    close.setTextColor(Color.parseColor("#e6efec"));
    close.setTextSize(TypedValue.COMPLEX_UNIT_SP, 15);
    close.setGravity(Gravity.CENTER);
    close.setMinHeight((int) (40 * dp));
    close.setPadding((int) (14 * dp), 0, (int) (14 * dp), 0);
    GradientDrawable border = new GradientDrawable();
    border.setCornerRadius(8 * dp);
    border.setStroke(Math.max(1, (int) (1.5f * dp)), Color.parseColor("#e6efec"));
    close.setBackground(border);
    close.setClickable(true);
    close.setFocusable(true);
    close.setContentDescription("Close");
    close.setOnClickListener(new View.OnClickListener() { @Override public void onClick(View v) { cancelLoad(); finish(); } });
    LinearLayout.LayoutParams closeAt = new LinearLayout.LayoutParams(-2, -2);
    closeAt.leftMargin = (int) (8 * dp);
    bar.addView(close, closeAt);
    root.addView(bar, new LinearLayout.LayoutParams(-1, -2));

    web = new WebView(this);
    WebSettings s = web.getSettings();
    s.setJavaScriptEnabled(true);
    s.setDomStorageEnabled(true);
    s.setAllowFileAccess(false);
    s.setAllowContentAccess(false);
    s.setSupportMultipleWindows(false);
    s.setJavaScriptCanOpenWindowsAutomatically(false);
    s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
    web.setBackgroundColor(Color.WHITE);
    // No JavaScript interface on this WebView: Konami's pages reach nothing of the app.
    web.setWebViewClient(new KonamiClient());
    // Konami's own alert/confirm dialogs, if any, get the WebView's default ones; no new windows.
    web.setWebChromeClient(new WebChromeClient());
    root.addView(web, new LinearLayout.LayoutParams(-1, 0, 1f));
    setContentView(root);
    // Edge to edge (always from Android 15 with target SDK 35): keep the bar and the page off the system bars and the
    // keyboard (the sign-in form).
    if (Build.VERSION.SDK_INT >= 30) {
      getWindow().setDecorFitsSystemWindows(false);
      root.setOnApplyWindowInsetsListener(new View.OnApplyWindowInsetsListener() {
        @Override public WindowInsets onApplyWindowInsets(View v, WindowInsets insets) {
          android.graphics.Insets i = insets.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.ime() | WindowInsets.Type.displayCutout());
          v.setPadding(i.left, i.top, i.right, i.bottom);
          return WindowInsets.CONSUMED;
        }
      });
    }
    CookieManager.getInstance().setAcceptCookie(true);
    CookieManager.getInstance().setAcceptThirdPartyCookies(web, false);

    // Recreated after Android stopped the app: the steps are not run again (they could add a second deck).
    if (state != null) { show(NeuronFlow.PREFIX + "this screen was restarted. Close it and send the deck again."); return; }
    asset = readAsset(ASSET);
    try { deck = normalize(getIntent().getStringExtra(EXTRA_DECK)); }
    catch (IllegalArgumentException e) { deck = null; }
    if (asset.isEmpty() || deck == null) { show(NeuronFlow.PREFIX + "the deck could not be read. Nothing was sent."); return; }
    long now = android.os.SystemClock.elapsedRealtime();
    deadline = getIntent().getLongExtra(EXTRA_DEADLINE, 0);
    if (deadline <= 0 || deadline > now + RUN_MS) deadline = now + RUN_MS;
    flow = new NeuronFlow();
    // At the deadline the run ends even if nothing happens on the page, and the deck is dropped.
    handler.postDelayed(new Runnable() { public void run() { expired(); } }, Math.max(0, deadline - now));
    act(flow.start());
  }

  /** The 15 minutes are over: true (and the run ended, the deck dropped) when they are. */
  private boolean expired() {
    if (android.os.SystemClock.elapsedRealtime() < deadline || flow == null) return false;
    flow.fail(NeuronFlow.EXPIRED);
    deck = null;
    render();
    return true;
  }

  String readAsset(String path) {
    try (InputStream in = getAssets().open(path)) {
      ByteArrayOutputStream out = new ByteArrayOutputStream(); byte[] buffer = new byte[8192]; int n;
      while ((n = in.read(buffer)) > 0) out.write(buffer, 0, n);
      return out.toString(StandardCharsets.UTF_8.name());
    } catch (IOException e) { return ""; }
  }

  private void show(String text) { status.setText(text); }

  private void blocked() {
    notice.setText(NeuronFlow.BLOCKED);
    notice.setVisibility(View.VISIBLE);
  }

  private static WebResourceResponse forbidden() {
    return new WebResourceResponse("text/plain", "utf-8", 403, "Forbidden", new HashMap<String, String>(), new java.io.ByteArrayInputStream(new byte[0]));
  }

  class KonamiClient extends WebViewClient {
    // Links and redirects: Konami's https pages only.
    @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
      Uri url = request.getUrl();
      if (NeuronFlow.isNeuronRequest(url.getScheme(), url.getHost())) return false;
      if (request.isForMainFrame()) blocked();
      return true;
    }
    // Every request (form posts and loadUrl included): anything but https on a Konami host gets an empty 403 and one log
    // line per host (never a path or a query). data: and blob: never reach the network.
    @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
      Uri url = request.getUrl();
      String scheme = url.getScheme() == null ? null : url.getScheme().toLowerCase(java.util.Locale.ROOT);
      if ("data".equals(scheme) || "blob".equals(scheme) || NeuronFlow.isNeuronRequest(url.getScheme(), url.getHost())) return null;
      String key = url.getHost() != null ? url.getHost().toLowerCase(java.util.Locale.ROOT) : "(" + (scheme == null ? "no scheme" : scheme) + ")";
      if (loggedHosts.add(key)) Log.i(TAG, "blocked " + key);
      if (request.isForMainFrame()) runOnUiThread(new Runnable() { public void run() { blocked(); } });
      return forbidden();
    }
    // Any main-frame navigation cancels the load waiting for its pause (it belonged to the page left).
    @Override public void onPageStarted(WebView view, String url, android.graphics.Bitmap favicon) { navSeq++; cancelLoad(); }
    @Override public void onPageFinished(WebView view, String url) { onPage(url); }
    @Override public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
      if (!request.isForMainFrame() || flow == null) return;
      flow.onLoadError();
      render();
    }
  }

  /** A main-frame page finished: probe it when the steps want this page (the top page and My Deck pages only). */
  private void onPage(final String url) {
    final NeuronFlow f = flow;
    if (f == null || url == null) return;
    // A page the steps did not lead to ends the run (the sign-in excepted).
    if (!f.finished()) { f.onPageFinished(url); render(); }
    if (!f.wantsProbe(url) || !url.equals(web.getUrl())) return;
    final int seq = ++probeSeq, nav = navSeq;
    web.evaluateJavascript(NeuronFlow.script(asset, url, null, null), new ValueCallback<String>() {
      @Override public void onReceiveValue(String result) {
        if (isDestroyed() || seq != probeSeq || nav != navSeq || !url.equals(web.getUrl())) return;
        act(f.onProbe(url, parseProbe(result)));
      }
    });
  }

  private void act(final NeuronFlow.Action action) {
    final NeuronFlow f = flow;
    if (f == null) return;
    if ("load".equals(action.kind)) {
      cancelLoad();
      // Bound to the page it was decided on: dropped if the player left it meanwhile (onPageStarted also cancels it).
      final NeuronFlow.Step step = f.step;
      final int nav = navSeq;
      final String origin = web.getUrl();
      Runnable load = new Runnable() { public void run() {
        pendingLoad = null;
        if (isDestroyed() || isFinishing() || f.step != step || nav != navSeq) return;
        String from = web.getUrl();
        if (origin == null ? from != null : !origin.equals(from)) return;
        if (expired()) return;
        // Sent with the page it came from as Referer, as when a person follows the link.
        if (NeuronFlow.isNeuronUrl(from)) web.loadUrl(action.value, Collections.singletonMap("Referer", from));
        else web.loadUrl(action.value);
      } };
      pendingLoad = load;
      handler.postDelayed(load, PAUSE_MS);
    } else if ("fill".equals(action.kind)) {
      // evaluateJavascript runs in the page shown now: check it is still this deck's edit form.
      // The page's own location is checked again inside the same evaluation (NeuronFlow.script).
      String shown = web.getUrl();
      if (expired()) return;
      if (deck == null || !NeuronFlow.isFormPage(shown) || !action.value.equals(NeuronFlow.editDno(shown))) f.unexpected();
      else web.evaluateJavascript(NeuronFlow.script(asset, shown, deck, action.value), new ValueCallback<String>() {
        @Override public void onReceiveValue(String result) {
          if (isDestroyed()) return;
          String[] answer = parseFill(result);
          f.onFillResult(answer[0] != null, answer[1]);
          render();
        }
      });
    }
    render();
  }

  private void render() {
    if (flow == null) return;
    show(flow.status);
    // Ended: nothing more is loaded, and the deck is not kept.
    if (flow.finished()) { cancelLoad(); deck = null; }
  }

  private void cancelLoad() {
    if (pendingLoad != null) handler.removeCallbacks(pendingLoad);
    pendingLoad = null;
  }

  /** The JSON evaluateJavascript hands back for probe(), or null when it is anything else. */
  static NeuronFlow.Probe parseProbe(String result) {
    try {
      Object value = new org.json.JSONTokener(result == null ? "" : result).nextValue();
      if (!(value instanceof JSONObject)) return null;
      JSONObject o = (JSONObject) value;
      Object page = o.opt("page"), english = o.opt("english"), signedIn = o.opt("signedIn"), next = o.opt("next"), top = o.opt("top");
      if (!(page instanceof String) || !Pattern.matches("home|list|added|edit|view|other", (String) page)) return null;
      if (!(english instanceof Boolean)) return null;
      if (signedIn != null && signedIn != JSONObject.NULL && !(signedIn instanceof Boolean)) return null;
      if (next != null && next != JSONObject.NULL && !(next instanceof String)) return null;
      long highest = top instanceof Number && ((Number) top).doubleValue() >= 0 && ((Number) top).doubleValue() == Math.floor(((Number) top).doubleValue()) ? ((Number) top).longValue() : -1;
      return new NeuronFlow.Probe((String) page, (Boolean) english, signedIn instanceof Boolean ? (Boolean) signedIn : null, next instanceof String ? (String) next : null, highest);
    } catch (JSONException e) { return null; }
  }

  /** fill()'s answer: { "ok", null } when it filled the form, { null, reason } when it refused (reason null: no
   *  readable answer). */
  static String[] parseFill(String result) {
    try {
      Object value = new org.json.JSONTokener(result == null ? "" : result).nextValue();
      if (!(value instanceof JSONObject)) return new String[] { null, null };
      JSONObject o = (JSONObject) value;
      Object ok = o.opt("ok");
      if (Boolean.TRUE.equals(ok)) return new String[] { "ok", null };
      Object reason = o.opt("reason");
      if (Boolean.FALSE.equals(ok) && reason instanceof String) {
        String r = ((String) reason).trim();
        return new String[] { null, r.length() > 300 ? r.substring(0, 300) : r };
      }
    } catch (JSONException e) { }
    return new String[] { null, null };
  }

  // Back (gesture or button) closes the screen; it never walks the WebView's history.
  @Override public void onBackPressed() { cancelLoad(); finish(); }

  @Override protected void onPause() {
    super.onPause(); CookieManager.getInstance().flush();
    // Closed: a new Export may open the next screen at once (onDestroy can come seconds later).
    if (isFinishing()) open = false;
  }

  @Override protected void onDestroy() {
    cancelLoad();
    handler.removeCallbacksAndMessages(null);
    open = false;
    web.destroy();
    super.onDestroy();
  }
}
