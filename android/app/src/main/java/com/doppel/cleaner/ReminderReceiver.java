package com.doppel.cleaner;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.os.Build;

/** Monthly "check for duplicates" reminder notification. */
public class ReminderReceiver extends BroadcastReceiver {

    @Override
    public void onReceive(Context c, Intent intent) {
        Intent i = new Intent(c, MainActivity.class);
        PendingIntent pi = PendingIntent.getActivity(c, 0, i, PendingIntent.FLAG_IMMUTABLE);
        NotificationManager nm =
                (NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null) {
            return;
        }
        if (Build.VERSION.SDK_INT >= 26) {
            nm.createNotificationChannel(new NotificationChannel("doppel",
                    "Doppel reminders", NotificationManager.IMPORTANCE_DEFAULT));
        }
        Notification.Builder b = new Notification.Builder(c)
                .setSmallIcon(R.drawable.ic_launcher)
                .setContentTitle("Doppel check-up")
                .setContentText("Time to check for duplicates and free up space.")
                .setContentIntent(pi)
                .setAutoCancel(true);
        if (Build.VERSION.SDK_INT >= 26) {
            b.setChannelId("doppel");
        }
        nm.notify(42, b.build());
    }
}
