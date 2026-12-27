package com.ess.notifications;

import com.google.firebase.messaging.FirebaseMessagingService;
import com.google.firebase.messaging.RemoteMessage;

import java.util.HashMap;
import java.util.Map;

/**
 * FirebaseMessagingService subclass for ESS.MultiGameNotifications.
 *
 * Dual-mode registration fidelity:
 * - Implements `onRegistered(String installationId)` and `onUnregistered(String installationId)`
 *   for Firebase Android `firebase-messaging >= 25.1.0` (BoM 35.3.0 -> 26.0.3) FID mode.
 *   Note: `@Override` is intentionally omitted on `onRegistered` / `onUnregistered` so this single
 *   source file compiles cleanly against both BoM 35.3.0+ and legacy firebase-messaging < 25.1.0,
 *   while Android's virtual dispatch invokes them at runtime on firebase-messaging >= 25.1.0.
 * - Implements `onNewToken(String token)` strictly for games NOT opted into FID mode, emitting
 *   explicitly typed `"FCM_TOKEN"` (never mislabeling an FCM token as an FID).
 */
public class ESSFirebaseMessagingService extends FirebaseMessagingService {

    /**
     * Invoked by Firebase Android SDK >= 25.1.0 when `firebase_messaging_installation_id_enabled = true`.
     */
    public void onRegistered(String installationId) {
        if (installationId == null || installationId.trim().isEmpty()) {
            return;
        }
        ESSAndroidNotificationBridge.onServiceRegistration(
                getApplicationContext(),
                installationId.trim(),
                "FID");
    }

    /**
     * Invoked by Firebase Android SDK >= 25.1.0 when an app installation is unregistered from FCM.
     */
    public void onUnregistered(String installationId) {
        ESSAndroidNotificationBridge.onServiceUnregistered(
                getApplicationContext(),
                "FCM_FID_UNREGISTERED");
    }

    /**
     * Zero-arg fallback signature for unregistration cleanup where supported.
     */
    public void onUnregistered() {
        ESSAndroidNotificationBridge.onServiceUnregistered(
                getApplicationContext(),
                "FCM_UNREGISTERED");
    }

    /**
     * Legacy token callback. Ignored if FID mode is enabled in AndroidManifest.xml so FID and
     * FCM_TOKEN registrations are never mixed or mislabeled.
     */
    @Override
    public void onNewToken(String token) {
        super.onNewToken(token);
        if (ESSAndroidNotificationBridge.isFidRegistrationModeEnabled(getApplicationContext())) {
            return;
        }
        if (token == null || token.trim().isEmpty()) {
            return;
        }
        ESSAndroidNotificationBridge.onServiceRegistration(
                getApplicationContext(),
                token.trim(),
                "FCM_TOKEN");
    }

    @Override
    public void onMessageReceived(RemoteMessage remoteMessage) {
        super.onMessageReceived(remoteMessage);
        if (remoteMessage == null) {
            return;
        }

        Map<String, String> data = new HashMap<String, String>();
        Map<String, String> rawData = remoteMessage.getData();
        if (rawData != null) {
            data.putAll(rawData);
        }

        String msgId = remoteMessage.getMessageId();
        if (msgId != null && !msgId.trim().isEmpty() && !data.containsKey("google.message_id")) {
            data.put("google.message_id", msgId.trim());
        }

        String title = "";
        String body = "";
        String channelId = data.get("channelId");
        if (channelId == null || channelId.trim().isEmpty()) {
            channelId = data.get("channel_id");
        }

        RemoteMessage.Notification notification = remoteMessage.getNotification();
        if (notification != null) {
            if (notification.getTitle() != null) {
                title = notification.getTitle();
            }
            if (notification.getBody() != null) {
                body = notification.getBody();
            }
            if ((channelId == null || channelId.trim().isEmpty()) && notification.getChannelId() != null) {
                channelId = notification.getChannelId();
            }
            if (notification.getImageUrl() != null) {
                String imgStr = notification.getImageUrl().toString();
                if (imgStr != null && !imgStr.trim().isEmpty()) {
                    if (!data.containsKey("imageUrl")) {
                        data.put("imageUrl", imgStr.trim());
                    }
                    if (!data.containsKey("image_url")) {
                        data.put("image_url", imgStr.trim());
                    }
                }
            }
        }

        if (title.isEmpty() && data.containsKey("title")) {
            title = data.get("title");
        }
        if (body.isEmpty() && data.containsKey("body")) {
            body = data.get("body");
        }

        boolean inForeground = ESSAndroidNotificationBridge.isAppInForeground(getApplicationContext());
        if (inForeground) {
            // Deliver straight to Unity in foreground without posting a duplicate system tray alert
            ESSAndroidNotificationBridge.emitMessage(title, body, true, false, data);
        } else {
            // Background/terminated data-only message: record native receipt immediately and display alert
            String campaignId = data.containsKey("campaignId") ? data.get("campaignId") : data.get("campaign_id");
            ESSAndroidNotificationBridge.reportNativeTelemetryAsync(
                    getApplicationContext(),
                    campaignId,
                    msgId,
                    "notification_received");
            ESSAndroidNotificationBridge.showBackgroundSystemNotification(
                    getApplicationContext(),
                    title,
                    body,
                    channelId,
                    data);
        }
    }
}
