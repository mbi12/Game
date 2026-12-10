package com.doppel.cleaner;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/** Re-schedule the monthly reminder after a reboot (alarms do not survive reboots). */
public class BootReceiver extends BroadcastReceiver {

    @Override
    public void onReceive(Context c, Intent intent) {
        boolean on = c.getSharedPreferences("doppel", 0).getBoolean("reminder", false);
        if (!on) {
            return;
        }
        MainActivity.scheduleReminder(c);
    }
}
