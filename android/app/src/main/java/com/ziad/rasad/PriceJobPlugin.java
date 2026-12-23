package com.ziad.rasad;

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

    /** The open app has brought the prices up to date itself, as the job asked it to. */
    @PluginMethod
    public void finished(PluginCall call) {
        getActivity().runOnUiThread(PriceJobService::finished);
        call.resolve();
    }
}
