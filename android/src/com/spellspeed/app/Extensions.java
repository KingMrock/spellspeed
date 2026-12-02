/* Spellspeed for Android, GPL-3.0-only. Third-party browser extensions the player imports from a .zip (user,
 * 2026-11-23: open imports; what an extension does is the player's responsibility). Only their DuelingBook content
 * scripts and background script run, inside the DuelingBook page, with ext-host.js standing in for the chrome.* API.
 * Files live in files/extensions/<id>/ and are served from https://appassets.androidplatform.net/ext/<id>/. */
package com.spellspeed.app;

import android.content.Context;
import android.content.SharedPreferences;
import android.net.Uri;
import android.util.Base64;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Iterator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

final class Extensions {
  static final String BASE = "https://appassets.androidplatform.net/ext/";
  // Kept modest: the zip, and each unpacked file, are held in memory while importing.
  static final int MAX_ZIP = 20 << 20, MAX_FILES = 3000, MAX_TOTAL = 50 << 20, MAX_RESPONSE = 25 << 20;
  // Background scripts get onStartup once per app start, like once per browser start.
  private static final java.util.Set<String> STARTED = new java.util.HashSet<>();
  // Permissions the app provides (in part); the others are listed as not available.
  static final String[] KNOWN = { "storage", "unlimitedStorage", "activeTab", "tabs" };
  private final SharedPreferences index, storage;
  private final File dir;

  Extensions(Context context) {
    index = context.getSharedPreferences("extensions", Context.MODE_PRIVATE);
    storage = context.getSharedPreferences("extensions-storage", Context.MODE_PRIVATE);
    dir = new File(context.getFilesDir(), "extensions");
  }

  synchronized JSONArray list() {
    try { return new JSONArray(index.getString("index", "[]")); } catch (JSONException e) { return new JSONArray(); }
  }
  private void save(JSONArray list) { index.edit().putString("index", list.toString()).commit(); }
  private JSONObject entry(JSONArray list, String id) {
    for (int i = 0; i < list.length(); i++) { JSONObject e = list.optJSONObject(i); if (e != null && id.equals(e.optString("id"))) return e; }
    return null;
  }

  synchronized void setEnabled(String id, boolean on) {
    JSONArray list = list(); JSONObject e = entry(list, id);
    if (e == null) return;
    try { e.put("enabled", on); } catch (JSONException ignored) { }
    save(list);
  }

  /** An installed, switched-on extension: the only ones whose files, storage and fetch the page may use. */
  synchronized boolean enabled(String id) {
    JSONObject e = id == null ? null : entry(list(), id);
    return e != null && e.optBoolean("enabled", true);
  }

  synchronized void remove(String id) {
    if (id == null || !id.matches("[a-z0-9-]+") || entry(list(), id) == null) return;
    JSONArray list = list(), kept = new JSONArray();
    for (int i = 0; i < list.length(); i++) { JSONObject e = list.optJSONObject(i); if (e != null && !id.equals(e.optString("id"))) kept.put(e); }
    save(kept);
    delete(new File(dir, id));
    SharedPreferences.Editor edit = storage.edit();
    for (String key : storage.getAll().keySet()) if (key.startsWith(id + "|")) edit.remove(key);
    edit.commit();
  }

  /** Imports a .zip (or a .crx, which is a zip after a header). Throws with a message for the player. */
  synchronized JSONObject install(byte[] data) throws IOException, JSONException {
    int start = -1;
    for (int i = 0; i + 3 < data.length; i++) if (data[i] == 'P' && data[i + 1] == 'K' && data[i + 2] == 3 && data[i + 3] == 4) { start = i; break; }
    if (start < 0) throw new IOException("This file is not a .zip.");
    Map<String, byte[]> files = new LinkedHashMap<>();
    long total = 0;
    try (ZipInputStream zip = new ZipInputStream(new ByteArrayInputStream(data, start, data.length - start))) {
      ZipEntry item;
      while ((item = zip.getNextEntry()) != null) {
        String name = item.getName().replace('\\', '/');
        if (item.isDirectory() || name.endsWith("/")) continue;
        if (name.startsWith("__MACOSX/") || name.contains("/._") || name.startsWith("._")) continue;
        if (name.startsWith("/") || name.contains(":") || ("/" + name + "/").contains("/../")) throw new IOException("The zip has an unsafe file name: " + name);
        if (files.size() >= MAX_FILES) throw new IOException("The zip has too many files.");
        ByteArrayOutputStream out = new ByteArrayOutputStream(); byte[] buffer = new byte[16384]; int n;
        while ((n = zip.read(buffer)) > 0) { total += n; if (total > MAX_TOTAL) throw new IOException("The zip is too large once unpacked."); out.write(buffer, 0, n); }
        files.put(name, out.toByteArray());
      }
    }
    // The extension's folder: where its manifest.json is, at the top or in one folder (a zipped folder).
    String root = null;
    for (String name : files.keySet())
      if ((name.equals("manifest.json") || name.endsWith("/manifest.json")) && (root == null || name.length() - 13 < root.length())) root = name.substring(0, name.length() - 13);
    if (root == null) throw new IOException("No manifest.json in this zip: it is not a browser extension.");
    JSONObject manifest = new JSONObject(text(files.get(root + "manifest.json")));
    JSONObject messages = messages(files, root, manifest);
    String name = message(manifest.optString("name", "Extension"), messages).trim();
    if (name.isEmpty()) name = "Extension";
    JSONArray scripts = manifest.optJSONArray("content_scripts");
    // Kept only with a content script for a duelingbook.com host (any page there).
    boolean here = false;
    for (int i = 0; scripts != null && i < scripts.length() && !here; i++) {
      JSONArray matches = scripts.optJSONObject(i) == null ? null : scripts.optJSONObject(i).optJSONArray("matches");
      for (int j = 0; matches != null && j < matches.length() && !here; j++) {
        String p = matches.optString(j);
        Matcher hostPart = Pattern.compile("^(?:\\*|https?)://([^/]+)/").matcher(p);
        if (p.equals("<all_urls>")) here = true;
        else if (hostPart.find()) { String h = hostPart.group(1); here = h.equals("*") || h.endsWith("duelingbook.com"); }
      }
    }
    if (!here) throw new IOException("“" + name + "” does not run on DuelingBook pages (no content script for duelingbook.com).");
    String id = name.toLowerCase(Locale.ROOT).replaceAll("[^a-z0-9]+", "-").replaceAll("^-+|-+$", "");
    if (id.length() > 40) id = id.substring(0, 40);
    if (id.isEmpty() || id.startsWith("__")) id = "extension";

    File fresh = new File(dir, id + ".new"), target = new File(dir, id);
    delete(fresh);
    if (!fresh.mkdirs()) throw new IOException("Could not save the extension.");
    String top = fresh.getCanonicalPath() + File.separator;
    for (Map.Entry<String, byte[]> file : files.entrySet()) {
      if (!file.getKey().startsWith(root)) continue;
      File out = new File(fresh, file.getKey().substring(root.length()));
      if (!out.getCanonicalPath().startsWith(top)) throw new IOException("The zip has an unsafe file name: " + file.getKey());
      out.getParentFile().mkdirs();
      try (OutputStream stream = new FileOutputStream(out)) { stream.write(file.getValue()); }
    }
    delete(target);
    if (!fresh.renameTo(target)) throw new IOException("Could not save the extension.");

    JSONArray list = list(); JSONObject old = entry(list, id);
    JSONObject e = new JSONObject();
    e.put("id", id).put("name", name).put("version", manifest.optString("version", ""))
      .put("description", message(manifest.optString("description", ""), messages))
      .put("enabled", old == null || old.optBoolean("enabled", true)).put("missing", unsupported(manifest))
      .put("reason", old == null ? "install" : "update");
    JSONArray kept = new JSONArray();
    for (int i = 0; i < list.length(); i++) { JSONObject x = list.optJSONObject(i); if (x != null && !id.equals(x.optString("id"))) kept.put(x); }
    kept.put(e); save(kept);
    return e;
  }

  /** What the app does not provide, in the player's words, shown under the extension in the settings. */
  static JSONArray unsupported(JSONObject m) {
    List<String> out = new ArrayList<>();
    JSONObject action = m.optJSONObject("action"); if (action == null) action = m.optJSONObject("browser_action"); if (action == null) action = m.optJSONObject("page_action");
    if (action != null && action.has("default_popup")) out.add("its toolbar popup");
    if (m.has("options_page") || m.has("options_ui")) out.add("its options page");
    JSONObject bg = m.optJSONObject("background");
    if (bg != null && (bg.has("page") || "module".equals(bg.optString("type")))) out.add("its background page");
    JSONArray scripts = m.optJSONArray("content_scripts");
    boolean frames = false, early = false, elsewhere = false;
    for (int i = 0; scripts != null && i < scripts.length(); i++) {
      JSONObject s = scripts.optJSONObject(i); if (s == null) continue;
      frames |= s.optBoolean("all_frames"); early |= "document_start".equals(s.optString("run_at"));
      JSONArray matches = s.optJSONArray("matches");
      for (int j = 0; matches != null && j < matches.length(); j++) if (!matches.optString(j).contains("duelingbook.com")) elsewhere = true;
    }
    if (frames) out.add("frames inside the page");
    if (early) out.add("running before the page loads (it starts once the page has loaded)");
    if (elsewhere) out.add("sites other than DuelingBook");
    JSONArray permissions = m.optJSONArray("permissions");
    for (int i = 0; permissions != null && i < permissions.length(); i++) {
      String p = permissions.optString(i);
      if (p.contains("://") || p.equals("<all_urls>")) continue;
      boolean known = false; for (String k : KNOWN) known |= k.equals(p);
      if (!known) out.add("the “" + p + "” permission");
    }
    if (m.has("commands")) out.add("keyboard shortcuts");
    return new JSONArray(out);
  }

  /** The enabled extensions for this page, with what app-loader.js and ext-host.js need. */
  synchronized JSONArray forPage(String url) {
    JSONArray out = new JSONArray(), list = list(); Uri page = Uri.parse(url);
    for (int i = 0; i < list.length(); i++) {
      JSONObject e = list.optJSONObject(i);
      if (e == null || !e.optBoolean("enabled", true)) continue;
      String id = e.optString("id");
      try {
        JSONObject m = manifest(id); if (m == null) continue;
        JSONArray css = new JSONArray(); boolean content = false;
        JSONArray scripts = m.optJSONArray("content_scripts");
        for (int j = 0; scripts != null && j < scripts.length(); j++) {
          JSONObject s = scripts.optJSONObject(j);
          if (!entryMatches(s, page)) continue;
          JSONArray c = s.optJSONArray("css"); for (int k = 0; c != null && k < c.length(); k++) css.put(BASE + id + "/" + c.optString(k).replaceFirst("^/+", ""));
          JSONArray js = s.optJSONArray("js"); content |= js != null && js.length() > 0;
        }
        if (css.length() == 0 && !content) continue;
        JSONObject x = new JSONObject();
        x.put("id", id).put("name", e.optString("name")).put("manifest", m).put("messages", messages(id, m)).put("hosts", hosts(m)).put("css", css)
          .put("content", content ? BASE + id + "/__spellspeed_content.js?page=" + Uri.encode(url) : JSONObject.NULL)
          .put("background", backgroundFiles(m).isEmpty() ? JSONObject.NULL : BASE + id + "/__spellspeed_background.js");
        // onInstalled until the background script has run once after the import (installed()); else onStartup once.
        if (e.has("reason")) x.put("reason", e.optString("reason"));
        else if (STARTED.add(id)) x.put("reason", "startup");
        out.put(x);
      } catch (IOException | JSONException ignored) { }
    }
    return out;
  }

  /** The background script ran after an import or update: onInstalled is not fired again. */
  synchronized void installed(String id) {
    JSONArray list = list(); JSONObject e = id == null ? null : entry(list, id);
    if (e == null || !e.has("reason")) return;
    e.remove("reason"); STARTED.add(id); save(list);
  }

  /** A file of an extension, or one of the generated bundles: every content script of the extension (or its background
   *  scripts) in one function scope, as they share one isolated world in a browser, with ext-host.js's chrome in it. */
  InputStream file(String id, String path, String query) throws IOException {
    if (!id.matches("[a-z0-9-]+") || !enabled(id)) return null;
    if (path.equals("__spellspeed_content.js") || path.equals("__spellspeed_background.js")) {
      boolean background = path.startsWith("__spellspeed_b");
      JSONObject m = manifest(id); if (m == null) return null;
      List<String> files = background ? backgroundFiles(m) : contentFiles(m, Uri.parse(query == null ? "" : query));
      StringBuilder js = new StringBuilder();
      String kind = background ? "background" : "content", q = JSONObject.quote(id);
      js.append("(function(){var chrome=window.__spellspeedExt.api(").append(q).append(",'").append(kind).append("'),browser=chrome");
      if (background) js.append(",fetch=window.__spellspeedExt.fetchFor(").append(q).append(")");
      js.append(";\n(function(){\n");
      for (String f : files) {
        File source = inside(id, f); if (source == null || !source.isFile()) continue;
        js.append(text(read(source))).append("\n;\n");
      }
      js.append("}).call(window);})();\n//# sourceURL=spellspeed-extension/").append(id).append("/").append(kind).append(".js\n");
      return new ByteArrayInputStream(js.toString().getBytes(StandardCharsets.UTF_8));
    }
    File f = inside(id, path);
    return f != null && f.isFile() ? new FileInputStream(f) : null;
  }

  private List<String> contentFiles(JSONObject m, Uri page) {
    List<String> out = new ArrayList<>();
    JSONArray scripts = m.optJSONArray("content_scripts");
    // Like the browser: document_start scripts first, then document_end, then document_idle (the default).
    for (String at : new String[] { "document_start", "document_end", "document_idle" })
      for (int j = 0; scripts != null && j < scripts.length(); j++) {
        JSONObject s = scripts.optJSONObject(j);
        if (!entryMatches(s, page) || !at.equals(s.optString("run_at", "document_idle"))) continue;
        JSONArray js = s.optJSONArray("js");
        for (int k = 0; js != null && k < js.length(); k++) { String f = js.optString(k).replaceFirst("^/+", ""); if (!out.contains(f)) out.add(f); }
      }
    return out;
  }

  private static List<String> backgroundFiles(JSONObject m) {
    List<String> out = new ArrayList<>();
    JSONObject bg = m.optJSONObject("background");
    if (bg == null || "module".equals(bg.optString("type"))) return out;
    if (bg.has("service_worker")) out.add(bg.optString("service_worker").replaceFirst("^/+", ""));
    JSONArray scripts = bg.optJSONArray("scripts");
    for (int i = 0; scripts != null && i < scripts.length(); i++) out.add(scripts.optString(i).replaceFirst("^/+", ""));
    return out;
  }

  /** host_permissions (MV3) or the URL patterns in permissions (MV2): where its background fetch may go. */
  static JSONArray hosts(JSONObject m) {
    JSONArray out = new JSONArray();
    for (String key : new String[] { "host_permissions", "permissions" }) {
      JSONArray a = m.optJSONArray(key);
      for (int i = 0; a != null && i < a.length(); i++) { String p = a.optString(i); if (p.contains("://") || p.equals("<all_urls>")) out.put(p); }
    }
    return out;
  }

  private File inside(String id, String path) throws IOException {
    File top = new File(dir, id), f = new File(top, path);
    return f.getCanonicalPath().startsWith(top.getCanonicalPath() + File.separator) ? f : null;
  }

  private JSONObject manifest(String id) throws IOException {
    File f = new File(new File(dir, id), "manifest.json");
    if (!f.isFile()) return null;
    try { return new JSONObject(text(read(f))); } catch (JSONException e) { return null; }
  }

  private JSONObject messages(String id, JSONObject m) {
    String locale = m.optString("default_locale", "");
    if (locale.isEmpty() || !locale.matches("[A-Za-z_-]+")) return new JSONObject();
    try { File f = new File(new File(dir, id), "_locales/" + locale + "/messages.json"); return f.isFile() ? new JSONObject(text(read(f))) : new JSONObject(); }
    catch (IOException | JSONException e) { return new JSONObject(); }
  }
  private static JSONObject messages(Map<String, byte[]> files, String root, JSONObject m) {
    byte[] data = files.get(root + "_locales/" + m.optString("default_locale", "en") + "/messages.json");
    try { return data == null ? new JSONObject() : new JSONObject(text(data)); } catch (JSONException e) { return new JSONObject(); }
  }
  /** "__MSG_name__" in the manifest, from the default locale. */
  static String message(String value, JSONObject messages) {
    Matcher match = Pattern.compile("^__MSG_(\\w+)__$").matcher(value);
    if (!match.matches()) return value;
    for (Iterator<String> keys = messages.keys(); keys.hasNext();) {
      String key = keys.next();
      if (key.equalsIgnoreCase(match.group(1))) { JSONObject o = messages.optJSONObject(key); return o == null ? value : o.optString("message", value); }
    }
    return value;
  }

  // ---- Match patterns (https://developer.chrome.com/docs/extensions/develop/concepts/match-patterns) ----
  static boolean entryMatches(JSONObject entry, Uri page) {
    if (entry == null) return false;
    boolean in = false;
    JSONArray matches = entry.optJSONArray("matches"), exclude = entry.optJSONArray("exclude_matches");
    for (int i = 0; matches != null && i < matches.length() && !in; i++) in = matches(matches.optString(i), page);
    for (int i = 0; in && exclude != null && i < exclude.length(); i++) if (matches(exclude.optString(i), page)) in = false;
    // include_globs / exclude_globs: * and ? over the whole address.
    JSONArray include = entry.optJSONArray("include_globs"), excludeGlobs = entry.optJSONArray("exclude_globs");
    if (in && include != null && include.length() > 0) {
      boolean any = false;
      for (int i = 0; i < include.length() && !any; i++) any = glob(include.optString(i), page.toString());
      in = any;
    }
    for (int i = 0; in && excludeGlobs != null && i < excludeGlobs.length(); i++) if (glob(excludeGlobs.optString(i), page.toString())) in = false;
    return in;
  }

  static boolean glob(String glob, String text) {
    StringBuilder re = new StringBuilder();
    for (char c : glob.toCharArray()) re.append(c == '*' ? ".*" : c == '?' ? "." : Pattern.quote(String.valueOf(c)));
    return text.matches(re.toString());
  }

  static boolean matches(String pattern, Uri url) {
    String scheme = url.getScheme(), host = url.getHost();
    if (scheme == null || host == null) return false;
    if (pattern.equals("<all_urls>")) return scheme.equals("https") || scheme.equals("http");
    Matcher m = Pattern.compile("^(\\*|https?)://(\\*|\\*\\.[^/*]+|[^/*]+)(/.*)$").matcher(pattern);
    if (!m.matches()) return false;
    if (m.group(1).equals("*") ? !(scheme.equals("https") || scheme.equals("http")) : !m.group(1).equals(scheme)) return false;
    String h = m.group(2).toLowerCase(Locale.ROOT); host = host.toLowerCase(Locale.ROOT);
    if (h.startsWith("*.")) { String base = h.substring(2); if (!host.equals(base) && !host.endsWith("." + base)) return false; }
    else if (!h.equals("*") && !h.equals(host)) return false;
    String path = (url.getEncodedPath() == null || url.getEncodedPath().isEmpty() ? "/" : url.getEncodedPath()) + (url.getEncodedQuery() == null ? "" : "?" + url.getEncodedQuery());
    StringBuilder glob = new StringBuilder();
    for (String part : m.group(3).split("\\*", -1)) { if (glob.length() > 0) glob.append(".*"); glob.append(Pattern.quote(part)); }
    return path.matches(glob.toString());
  }

  // ---- chrome.storage, kept per extension and area (local, sync) ----
  String storage(String id, String area) { return storage.getString(id + "|" + area, "{}"); }
  void setStorage(String id, String area, String json) { storage.edit().putString(id + "|" + area, json == null ? "{}" : json).apply(); }

  /** The background script's fetch to its own host_permissions, which a page may not reach itself (no CORS headers).
   *  https only, no cookies (the WebView's are not sent), at most MAX_RESPONSE bytes. Runs on the caller's thread. */
  JSONObject fetch(String id, String requestJson) {
    JSONObject out = new JSONObject();
    HttpURLConnection connection = null;
    try {
      JSONObject request = new JSONObject(requestJson);
      String url = request.getString("url"), method = request.optString("method", "GET");
      JSONObject m = enabled(id) ? manifest(id) : null; if (m == null) throw new IOException("Unknown or switched-off extension.");
      JSONArray hosts = hosts(m), headers = request.optJSONArray("headers");
      String body = request.optString("body", "");
      int status = 0;
      // Redirects followed here, each address checked like the first (https, the extension's host permissions).
      for (int hop = 0; ; hop++) {
        Uri uri = Uri.parse(url);
        if (!"https".equals(uri.getScheme())) throw new IOException("Only https addresses.");
        boolean allowed = false;
        for (int i = 0; i < hosts.length() && !allowed; i++) allowed = matches(hosts.optString(i), uri);
        if (!allowed) throw new IOException("Not in the extension's host permissions: " + uri.getHost());
        connection = (HttpURLConnection) new URL(url).openConnection();
        connection.setInstanceFollowRedirects(false);
        connection.setConnectTimeout(15000); connection.setReadTimeout(60000);
        connection.setRequestMethod(method);
        connection.setUseCaches(false);
        for (int i = 0; headers != null && i < headers.length(); i++) {
          JSONArray h = headers.optJSONArray(i); if (h == null) continue;
          String name = h.optString(0);
          if (name.equalsIgnoreCase("cookie") || name.equalsIgnoreCase("host") || name.equalsIgnoreCase("content-length")) continue;
          connection.setRequestProperty(name, h.optString(1));
        }
        if (!body.isEmpty()) {
          byte[] bytes = Base64.decode(body, Base64.DEFAULT);
          connection.setDoOutput(true); connection.setFixedLengthStreamingMode(bytes.length);
          try (OutputStream stream = connection.getOutputStream()) { stream.write(bytes); }
        }
        status = connection.getResponseCode();
        String location = connection.getHeaderField("Location");
        if (status < 300 || status > 308 || status == 304 || location == null) break;
        if (hop >= 5) throw new IOException("Too many redirects.");
        url = new URL(new URL(url), location).toString();
        // As browsers: 303, and 301/302 after a POST, continue as GET without the body.
        if (status == 303 || ((status == 301 || status == 302) && "POST".equalsIgnoreCase(method))) { method = "GET"; body = ""; }
        connection.disconnect(); connection = null;
      }
      InputStream in = status >= 400 ? connection.getErrorStream() : connection.getInputStream();
      ByteArrayOutputStream data = new ByteArrayOutputStream();
      if (in != null) try (InputStream stream = in) {
        byte[] buffer = new byte[16384]; int n;
        while ((n = stream.read(buffer)) > 0) { if (data.size() + n > MAX_RESPONSE) throw new IOException("The answer is too large."); data.write(buffer, 0, n); }
      }
      JSONArray responseHeaders = new JSONArray();
      for (Map.Entry<String, List<String>> h : connection.getHeaderFields().entrySet())
        if (h.getKey() != null) for (String v : h.getValue()) responseHeaders.put(new JSONArray().put(h.getKey()).put(v));
      out.put("ok", true).put("status", status).put("statusText", connection.getResponseMessage() == null ? "" : connection.getResponseMessage())
        .put("url", connection.getURL().toString()).put("headers", responseHeaders).put("body", Base64.encodeToString(data.toByteArray(), Base64.NO_WRAP));
    } catch (Exception e) {
      try { out.put("ok", false).put("error", e.getMessage() == null ? e.getClass().getSimpleName() : e.getMessage()); } catch (JSONException ignored) { }
    } finally { if (connection != null) connection.disconnect(); }
    return out;
  }

  static String text(byte[] data) {
    String s = new String(data, StandardCharsets.UTF_8);
    return s.startsWith("﻿") ? s.substring(1) : s;
  }
  static byte[] read(File f) throws IOException {
    try (InputStream in = new FileInputStream(f)) {
      ByteArrayOutputStream out = new ByteArrayOutputStream(); byte[] buffer = new byte[16384]; int n;
      while ((n = in.read(buffer)) > 0) out.write(buffer, 0, n);
      return out.toByteArray();
    }
  }
  static void delete(File f) {
    File[] children = f.listFiles();
    if (children != null) for (File c : children) delete(c);
    f.delete();
  }
}
