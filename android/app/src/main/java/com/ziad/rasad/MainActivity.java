package com.ziad.rasad;

import android.os.Bundle;
import android.webkit.WebView;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    private static MainActivity alive;

    @Override
    public void onCreate(Bundle state) {
        registerPlugin(PriceJobPlugin.class);
        registerPlugin(ShopPagePlugin.class);
        // Two engines must never write the same prices: the one without a screen makes room
        PriceJobService.makeRoom();
        alive = this;
        super.onCreate(state);
    }

    @Override
    public void onDestroy() {
        if (alive == this) alive = null;
        super.onDestroy();
    }

    /** The app's own page, when the app is open or merely behind another one. */
    static WebView page() {
        return alive == null || alive.getBridge() == null ? null : alive.getBridge().getWebView();
    }
}
