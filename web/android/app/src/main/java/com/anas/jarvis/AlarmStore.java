package com.anas.jarvis;

import android.content.Context;
import android.content.SharedPreferences;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/** Armed alarms, kept on the phone so they can be re-armed after a reboot. */
final class AlarmStore {
    private static final String PREFS = "jarvis_alarms";
    private static final String KEY = "alarms";
    private static final String SNOOZE = "snooze_minutes";

    private AlarmStore() {}

    private static SharedPreferences prefs(Context c) {
        return c.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    static synchronized JSONArray load(Context c) {
        try {
            return new JSONArray(prefs(c).getString(KEY, "[]"));
        } catch (JSONException e) {
            return new JSONArray();
        }
    }

    static synchronized void save(Context c, JSONArray alarms) {
        prefs(c).edit().putString(KEY, alarms.toString()).apply();
    }

    static synchronized void add(Context c, JSONObject alarm) {
        int id = alarm.optInt("id");
        JSONArray all = load(c);
        JSONArray out = new JSONArray();
        for (int i = 0; i < all.length(); i++) {
            JSONObject a = all.optJSONObject(i);
            if (a != null && a.optInt("id") != id) out.put(a);
        }
        out.put(alarm);
        save(c, out);
    }

    static synchronized void remove(Context c, int id) {
        JSONArray all = load(c);
        JSONArray out = new JSONArray();
        for (int i = 0; i < all.length(); i++) {
            JSONObject a = all.optJSONObject(i);
            if (a != null && a.optInt("id") != id) out.put(a);
        }
        save(c, out);
    }

    static int snoozeMinutes(Context c) {
        return prefs(c).getInt(SNOOZE, 10);
    }

    static void setSnoozeMinutes(Context c, int minutes) {
        prefs(c).edit().putInt(SNOOZE, Math.max(1, Math.min(60, minutes))).apply();
    }
}
