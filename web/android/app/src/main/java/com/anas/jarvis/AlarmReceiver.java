package com.anas.jarvis;

import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.graphics.drawable.Icon;
import android.media.AudioAttributes;
import android.media.RingtoneManager;
import android.net.Uri;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * Alarm-clock style reminders. AlarmManager fires ACTION_FIRE at the exact time; we post an
 * alarm notification that rings (alarm sound, looping) and vibrates until Stop or Snooze, and
 * opens AlarmActivity full screen (also over the lock screen).
 */
public class AlarmReceiver extends BroadcastReceiver {
    static final String ACTION_FIRE = "com.anas.jarvis.alarm.FIRE";
    static final String ACTION_STOP = "com.anas.jarvis.alarm.STOP";
    static final String ACTION_SNOOZE = "com.anas.jarvis.alarm.SNOOZE";
    static final String CHANNEL = "jarvis-alarms-v1";

    static final String X_ID = "id";
    static final String X_TITLE = "title";
    static final String X_BODY = "body";
    static final String X_KIND = "kind";

    @Override
    public void onReceive(Context context, Intent intent) {
        String action = intent.getAction();
        if (action == null) return;
        int id = intent.getIntExtra(X_ID, 0);
        String title = intent.getStringExtra(X_TITLE);
        String body = intent.getStringExtra(X_BODY);
        String kind = intent.getStringExtra(X_KIND);
        switch (action) {
            case ACTION_FIRE:
                AlarmStore.remove(context, id);
                ring(context, id, title, body, kind);
                break;
            case ACTION_STOP:
                stop(context, id);
                break;
            case ACTION_SNOOZE:
                snooze(context, id, title, body, kind);
                break;
            default:
                break;
        }
    }

    // ------------------------------------------------------------------ scheduling

    static Intent fireIntent(Context c, int id, String title, String body, String kind) {
        Intent i = new Intent(c, AlarmReceiver.class);
        i.setAction(ACTION_FIRE);
        i.putExtra(X_ID, id);
        i.putExtra(X_TITLE, title);
        i.putExtra(X_BODY, body);
        i.putExtra(X_KIND, kind);
        return i;
    }

    static void schedule(Context c, int id, long at, String title, String body, String kind) {
        AlarmManager am = (AlarmManager) c.getSystemService(Context.ALARM_SERVICE);
        if (am == null) return;
        PendingIntent fire = PendingIntent.getBroadcast(c, id, fireIntent(c, id, title, body, kind),
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        Intent open = new Intent(c, MainActivity.class);
        open.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        PendingIntent show = PendingIntent.getActivity(c, id, open,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        try {
            am.setAlarmClock(new AlarmManager.AlarmClockInfo(at, show), fire);
        } catch (SecurityException e) {
            // Exact alarms not allowed on this phone: fall back to the closest allowed timing.
            am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, fire);
        }
    }

    static void cancel(Context c, int id) {
        AlarmManager am = (AlarmManager) c.getSystemService(Context.ALARM_SERVICE);
        Intent i = new Intent(c, AlarmReceiver.class);
        i.setAction(ACTION_FIRE);
        PendingIntent pi = PendingIntent.getBroadcast(c, id, i, PendingIntent.FLAG_NO_CREATE | PendingIntent.FLAG_IMMUTABLE);
        if (am != null && pi != null) {
            am.cancel(pi);
            pi.cancel();
        }
    }

    /** Re-arm everything saved (after a reboot or an app update). */
    static void rescheduleAll(Context c) {
        JSONArray all = AlarmStore.load(c);
        JSONArray keep = new JSONArray();
        long now = System.currentTimeMillis();
        for (int i = 0; i < all.length(); i++) {
            JSONObject a = all.optJSONObject(i);
            if (a == null) continue;
            long at = a.optLong("at", 0);
            if (at <= now) continue;
            schedule(c, a.optInt("id"), at, a.optString("title"), a.optString("body"), a.optString("kind"));
            keep.put(a);
        }
        AlarmStore.save(c, keep);
    }

    // ------------------------------------------------------------------ ringing

    static void ensureChannel(Context c, NotificationManager nm) {
        if (nm.getNotificationChannel(CHANNEL) != null) return;
        NotificationChannel ch = new NotificationChannel(CHANNEL, "Alarms", NotificationManager.IMPORTANCE_HIGH);
        ch.setDescription("Tasks and routine blocks ring like an alarm clock");
        ch.enableVibration(true);
        ch.setVibrationPattern(new long[] {0, 900, 500, 900, 500, 900});
        ch.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
        Uri sound = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_ALARM);
        if (sound == null) sound = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE);
        AudioAttributes attrs = new AudioAttributes.Builder()
                .setUsage(AudioAttributes.USAGE_ALARM)
                .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                .build();
        ch.setSound(sound, attrs);
        nm.createNotificationChannel(ch);
    }

    private static PendingIntent action(Context c, String action, int id, String title, String body, String kind) {
        Intent i = new Intent(c, AlarmReceiver.class);
        i.setAction(action);
        i.putExtra(X_ID, id);
        i.putExtra(X_TITLE, title);
        i.putExtra(X_BODY, body);
        i.putExtra(X_KIND, kind);
        int code = id * 4 + (ACTION_STOP.equals(action) ? 1 : 2);
        return PendingIntent.getBroadcast(c, code, i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    static void ring(Context c, int id, String title, String body, String kind) {
        NotificationManager nm = (NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null) return;
        ensureChannel(c, nm);

        Intent full = new Intent(c, AlarmActivity.class);
        full.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_NO_USER_ACTION);
        full.putExtra(X_ID, id);
        full.putExtra(X_TITLE, title);
        full.putExtra(X_BODY, body);
        full.putExtra(X_KIND, kind);
        PendingIntent fullPi = PendingIntent.getActivity(c, id, full,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);

        int snooze = AlarmStore.snoozeMinutes(c);
        Notification.Builder b = new Notification.Builder(c, CHANNEL)
                .setSmallIcon(R.drawable.ic_stat_jarvis)
                .setColor(0xFF4C8DFF)
                .setContentTitle(title == null || title.isEmpty() ? "Jarvis" : title)
                .setContentText(body == null ? "" : body)
                .setCategory(Notification.CATEGORY_ALARM)
                .setVisibility(Notification.VISIBILITY_PUBLIC)
                .setOngoing(true)
                .setAutoCancel(false)
                .setShowWhen(true)
                .setFullScreenIntent(fullPi, true)
                .setContentIntent(fullPi)
                .addAction(new Notification.Action.Builder((Icon) null, "Snooze " + snooze + " min",
                        action(c, ACTION_SNOOZE, id, title, body, kind)).build())
                .addAction(new Notification.Action.Builder((Icon) null, "Stop",
                        action(c, ACTION_STOP, id, title, body, kind)).build());
        Notification n = b.build();
        n.flags |= Notification.FLAG_INSISTENT; // keep ringing until Stop or Snooze
        nm.notify(id, n);
    }

    static void stop(Context c, int id) {
        NotificationManager nm = (NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm != null) nm.cancel(id);
        AlarmActivity.finishIfShowing(id);
    }

    static void snooze(Context c, int id, String title, String body, String kind) {
        stop(c, id);
        long at = System.currentTimeMillis() + AlarmStore.snoozeMinutes(c) * 60_000L;
        schedule(c, id, at, title, body, kind);
        try {
            JSONObject a = new JSONObject();
            a.put("id", id);
            a.put("at", at);
            a.put("title", title);
            a.put("body", body);
            a.put("kind", kind);
            AlarmStore.add(c, a);
        } catch (JSONException ignored) {
            // the alarm is armed anyway; it just won't survive a reboot
        }
    }
}
