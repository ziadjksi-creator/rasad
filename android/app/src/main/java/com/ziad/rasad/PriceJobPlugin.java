package com.ziad.rasad;

import android.content.pm.PackageManager;
import android.os.Build;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/** The screen tells Android when prices should renew themselves. */
@CapacitorPlugin(name = "PriceJob")
public class PriceJobPlugin extends Plugin {

    @PluginMethod
    public void plan(PluginCall call) {
        PriceJobService.plan(getContext(), call.getString("every", "off"), call.getString("at", "06:00"), Boolean.TRUE.equals(call.getBoolean("wifi", true)));
        call.resolve();
    }

    /** He has just set a price to wait for: from Android 13 on a notice needs his yes. */
    @PluginMethod
    public void allowNotices(PluginCall call) {
        if (Build.VERSION.SDK_INT >= 33 && getContext().checkSelfPermission("android.permission.POST_NOTIFICATIONS") != PackageManager.PERMISSION_GRANTED) {
            getActivity().requestPermissions(new String[] { "android.permission.POST_NOTIFICATIONS" }, 4102);
        }
        call.resolve();
    }

    /** The open app has brought the prices up to date itself, as the job asked it to. */
    @PluginMethod
    public void finished(PluginCall call) {
        if (call.getArray("reached") != null) PriceJobService.tell(getContext(), call.getArray("reached"));
        getActivity().runOnUiThread(PriceJobService::finished);
        call.resolve();
    }
}
