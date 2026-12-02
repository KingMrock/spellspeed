// Spellspeed for Android, GPL-3.0-only.
package com.spellspeed.app;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.IBinder;

/**
 * Keeps DuelingBook's duel server connection open while the app is in the background (user, 2026-11-23: switching to
 * another app logged them off with "Error 1006, Lost Connection"). Observed on the user's Xiaomi phone (Android 17,
 * HyperOS): about 5 s after the app leaves the screen, Android destroys a background app's live TCP sockets, and
 * HyperOS freezes the app 4 s later. A foreground service keeps the app out of that background state. It runs only
 * while the app is off screen and the page is connected (MainActivity.onPause/onResume and Bridge.connected), and
 * shows an ongoing notification where notifications are allowed; tapping it brings the app back.
 */
public class KeepConnection extends Service {
  static final String CHANNEL = "connection";
  static final int ID = 1;

  static void start(Context context) {
    try {
      Intent intent = new Intent(context, KeepConnection.class);
      if (Build.VERSION.SDK_INT >= 26) context.startForegroundService(intent); else context.startService(intent);
    } catch (RuntimeException e) {
      // Android refuses a foreground service started from the background: the connection drops as before.
    }
  }

  static void stop(Context context) {
    try { context.stopService(new Intent(context, KeepConnection.class)); } catch (RuntimeException e) {}
  }

  @Override public int onStartCommand(Intent intent, int flags, int startId) {
    NotificationManager manager = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
    if (Build.VERSION.SDK_INT >= 26 && manager.getNotificationChannel(CHANNEL) == null) {
      NotificationChannel channel = new NotificationChannel(CHANNEL, "DuelingBook connection", NotificationManager.IMPORTANCE_LOW);
      channel.setDescription("Shown while Spellspeed keeps you connected to DuelingBook in the background.");
      channel.setShowBadge(false);
      manager.createNotificationChannel(channel);
    }
    Intent open = new Intent(this, MainActivity.class).setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_REORDER_TO_FRONT);
    PendingIntent tap = PendingIntent.getActivity(this, 0, open, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    Notification.Builder builder = Build.VERSION.SDK_INT >= 26 ? new Notification.Builder(this, CHANNEL) : new Notification.Builder(this);
    Notification notification = builder.setSmallIcon(android.R.drawable.stat_notify_sync_noanim)
      .setContentTitle("Still connected to DuelingBook")
      .setContentText("Tap to go back to Spellspeed.")
      .setContentIntent(tap).setOngoing(true).setShowWhen(false).build();
    try {
      if (Build.VERSION.SDK_INT >= 34) startForeground(ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE);
      else startForeground(ID, notification);
    } catch (RuntimeException e) {
      stopSelf();
    }
    return START_NOT_STICKY;
  }

  // Swiping the app away from Recents ends the connection anyway: no service left behind.
  @Override public void onTaskRemoved(Intent rootIntent) { stopSelf(); }

  @Override public IBinder onBind(Intent intent) { return null; }
}
