package com.ziad.rasad;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.app.Dialog;
import android.graphics.Color;
import android.graphics.drawable.GradientDrawable;
import android.net.Uri;
import android.view.Gravity;
import android.view.KeyEvent;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.TextView;
import android.widget.Toast;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import org.json.JSONObject;
import org.json.JSONTokener;

/**
 * A shop's own page in a window over the app. The user browses it like any browser; the button at the bottom reads
 * the price of the page in front of him, once, when he taps it. The page cannot reach the app: it has no bridge.
 */
@CapacitorPlugin(name = "ShopPage")
public class ShopPagePlugin extends Plugin {
    private Dialog window;

    @PluginMethod
    public void open(PluginCall call) {
        Activity activity = getActivity();
        activity.runOnUiThread(() -> {
            try {
                show(activity, call);
            } catch (RuntimeException e) { // a phone whose WebView is being replaced right now
                call.reject("تعذر فتح الصفحة", e);
            }
        });
    }

    private static boolean web(String url) {
        return url != null && url.startsWith("https://");
    }

    @SuppressLint("SetJavaScriptEnabled")
    private void show(Activity activity, PluginCall call) {
        if (window != null && window.isShowing()) window.dismiss();
        String first = call.getString("url", "");
        String other = call.getString("other", "");
        String script = call.getString("script", "");
        if (!web(first)) {
            call.reject("رابط غير صحيح");
            return;
        }
        float dp = activity.getResources().getDisplayMetrics().density;
        int navy = Color.parseColor("#1B1C3E");
        Dialog dialog = new Dialog(activity, android.R.style.Theme_DeviceDefault_Light_NoActionBar);
        window = dialog;

        LinearLayout page = new LinearLayout(activity);
        page.setOrientation(LinearLayout.VERTICAL);
        page.setBackgroundColor(navy);
        page.setLayoutDirection(View.LAYOUT_DIRECTION_RTL);
        page.setFitsSystemWindows(true);

        LinearLayout top = new LinearLayout(activity);
        top.setGravity(Gravity.CENTER_VERTICAL);
        top.setPadding((int) (6 * dp), 0, (int) (6 * dp), 0);
        TextView close = label(activity, "رجوع", 15, Color.WHITE);
        TextView where = label(activity, "", 14, Color.parseColor("#C3C6E6"));
        where.setSingleLine(true);
        TextView way = label(activity, call.getString("otherLabel", ""), 14, Color.WHITE);
        top.addView(close, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, (int) (52 * dp)));
        top.addView(where, new LinearLayout.LayoutParams(0, (int) (52 * dp), 1));
        top.addView(way, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, (int) (52 * dp)));
        page.addView(top);
        ProgressBar bar = new ProgressBar(activity, null, android.R.attr.progressBarStyleHorizontal);
        page.addView(bar, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, (int) (3 * dp)));

        WebView view = new WebView(activity);
        view.setBackgroundColor(Color.WHITE);
        WebSettings s = view.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setBuiltInZoomControls(true);
        s.setDisplayZoomControls(false);
        view.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
                String url = r.getUrl().toString();
                if (web(url)) return false;
                if (url.startsWith("http://")) v.loadUrl("https://" + url.substring(7));
                return true; // intent:, market: and the like: the page asks to open another app
            }

            @Override
            public void doUpdateVisitedHistory(WebView v, String url, boolean reload) {
                String host = Uri.parse(url).getHost();
                where.setText(host == null ? "" : host.replaceFirst("^www\\.", ""));
            }

            @Override
            public boolean onRenderProcessGone(WebView v, android.webkit.RenderProcessGoneDetail d) {
                dialog.dismiss(); // the page ran out of memory; the app must not go with it
                return true;
            }
        });
        view.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onProgressChanged(WebView v, int p) {
                bar.setProgress(p);
                bar.setVisibility(p < 100 ? View.VISIBLE : View.INVISIBLE);
            }
        });
        page.addView(view, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1));

        TextView take = label(activity, call.getString("take", ""), 17, Color.WHITE);
        GradientDrawable coral = new GradientDrawable();
        coral.setColor(Color.parseColor("#D92B43"));
        coral.setCornerRadius(16 * dp);
        take.setBackground(coral);
        LinearLayout.LayoutParams at = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, (int) (54 * dp));
        at.setMargins((int) (14 * dp), (int) (10 * dp), (int) (14 * dp), (int) (12 * dp));
        page.addView(take, at);

        JSObject answer = new JSObject();
        close.setOnClickListener((v) -> dialog.dismiss());
        way.setVisibility(web(other) ? View.VISIBLE : View.INVISIBLE);
        way.setOnClickListener((v) -> view.loadUrl(other));
        take.setOnClickListener((v) -> view.evaluateJavascript(script, (json) -> {
            try {
                JSONObject got = (JSONObject) new JSONTokener(json).nextValue();
                if (got.has("why")) {
                    Toast.makeText(activity, got.getString("why"), Toast.LENGTH_LONG).show();
                    return;
                }
                answer.put("price", got.getDouble("price"));
                answer.put("title", got.optString("title"));
                answer.put("url", got.getString("url"));
                dialog.dismiss();
            } catch (Exception e) { // "null": the page is still opening
                Toast.makeText(activity, "الصفحة لم تكتمل بعد، انتظر لحظة وحاول مرة أخرى", Toast.LENGTH_LONG).show();
            }
        }));
        dialog.setOnKeyListener((d, key, e) -> {
            if (key != KeyEvent.KEYCODE_BACK || !view.canGoBack()) return false;
            if (e.getAction() == KeyEvent.ACTION_UP) view.goBack();
            return true;
        });
        dialog.setOnDismissListener((d) -> {
            if (window == dialog) window = null;
            call.resolve(answer);
            page.removeView(view);
            view.destroy();
        });
        dialog.setContentView(page);
        if (dialog.getWindow() != null) {
            dialog.getWindow().setLayout(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT);
            dialog.getWindow().setStatusBarColor(navy);
            dialog.getWindow().setNavigationBarColor(navy);
            dialog.getWindow().getDecorView().setSystemUiVisibility(0); // light icons on the navy bar
        }
        dialog.show();
        view.loadUrl(first);
    }

    private static TextView label(Activity a, String text, int size, int color) {
        TextView t = new TextView(a);
        t.setText(text);
        t.setTextSize(size);
        t.setTextColor(color);
        t.setGravity(Gravity.CENTER);
        float dp = a.getResources().getDisplayMetrics().density;
        t.setPadding((int) (12 * dp), 0, (int) (12 * dp), 0);
        return t;
    }
}
