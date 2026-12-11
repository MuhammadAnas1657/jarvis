package com.anas.jarvis;

import android.app.Activity;
import android.app.KeyguardManager;
import android.content.Intent;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.os.Build;
import android.os.Bundle;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.view.WindowManager;
import android.widget.Button;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.TextView;

import java.lang.ref.WeakReference;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;

/** Full-screen ringing screen (shows over the lock screen), like an alarm clock. */
public class AlarmActivity extends Activity {
    private static WeakReference<AlarmActivity> showing = new WeakReference<>(null);
    private int alarmId;

    static void finishIfShowing(int id) {
        AlarmActivity a = showing.get();
        if (a != null && a.alarmId == id && !a.isFinishing()) a.finish();
    }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        if (Build.VERSION.SDK_INT >= 27) {
            setShowWhenLocked(true);
            setTurnScreenOn(true);
            KeyguardManager km = (KeyguardManager) getSystemService(KEYGUARD_SERVICE);
            if (km != null) km.requestDismissKeyguard(this, null);
        } else {
            getWindow().addFlags(WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED
                    | WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON
                    | WindowManager.LayoutParams.FLAG_DISMISS_KEYGUARD);
        }
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        render(getIntent());
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        render(intent);
    }

    @Override
    protected void onDestroy() {
        if (showing.get() == this) showing = new WeakReference<>(null);
        super.onDestroy();
    }

    private int dp(float v) {
        return Math.round(TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, v, getResources().getDisplayMetrics()));
    }

    private Button button(String label, boolean primary) {
        Button b = new Button(this);
        b.setText(label);
        b.setAllCaps(false);
        b.setTextSize(TypedValue.COMPLEX_UNIT_SP, 20);
        b.setTypeface(Typeface.DEFAULT_BOLD);
        b.setTextColor(primary ? Color.WHITE : 0xFFE7ECFF);
        GradientDrawable bg = new GradientDrawable();
        bg.setCornerRadius(dp(32));
        if (primary) {
            bg.setOrientation(GradientDrawable.Orientation.LEFT_RIGHT);
            bg.setColors(new int[] {0xFF3D8BFF, 0xFF8B5CF6});
        } else {
            bg.setColor(0x00000000);
            bg.setStroke(dp(2), 0xFF262E5E);
        }
        b.setBackground(bg);
        b.setStateListAnimator(null);
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, dp(64));
        lp.topMargin = dp(14);
        b.setLayoutParams(lp);
        return b;
    }

    private TextView text(String s, float sp, int color, boolean bold) {
        TextView t = new TextView(this);
        t.setText(s);
        t.setTextSize(TypedValue.COMPLEX_UNIT_SP, sp);
        t.setTextColor(color);
        t.setGravity(Gravity.CENTER);
        if (bold) t.setTypeface(Typeface.DEFAULT_BOLD);
        return t;
    }

    private void render(Intent intent) {
        showing = new WeakReference<>(this);
        alarmId = intent.getIntExtra(AlarmReceiver.X_ID, 0);
        final String title = intent.getStringExtra(AlarmReceiver.X_TITLE);
        final String body = intent.getStringExtra(AlarmReceiver.X_BODY);
        final String kind = intent.getStringExtra(AlarmReceiver.X_KIND);

        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setGravity(Gravity.CENTER_HORIZONTAL);
        root.setBackgroundColor(0xFF070A1F);
        root.setPadding(dp(28), dp(72), dp(28), dp(40));

        ImageView logo = new ImageView(this);
        logo.setImageResource(R.mipmap.ic_launcher_round);
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(dp(112), dp(112));
        lp.gravity = Gravity.CENTER_HORIZONTAL;
        logo.setLayoutParams(lp);
        root.addView(logo);

        TextView clock = text(new SimpleDateFormat("h:mm", Locale.US).format(new Date()), 76, Color.WHITE, true);
        clock.setPadding(0, dp(28), 0, 0);
        root.addView(clock);
        root.addView(text(new SimpleDateFormat("a  ·  EEEE", Locale.US).format(new Date()), 16, 0xFF8E98C8, false));

        TextView t = text(title == null || title.isEmpty() ? "Jarvis" : title, 28, Color.WHITE, true);
        t.setPadding(0, dp(40), 0, dp(8));
        root.addView(t);
        if (body != null && !body.isEmpty()) root.addView(text(body, 18, 0xFFB9C2EE, false));

        View spacer = new View(this);
        root.addView(spacer, new LinearLayout.LayoutParams(1, 0, 1f));

        Button stop = button("Stop", true);
        stop.setOnClickListener(v -> {
            sendBroadcast(action(AlarmReceiver.ACTION_STOP, title, body, kind));
            finish();
        });
        Button snooze = button("Snooze " + AlarmStore.snoozeMinutes(this) + " min", false);
        snooze.setOnClickListener(v -> {
            sendBroadcast(action(AlarmReceiver.ACTION_SNOOZE, title, body, kind));
            finish();
        });
        root.addView(stop);
        root.addView(snooze);

        Button open = button("Open Jarvis", false);
        open.setOnClickListener(v -> {
            sendBroadcast(action(AlarmReceiver.ACTION_STOP, title, body, kind));
            Intent i = new Intent(this, MainActivity.class);
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            startActivity(i);
            finish();
        });
        root.addView(open);

        setContentView(root);
    }

    private Intent action(String action, String title, String body, String kind) {
        Intent i = new Intent(this, AlarmReceiver.class);
        i.setAction(action);
        i.putExtra(AlarmReceiver.X_ID, alarmId);
        i.putExtra(AlarmReceiver.X_TITLE, title);
        i.putExtra(AlarmReceiver.X_BODY, body);
        i.putExtra(AlarmReceiver.X_KIND, kind);
        return i;
    }

    @Override
    public void onBackPressed() {
        // Like an alarm clock: back does nothing; choose Stop or Snooze.
    }
}
