/* Spellspeed for Android, GPL-3.0-only. Export → Neuron: the steps of NeuronActivity, with no Android types, so a plain
 * JVM runs them (tests/lite/android-neuron.test.cjs). Ported from Card Editor's Neuron.kt (docs/CONTRACTS.md, "Send to
 * Neuron"): the same hosts, pages and steps, forward only and one shot. */
package com.spellspeed.app;

import java.io.UnsupportedEncodingException;
import java.net.URLDecoder;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

final class NeuronFlow {
  static final String TOP_URL = "https://www.db.yugioh-card.com/yugiohdb/?request_locale=en";
  static final String DB_HOST = "www.db.yugioh-card.com";
  static final String FORM_PATH = "/yugiohdb/member_deck.action";
  /** The hosts the Neuron screen may load from: these domains and their subdomains, https only. */
  static final String[] DOMAINS = { "db.yugioh-card.com", "yugioh-card.com", "konami.net", "konami.com" };
  /** The global the bundled neuron-fill.js defines. Read once, right after the file runs, in the same evaluation. */
  static final String API = "CardEditorNeuron";

  // Status texts (the shared copy, 2026-12-01). Failure reasons follow "Spellspeed: ".
  static final String OPENING = "Spellspeed: opening My Deck…";
  static final String SIGN_IN = "Spellspeed: sign in, and the deck will be filled in.";
  static final String FILLED = "Spellspeed: deck filled. Check it, then press Save.";
  static final String PREFIX = "Spellspeed: ";
  static final String LOAD_ERROR = "Couldn't load Konami's page. Nothing was filled.";
  static final String FILL_BROKE = "Konami's form could not be filled in.";
  static final String LEFT_DECK = "An empty new deck may be left in My Deck.";
  static final String BLOCKED = "Spellspeed only opens Konami's pages here.";
  static final String EXPIRED = "The 15 minutes for this deck are over. Nothing was filled.";

  enum Step { START, SIGN_IN, LIST, ADD, EDIT, FILLED, DONE, FAILED }

  /** What probe() saw: page = home, list, added, edit, view or other; signedIn null when the page has no My Deck link. */
  static final class Probe {
    final String page, next; final boolean english; final Boolean signedIn; final long top;
    Probe(String page, boolean english, Boolean signedIn, String next) { this(page, english, signedIn, next, -1); }
    /** top: on My Deck the highest deck number (0 with none), after adding the number of the deck next opened; -1 unknown. */
    Probe(String page, boolean english, Boolean signedIn, String next, long top) { this.page = page; this.english = english; this.signedIn = signedIn; this.next = next; this.top = top; }
  }

  /** LOAD url (after the 1 s pause), FILL the edit form of deck dno, or WAIT. */
  static final class Action {
    static final Action WAIT = new Action("wait", null);
    final String kind, value;
    private Action(String kind, String value) { this.kind = kind; this.value = value; }
    static Action load(String url) { return new Action("load", url); }
    static Action fill(String dno) { return new Action("fill", dno); }
    @Override public String toString() { return value == null ? kind : kind + " " + value; }
  }

  // ---- Hosts and pages.

  private static final Pattern HOST_CHARS = Pattern.compile("[a-z0-9.-]+");
  private static final Pattern URL_PARTS = Pattern.compile("^([A-Za-z][A-Za-z0-9+.-]*)://([^/?#]*)([^?#]*)(?:\\?([^#]*))?(?:#.*)?$");

  /** A parsed host (no userinfo or port) on one of DOMAINS or a subdomain. Case-insensitive. */
  static boolean isNeuronHost(String host) {
    if (host == null) return false;
    String h = host.toLowerCase(java.util.Locale.ROOT);
    if (!HOST_CHARS.matcher(h).matches() || h.startsWith(".") || h.contains("..")) return false;
    for (String d : DOMAINS) if (h.equals(d) || h.endsWith("." + d)) return true;
    return false;
  }

  /** https on a Neuron host; takes the parsed parts (android.net.Uri's). */
  static boolean isNeuronRequest(String scheme, String host) { return "https".equalsIgnoreCase(scheme) && isNeuronHost(host); }

  /** scheme (lower case), authority, path, query (or null) of an absolute URL; null when it is not one. No decoding. */
  private static String[] parts(String url) {
    if (url == null) return null;
    Matcher m = URL_PARTS.matcher(url);
    if (!m.matches()) return null;
    return new String[] { m.group(1).toLowerCase(java.util.Locale.ROOT), m.group(2), m.group(3), m.group(4) };
  }

  /** The host of an authority: after the last @, before a port; null for IPv6 literals or nothing. */
  private static String hostOf(String authority) {
    String hostPort = authority.substring(authority.lastIndexOf('@') + 1);
    if (hostPort.startsWith("[")) return null;
    int colon = hostPort.indexOf(':');
    String host = colon < 0 ? hostPort : hostPort.substring(0, colon);
    return host.isEmpty() ? null : host;
  }

  static boolean isNeuronUrl(String url) {
    String[] p = parts(url);
    return p != null && isNeuronRequest(p[0], hostOf(p[1]));
  }

  /** Exactly https://www.db.yugioh-card.com + one of paths (no userinfo, no port). */
  private static boolean isDbPage(String url, String... paths) {
    String[] p = parts(url);
    if (p == null || !"https".equals(p[0]) || !DB_HOST.equals(p[1].toLowerCase(java.util.Locale.ROOT))) return false;
    for (String path : paths) if (path.equals(p[2])) return true;
    return false;
  }

  /** A My Deck page (member_deck.action, any query). */
  static boolean isFormPage(String url) { return isDbPage(url, FORM_PATH); }
  /** The Card Database top page. */
  static boolean isTopPage(String url) { return isDbPage(url, "/yugiohdb/", "/yugiohdb/index.action"); }
  /** The pages that get neuron-fill.js: the top page and My Deck pages, nothing else. */
  static boolean isProbePage(String url) { return isFormPage(url) || isTopPage(url); }

  /** The first non-empty dno query value (percent-decoded), or null. */
  static String editDno(String url) { return param(url, "dno"); }

  /** The first key query value (percent-decoded) of a My Deck page's URL, or null (absent, empty or not a My Deck page). */
  static String param(String url, String key) {
    String[] p = isFormPage(url) ? parts(url) : null;
    if (p == null || p[3] == null) return null;
    for (String pair : p[3].split("&", -1)) {
      int eq = pair.indexOf('=');
      if (eq < 0 || !key.equals(pair.substring(0, eq))) continue;
      try {
        String value = URLDecoder.decode(pair.substring(eq + 1), "UTF-8");
        return value.isEmpty() ? null : value;
      } catch (UnsupportedEncodingException | IllegalArgumentException e) { return null; }
    }
    return null;
  }

  // ---- The injected script.

  /** One evaluation in the shown page: any earlier CardEditorNeuron removed, the bundled neuron-fill.js, then its object
   *  taken at once into a closure (a page script never gets the deck or answers for the filler), the page's own location
   *  checked (still href; for the fill, also this deck's edit form), then probe() when deckJson is null, else
   *  fill(<deckJson as a JSON literal>). Its value is the call's result, or null when anything does not match or throws.
   *  deckJson is the activity's normalized deck (org.json). */
  static String script(String asset, String href, String deckJson, String dno) {
    String where = "location.href === " + quote(href);
    if (deckJson != null) where += " && location.origin === 'https://" + DB_HOST + "' && location.pathname === '" + FORM_PATH
      + "' && new URLSearchParams(location.search).get('ope') === '2' && new URLSearchParams(location.search).get('dno') === " + quote(dno);
    String call = deckJson == null ? "n.probe()" : "n.fill(" + deckJson.replace("\u2028", "\\u2028").replace("\u2029", "\\u2029") + ")";
    return "(function () { try { delete window." + API + "; } catch (e) {} })();\n" + asset
      + "\n;(function (n) { try { if (!n || typeof n.probe !== 'function' || typeof n.fill !== 'function' || !(" + where + ")) return null; return "
      + call + "; } catch (e) { return null; } })(window." + API + ");";
  }

  /** A JavaScript string literal (JSON rules, plus U+2028/U+2029 and <). */
  static String quote(String text) {
    if (text == null) return "null";
    StringBuilder out = new StringBuilder("\"");
    for (int i = 0; i < text.length(); i++) {
      char c = text.charAt(i);
      if (c == '"' || c == '\\') out.append('\\').append(c);
      else if (c < 0x20 || c == '\u2028' || c == '\u2029' || c == '<') out.append(String.format("\\u%04x", (int) c));
      else out.append(c);
    }
    return out.append('"').toString();
  }

  // ---- The steps.

  Step step = Step.START;
  String status = OPENING;
  /** The add-deck link was loaded: a new deck exists in My Deck from here on. Never reset. */
  boolean deckCreated;
  private boolean started;
  private String dno;
  private long top = -1;
  /** The account of the My Deck links (cgid): every later link and page must carry the same. */
  private String cgid;
  /** The page the last action came from: a second onPageFinished of it is ignored. */
  private String actedOn;

  boolean finished() { return step == Step.DONE || step == Step.FAILED; }

  /** The first load, once. */
  Action start() {
    if (started || step != Step.START) return Action.WAIT;
    started = true;
    return Action.load(TOP_URL);
  }

  boolean wantsProbe(String url) {
    return (step == Step.START || step == Step.SIGN_IN || step == Step.LIST || step == Step.ADD || step == Step.EDIT)
      && isProbePage(url) && !url.equals(actedOn);
  }

  /** Every main-frame page that finished loading while the steps run. Once started, a page that is neither the sign-in
   *  (any Konami page while waiting for it), the page the last step came from, nor the page the current step opened ends
   *  the run. */
  void onPageFinished(String url) {
    if (url == null || url.equals(actedOn)) return;
    boolean expected;
    switch (step) {
      case START: expected = isTopPage(url); break;
      case LIST: expected = "4".equals(param(url, "ope")) && sameAccount(url); break;
      case ADD: expected = "6".equals(param(url, "ope")) && sameAccount(url); break;
      case EDIT: expected = "2".equals(param(url, "ope")) && dno != null && dno.equals(editDno(url)) && sameAccount(url); break;
      default: return; // SIGN_IN: Konami's sign-in pages; FILLED, DONE, FAILED: the player's own pages
    }
    if (!expected) unexpected();
  }

  private boolean sameAccount(String url) { String id = param(url, "cgid"); return cgid == null || id == null || cgid.equals(id); }

  // The links each step may open, checked before the page is opened (as neuron-drive.js does). The add-deck link ("Add a
  // Deck", seen on the desktop site 2026-12-01) is ope=6 with the account (cgid), a one-time token (ytkn) and a dno that is
  // not the new deck's (1 with decks 12-106).
  static boolean listLink(String next) { return "4".equals(param(next, "ope")) && param(next, "cgid") != null; }
  static boolean addLink(String next, String cgid) {
    String dno = param(next, "dno");
    return cgid != null && cgid.equals(param(next, "cgid")) && "6".equals(param(next, "ope")) && dno != null && dno.matches("[0-9]{1,6}");
  }
  static boolean editLink(String next, String cgid) {
    return "2".equals(param(next, "ope")) && param(next, "dno") != null && (cgid == null || cgid.equals(param(next, "cgid")));
  }

  Action onProbe(String url, Probe probe) {
    if (!wantsProbe(url)) return Action.WAIT;
    if (probe == null) return unexpected();
    boolean signedIn = Boolean.TRUE.equals(probe.signedIn);
    switch (step) {
      case START:
        if (!"home".equals(probe.page) || !probe.english || probe.signedIn == null) return unexpected();
        if (signedIn) return toList(url, probe);
        step = Step.SIGN_IN; status = SIGN_IN; return Action.WAIT;
      case SIGN_IN:
        if (!signedIn) return Action.WAIT;
        if ("home".equals(probe.page)) return probe.english ? toList(url, probe) : unexpected();
        if ("list".equals(probe.page)) return probe.english ? toAdd(url, probe) : unexpected();
        return Action.WAIT;
      case LIST:
        return "list".equals(probe.page) && probe.english ? toAdd(url, probe) : unexpected();
      case ADD: {
        String next = isFormPage(probe.next) ? probe.next : null, d = editDno(next);
        // Only a deck numbered above every deck My Deck showed before adding: the one just added.
        if (!"added".equals(probe.page) || !probe.english || next == null || d == null || !editLink(next, cgid) || top < 0 || !d.matches("[0-9]{1,9}") || Long.parseLong(d) <= top) return unexpected();
        dno = d; actedOn = url; step = Step.EDIT; status = OPENING;
        return Action.load(next);
      }
      case EDIT:
        if (!"edit".equals(probe.page) || !probe.english || dno == null || !dno.equals(editDno(url)) || !sameAccount(url)) return unexpected();
        actedOn = url; step = Step.FILLED; status = OPENING;
        return Action.fill(dno);
      default:
        return Action.WAIT;
    }
  }

  private Action toList(String url, Probe probe) {
    if (!listLink(probe.next)) return unexpected();
    cgid = param(probe.next, "cgid");
    actedOn = url; step = Step.LIST; status = OPENING;
    return Action.load(probe.next);
  }

  private Action toAdd(String url, Probe probe) {
    // The account is the one of the My Deck list shown; never a second deck.
    String id = cgid != null ? cgid : param(url, "cgid");
    if (deckCreated || !addLink(probe.next, id) || !sameAccount(url)) return unexpected();
    // The highest deck number on My Deck before adding: the new deck's is above it.
    if (probe.top < 0) return unexpected();
    cgid = id;
    top = probe.top;
    deckCreated = true;
    actedOn = url; step = Step.ADD; status = OPENING;
    return Action.load(probe.next);
  }

  /** The deck being filled: the fill may run only on this deck's edit form. */
  String dno() { return dno; }

  /** The page or the probe is not the one the step expects. */
  Action unexpected() {
    if (!finished()) fail("Konami's page is not the expected one (" + stepName() + "). Nothing was filled.");
    return Action.WAIT;
  }

  /** A main-frame load error. */
  void onLoadError() { if (!finished()) fail(LOAD_ERROR); }

  /** fill()'s answer: ok, or the reason it refused (null: no readable answer). */
  void onFillResult(boolean ok, String reason) {
    if (step != Step.FILLED) return;
    if (!ok) { fail(reason == null || reason.trim().isEmpty() ? FILL_BROKE : reason.trim()); return; }
    step = Step.DONE; status = FILLED;
  }

  /** Stops here, for good: no retry. */
  void fail(String reason) {
    if (finished()) return;
    step = Step.FAILED;
    status = PREFIX + (deckCreated ? reason + " " + LEFT_DECK : reason);
  }

  private String stepName() {
    switch (step) {
      case START: return "start";
      case SIGN_IN: return "sign-in";
      case LIST: return "My Deck";
      case ADD: return "new deck";
      default: return "deck form";
    }
  }
}
