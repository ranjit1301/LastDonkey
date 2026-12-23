package com.lastdonkey.game;

import android.Manifest;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.os.Build;
import androidx.annotation.NonNull;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.content.ContextCompat;
import com.google.firebase.messaging.FirebaseMessagingService;
import com.google.firebase.messaging.RemoteMessage;
import java.util.Map;

public class LastDonkeyFirebaseMessagingService extends FirebaseMessagingService {
    public static final String CHANNEL_ID = "last_donkey_announcements";
    public static final String PREFS_NAME = "last_donkey_fcm_prefs";
    public static final String KEY_PENDING_FCM_TOKEN = "pending_fcm_token";

    public static void ensureNotificationChannel(@NonNull Context context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) {
            return;
        }
        final NotificationManager manager = context.getSystemService(NotificationManager.class);
        if (manager == null) {
            return;
        }
        if (manager.getNotificationChannel(CHANNEL_ID) != null) {
            return;
        }
        final NotificationChannel channel = new NotificationChannel(
            CHANNEL_ID,
            "Announcements & Updates",
            NotificationManager.IMPORTANCE_DEFAULT
        );
        channel.setDescription("Last Donkey announcements, events, and player notifications.");
        channel.setShowBadge(true);
        manager.createNotificationChannel(channel);
    }

    @Override
    public void onNewToken(@NonNull String token) {
        super.onNewToken(token);
        if (token.trim().isEmpty()) {
            return;
        }
        final SharedPreferences prefs = getSharedPreferences(PREFS_NAME, MODE_PRIVATE);
        prefs.edit().putString(KEY_PENDING_FCM_TOKEN, token.trim()).apply();
        MainActivity.dispatchFcmTokenIfActive(token.trim());
    }

    @Override
    public void onMessageReceived(@NonNull RemoteMessage remoteMessage) {
        super.onMessageReceived(remoteMessage);
        // Never interrupt active gameplay, timers, or chat when the app is in foreground.
        if (MainActivity.isActivityInForeground()) {
            final RemoteMessage.Notification notif = remoteMessage.getNotification();
            final Map<String, String> data = remoteMessage.getData();
            final String title = notif != null && notif.getTitle() != null
                ? notif.getTitle()
                : (data.get("title") != null ? data.get("title") : "");
            final String body = notif != null && notif.getBody() != null
                ? notif.getBody()
                : (data.get("body") != null ? data.get("body") : "");
            MainActivity.dispatchSilentForegroundNotification(title, body);
            return;
        }

        if (
            Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
            ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS) !=
                PackageManager.PERMISSION_GRANTED
        ) {
            return;
        }

        final RemoteMessage.Notification notif = remoteMessage.getNotification();
        final Map<String, String> data = remoteMessage.getData();
        final String title = notif != null && notif.getTitle() != null
            ? notif.getTitle()
            : (data.get("title") != null ? data.get("title") : "Last Donkey");
        final String body = notif != null && notif.getBody() != null
            ? notif.getBody()
            : (data.get("body") != null ? data.get("body") : "");
        if (body.trim().isEmpty()) {
            return;
        }

        ensureNotificationChannel(this);

        final Intent intent = new Intent(this, MainActivity.class);
        intent.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        intent.putExtra("openNotifications", true);

        final int flags = Build.VERSION.SDK_INT >= Build.VERSION_CODES.M
            ? PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
            : PendingIntent.FLAG_UPDATE_CURRENT;
        final PendingIntent pendingIntent = PendingIntent.getActivity(this, 0, intent, flags);

        final NotificationCompat.Builder builder = new NotificationCompat.Builder(this, CHANNEL_ID)
            .setSmallIcon(R.mipmap.ic_launcher)
            .setContentTitle(title)
            .setContentText(body)
            .setStyle(new NotificationCompat.BigTextStyle().bigText(body))
            .setPriority(NotificationCompat.PRIORITY_DEFAULT)
            .setAutoCancel(true)
            .setContentIntent(pendingIntent);

        try {
            final int notificationId = (int) (System.currentTimeMillis() & 0x7fffffff);
            NotificationManagerCompat.from(this).notify(notificationId, builder.build());
        } catch (SecurityException ignored) {
            // Permission revoked between check and notify.
        }
    }
}
