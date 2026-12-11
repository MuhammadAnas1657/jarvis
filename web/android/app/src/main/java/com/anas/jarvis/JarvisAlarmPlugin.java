package com.anas.jarvis;

import android.app.AlarmManager;
import android.app.NotificationManager;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/** JS bridge: window.Capacitor.Plugins.JarvisAlarm (see web/src/alarm.ts). */
@CapacitorPlugin(name = "JarvisAlarm")
public class JarvisAlarmPlugin extends Plugin {

    /** Replace every armed alarm with this list: [{id, at (epoch ms), title, body, kind}]. */
    @PluginMethod
    public void schedule(PluginCall call) {
        Context c = getContext();
        JSArray list = call.getArray("alarms", new JSArray());
        Integer snooze = call.getInt("snoozeMinutes", 10);
        AlarmStore.setSnoozeMinutes(c, snooze == null ? 10 : snooze);

        JSONArray old = AlarmStore.load(c);
        for (int i = 0; i < old.length(); i++) {
            JSONObject a = old.optJSONObject(i);
            if (a != null) AlarmReceiver.cancel(c, a.optInt("id"));
        }
        JSONArray keep = new JSONArray();
        long now = System.currentTimeMillis();
        try {
            for (int i = 0; i < list.length(); i++) {
                JSONObject a = list.getJSONObject(i);
                long at = a.getLong("at");
                if (at <= now) continue;
                AlarmReceiver.schedule(c, a.getInt("id"), at, a.optString("title"), a.optString("body"), a.optString("kind"));
                keep.put(a);
            }
        } catch (JSONException e) {
            call.reject("Bad alarm list: " + e.getMessage());
            return;
        }
        AlarmStore.save(c, keep);
        JSObject r = new JSObject();
        r.put("count", keep.length());
        call.resolve(r);
    }

    @PluginMethod
    public void cancelAll(PluginCall call) {
        Context c = getContext();
        JSONArray old = AlarmStore.load(c);
        for (int i = 0; i < old.length(); i++) {
            JSONObject a = old.optJSONObject(i);
            if (a != null) AlarmReceiver.cancel(c, a.optInt("id"));
        }
        AlarmStore.save(c, new JSONArray());
        call.resolve();
    }

    /** Ring a test alarm in `seconds` (default 5). */
    @PluginMethod
    public void test(PluginCall call) {
        Integer s = call.getInt("seconds", 5);
        long at = System.currentTimeMillis() + (s == null ? 5 : s) * 1000L;
        AlarmReceiver.schedule(getContext(), 7001, at, "Jarvis test alarm", "This is how your task reminders will ring.", "test");
        call.resolve();
    }

    /** Can this phone show the full-screen ringing screen and ring at the exact minute? */
    @PluginMethod
    public void status(PluginCall call) {
        Context c = getContext();
        boolean fullScreen = true;
        boolean exact = true;
        if (Build.VERSION.SDK_INT >= 34) {
            NotificationManager nm = (NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE);
            fullScreen = nm == null || nm.canUseFullScreenIntent();
        }
        if (Build.VERSION.SDK_INT >= 31) {
            AlarmManager am = (AlarmManager) c.getSystemService(Context.ALARM_SERVICE);
            exact = am == null || am.canScheduleExactAlarms();
        }
        JSObject r = new JSObject();
        r.put("fullScreen", fullScreen);
        r.put("exact", exact);
        r.put("armed", AlarmStore.load(c).length());
        call.resolve(r);
    }

    /** Android 14+: open the "full-screen notifications" switch for this app. */
    @PluginMethod
    public void openFullScreenSettings(PluginCall call) {
        Context c = getContext();
        Intent i;
        if (Build.VERSION.SDK_INT >= 34) {
            i = new Intent(Settings.ACTION_MANAGE_APP_USE_FULL_SCREEN_INTENT, Uri.parse("package:" + c.getPackageName()));
        } else {
            i = new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS);
            i.putExtra(Settings.EXTRA_APP_PACKAGE, c.getPackageName());
        }
        i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        try {
            c.startActivity(i);
        } catch (Exception e) {
            Intent fallback = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + c.getPackageName()));
            fallback.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            c.startActivity(fallback);
        }
        call.resolve();
    }
}
