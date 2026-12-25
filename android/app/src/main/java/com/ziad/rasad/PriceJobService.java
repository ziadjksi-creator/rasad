package com.ziad.rasad;

import android.annotation.SuppressLint;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.job.JobInfo;
import android.app.job.JobParameters;
import android.app.job.JobScheduler;
import android.app.job.JobService;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.util.Log;
import android.webkit.JavascriptInterface;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.Calendar;
import java.util.Iterator;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Renews the prices with the app closed. Android wakes this up near the chosen hour; it opens the same pages the
 * app runs, without a screen, on the same storage, and lets the engine do its daily update. What Android cuts
 * short is carried on next time, because the engine keeps what it has read.
 */
public class PriceJobService extends JobService {
    private static final int ID = 41;
    private static final String TAG = "PriceJob";
    private static final String PREFS = "price-job";
    private static PriceJobService running;

    private JobParameters job;
    private WebView web;
    private ExecutorService net;
    private final Handler main = new Handler(Looper.getMainLooper());

    // --- when ---------------------------------------------------------------------------------------------------
    static void plan(Context c, String every, String at, boolean wifi) {
        SharedPreferences p = c.getSharedPreferences(PREFS, MODE_PRIVATE);
        String wish = every + "|" + at + "|" + wifi;
        JobScheduler s = (JobScheduler) c.getSystemService(Context.JOB_SCHEDULER_SERVICE);
        boolean same = wish.equals(p.getString("wish", null)) && s.getPendingJob(ID) != null;
        p.edit().putString("wish", wish).apply();
        if (every.equals("off")) s.cancel(ID);
        else if (!same) next(c);
    }

    private static void next(Context c) {
        String[] wish = c.getSharedPreferences(PREFS, MODE_PRIVATE).getString("wish", "off|06:00|true").split("\\|");
        if (wish[0].equals("off")) return;
        long wait;
        if (wish[0].equals("daily")) {
            String[] at = wish[1].split(":");
            Calendar t = Calendar.getInstance();
            t.set(Calendar.HOUR_OF_DAY, Integer.parseInt(at[0]));
            t.set(Calendar.MINUTE, Integer.parseInt(at[1]));
            t.set(Calendar.SECOND, 30);
            if (t.getTimeInMillis() <= System.currentTimeMillis()) t.add(Calendar.DATE, 1);
            wait = t.getTimeInMillis() - System.currentTimeMillis();
        } else wait = (wish[0].equals("6h") ? 6 : 12) * 3600_000L;
        JobInfo info = new JobInfo.Builder(ID, new ComponentName(c, PriceJobService.class))
            .setMinimumLatency(wait)
            .setRequiredNetworkType(wish[2].equals("true") ? JobInfo.NETWORK_TYPE_UNMETERED : JobInfo.NETWORK_TYPE_ANY)
            .setPersisted(true)
            .build();
        ((JobScheduler) c.getSystemService(Context.JOB_SCHEDULER_SERVICE)).schedule(info);
        Log.i(TAG, "next update in " + wait / 60_000 + " minutes");
    }

    // --- what ---------------------------------------------------------------------------------------------------
    @Override
    public boolean onStartJob(JobParameters params) {
        job = params;
        running = this;
        WebView open = MainActivity.page();
        if (open != null) {
            // The app is still there behind the others: its own engine does it, this only keeps it awake
            Log.i(TAG, "asking the open app");
            open.evaluateJavascript("window.__rasadDue ? (window.__rasadDue(), true) : false", (v) -> { if (!"true".equals(v)) end(false); });
            return true;
        }
        try {
            start();
        } catch (Exception e) { // the system's web view is being updated just now
            Log.w(TAG, "could not start", e);
            clean();
            next(this);
            return false;
        }
        return true;
    }

    /** Android wants the phone back; it calls again later. */
    @Override
    public boolean onStopJob(JobParameters params) {
        if (job == null) return false; // already done
        Log.i(TAG, "stopped by Android");
        clean();
        return true;
    }

    @SuppressLint("SetJavaScriptEnabled")
    private void start() {
        Log.i(TAG, "started without a screen");
        net = Executors.newFixedThreadPool(4);
        web = new WebView(getApplicationContext());
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setBlockNetworkImage(true);
        web.addJavascriptInterface(new Host(), "RasadJob");
        // The page as it is after the last update of the app, or the one inside the APK
        String kept = getSharedPreferences("CapWebViewSettings", MODE_PRIVATE).getString("serverBasePath", "");
        File base = kept.isEmpty() || kept.equals("public") || !new File(kept, "index.html").exists() ? null : new File(kept);
        web.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest r) {
                Uri u = r.getUrl();
                return "localhost".equals(u.getHost()) ? file(base, u.getPath()) : null;
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
                return true; // this page goes nowhere
            }

            @Override
            public boolean onRenderProcessGone(WebView v, RenderProcessGoneDetail d) {
                Log.w(TAG, "page closed by Android");
                end(true);
                return true;
            }
        });
        web.loadUrl("https://localhost/");
    }

    private WebResourceResponse file(File base, String path) {
        String name = path == null || path.equals("/") ? "/index.html" : path;
        try {
            InputStream in;
            if (base == null) in = getAssets().open("public" + name);
            else {
                File f = new File(base, name).getCanonicalFile();
                if (!f.getPath().startsWith(base.getCanonicalPath() + File.separator)) throw new SecurityException(name);
                in = new FileInputStream(f);
            }
            String type = name.endsWith(".html") ? "text/html" : name.endsWith(".js") ? "text/javascript" : name.endsWith(".css") ? "text/css" : name.endsWith(".wasm") ? "application/wasm" : name.endsWith(".json") ? "application/json" : "application/octet-stream";
            return new WebResourceResponse(type, type.startsWith("text") ? "utf-8" : null, in);
        } catch (Exception e) {
            return new WebResourceResponse("text/plain", "utf-8", 404, "Not Found", null, new ByteArrayInputStream(new byte[0]));
        }
    }

    /** What the page may ask of the phone: a shop's answer, and that it is done. */
    private class Host {
        @JavascriptInterface
        public void http(int id, String request) {
            ExecutorService pool = net;
            if (pool == null || pool.isShutdown()) return;
            pool.execute(() -> {
                JSONObject out = new JSONObject();
                try {
                    try {
                        ask(new JSONObject(request), out);
                    } catch (Exception e) {
                        out.put("error", String.valueOf(e.getMessage()));
                    }
                } catch (org.json.JSONException ignored) {}
                // Two line marks JSON allows and scripts once did not
                String js = "window.__rasadHttp(" + id + "," + out.toString().replace("\u2028", "\\u2028").replace("\u2029", "\\u2029") + ")";
                main.post(() -> { if (web != null) web.evaluateJavascript(js, null); });
            });
        }

        @JavascriptInterface
        public void done(String report) {
            Log.i(TAG, "done " + report);
            try {
                tell(PriceJobService.this, new JSONObject(report).optJSONArray("reached"));
            } catch (Exception e) { // "null": nothing was due
                Log.i(TAG, "nothing to tell");
            }
            main.post(() -> end(false));
        }
    }

    private static void ask(JSONObject r, JSONObject out) throws Exception {
        URL url = new URL(r.getString("url"));
        if (!url.getProtocol().equals("https")) throw new SecurityException("https only");
        HttpURLConnection c = (HttpURLConnection) url.openConnection();
        try {
            c.setConnectTimeout(12_000);
            c.setReadTimeout(40_000);
            c.setRequestMethod(r.optString("method", "GET"));
            JSONObject h = r.optJSONObject("headers");
            if (h != null) for (Iterator<String> it = h.keys(); it.hasNext(); ) { String k = it.next(); c.setRequestProperty(k, h.getString(k)); }
            if (r.has("body") && !r.isNull("body")) {
                c.setDoOutput(true);
                c.getOutputStream().write(r.getString("body").getBytes(StandardCharsets.UTF_8));
            }
            int status = c.getResponseCode();
            InputStream in = status >= 400 ? c.getErrorStream() : c.getInputStream();
            ByteArrayOutputStream body = new ByteArrayOutputStream();
            byte[] part = new byte[16_384];
            if (in != null) for (int n; (n = in.read(part)) > 0; ) body.write(part, 0, n);
            JSONObject headers = new JSONObject();
            for (Map.Entry<String, List<String>> e : c.getHeaderFields().entrySet()) if (e.getKey() != null) headers.put(e.getKey().toLowerCase(), e.getValue().get(0));
            out.put("status", status).put("headers", headers).put("text", body.toString("UTF-8"));
        } finally {
            c.disconnect();
        }
    }

    // --- the end ------------------------------------------------------------------------------------------------
    /** Items he follows that came down to the price he waits for. The same ones are not told twice. */
    static void tell(Context c, JSONArray names) {
        SharedPreferences p = c.getSharedPreferences(PREFS, MODE_PRIVATE);
        String now = names == null ? "" : names.toString();
        if (now.equals(p.getString("told", ""))) return;
        p.edit().putString("told", now).apply();
        if (names == null || names.length() == 0) return;
        NotificationManager m = (NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE);
        boolean channels = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O;
        if (channels) m.createNotificationChannel(new NotificationChannel("prices", "وصل السعر المستهدف", NotificationManager.IMPORTANCE_DEFAULT));
        StringBuilder text = new StringBuilder();
        for (int i = 0; i < names.length(); i++) text.append(i > 0 ? "\n" : "").append(names.optString(i));
        Notification.Builder b = channels ? new Notification.Builder(c, "prices") : new Notification.Builder(c);
        Intent open = new Intent(c, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        m.notify(ID, b.setSmallIcon(R.drawable.ic_price)
            .setColor(0xFFD92B43)
            .setContentTitle("وصل للسعر الذي تنتظره")
            .setContentText(text.toString().replace("\n", "، "))
            .setStyle(new Notification.BigTextStyle().bigText(text))
            .setContentIntent(PendingIntent.getActivity(c, 0, open, PendingIntent.FLAG_IMMUTABLE))
            .setAutoCancel(true)
            .build());
        Log.i(TAG, "told about " + names.length());
    }

    static void finished() {
        if (running != null && running.web == null) running.end(false);
    }

    /** The app is being opened while this works: its engine carries on from here. */
    static void makeRoom() {
        if (running != null && running.web != null) running.end(false);
    }

    private void end(boolean again) {
        if (job == null) return;
        JobParameters j = job;
        clean();
        jobFinished(j, again);
        if (!again) next(this);
    }

    private void clean() {
        job = null;
        if (running == this) running = null;
        if (net != null) net.shutdownNow();
        net = null;
        if (web != null) {
            web.removeJavascriptInterface("RasadJob");
            web.destroy();
        }
        web = null;
    }
}
