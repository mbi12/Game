package com.doppel.cleaner;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.Context;
import android.content.Intent;
import android.os.Environment;
import android.os.StatFs;
import android.widget.RemoteViews;

import org.json.JSONObject;

import java.io.File;
import java.io.FileInputStream;
import java.nio.charset.StandardCharsets;

/** Home-screen widget: free space + last cleaned amount, tap to open Doppel. */
public class DoppelWidget extends AppWidgetProvider {

    @Override
    public void onUpdate(Context c, AppWidgetManager mgr, int[] ids) {
        String free = "…";
        String cleaned = "";
        try {
            StatFs st = new StatFs(Environment.getDataDirectory().getAbsolutePath());
            free = human(st.getAvailableBytes());
        } catch (Exception ignored) {
        }
        try {
            File f = new File(c.getFilesDir(), "doppel-widget.json");
            if (f.exists()) {
                byte[] b = new byte[(int) f.length()];
                try (FileInputStream in = new FileInputStream(f)) {
                    in.read(b);
                }
                JSONObject o = new JSONObject(new String(b, StandardCharsets.UTF_8));
                long lc = o.optLong("last_clean", 0);
                if (lc > 0) {
                    cleaned = "\nCleaned " + human(lc);
                }
            }
        } catch (Exception ignored) {
        }
        for (int id : ids) {
            RemoteViews v = new RemoteViews(c.getPackageName(), R.layout.widget);
            v.setTextViewText(R.id.widget_free, "Free: " + free + cleaned);
            Intent i = new Intent(c, MainActivity.class);
            v.setOnClickPendingIntent(R.id.widget_root,
                    PendingIntent.getActivity(c, 0, i, PendingIntent.FLAG_IMMUTABLE));
            mgr.updateAppWidget(id, v);
        }
    }

    private static String human(long bytes) {
        if (bytes >= 1L << 30) {
            return String.format(java.util.Locale.US, "%.1f GB", bytes / (double) (1L << 30));
        }
        if (bytes >= 1L << 20) {
            return String.format(java.util.Locale.US, "%.1f MB", bytes / (double) (1L << 20));
        }
        if (bytes >= 1L << 10) {
            return String.format(java.util.Locale.US, "%.0f KB", bytes / (double) (1L << 10));
        }
        return bytes + " B";
    }
}
