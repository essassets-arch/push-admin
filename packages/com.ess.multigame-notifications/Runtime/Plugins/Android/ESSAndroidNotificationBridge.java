package com.ess.notifications;

import android.app.Activity;
import android.app.ActivityManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageManager;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.util.Log;

import com.google.android.gms.tasks.OnCompleteListener;
import com.google.android.gms.tasks.Task;
import com.google.firebase.messaging.FirebaseMessaging;
import com.unity3d.player.UnityPlayer;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.lang.reflect.Method;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicInteger;

/**
 * Native Android bridge for ESS.MultiGameNotifications.
 *
 * Responsibilities:
 * - Supports Firebase Android FID registration (firebase-messaging >= 25.1.0 / BoM 35.3.0
 *   with `firebase_messaging_installation_id_enabled = true`) via FirebaseMessaging.register()
 *   and ESSFirebaseMessagingService.onRegistered(String installationId).
 * - Cleanly supports legacy FCM token mode ONLY when `firebase_messaging_installation_id_enabled`
 *   is NOT enabled in AndroidManifest.xml, explicitly tagging it as "FCM_TOKEN" (never mislabeling
 *   an FCM token as an FID).
 * - Handles Android 13+ POST_NOTIFICATIONS runtime permissions safely without blocking gameplay.
 * - Creates the game's default notification channel on Android 8.0+ (API 26+).
 * - Buffers cold-start registrations/messages until Unity's ESSNotificationManager initializes.
 * - Redacts sensitive identifiers (FIDs / FCM tokens) in all Logcat output.
 */
public final class ESSAndroidNotificationBridge {

    private static final String TAG = "ESS.Notifications";
    private static final String PREFS_NAME = "ess_multigame_notifications_bridge";
    private static final String KEY_PERM_REQUESTED = "perm_requested_v1";
    private static final String KEY_CACHED_ID = "cached_reg_id_v1";
    private static final String KEY_CACHED_TYPE = "cached_reg_type_v1";
    private static final String KEY_TELEMETRY_URL = "telemetry_url_v1";
    private static final String KEY_TELEMETRY_INSTALL_UUID = "telemetry_install_uuid_v1";
    private static final String KEY_TELEMETRY_PKG = "telemetry_pkg_v1";
    private static final String KEY_TELEMETRY_CRED = "telemetry_scoped_cred_v1";
    private static final String META_FID_ENABLED = "firebase_messaging_installation_id_enabled";
    private static final String META_DEFAULT_CHANNEL = "com.google.firebase.messaging.default_notification_channel_id";
    private static final String EXTRA_OPENED_FROM_TAP = "ess_opened_from_tap";
    private static final int REQUEST_CODE_POST_NOTIFICATIONS = 40388;
    private static final int IMAGE_CONNECT_TIMEOUT_MS = 5000;
    private static final int IMAGE_READ_TIMEOUT_MS = 5000;
    private static final int IMAGE_MAX_BYTES = 4 * 1024 * 1024;
    private static final int IMAGE_MAX_DIMENSION = 1024;

    private static final AtomicInteger NOTIFICATION_ID_SEQ = new AtomicInteger(1000);
    private static final ExecutorService IMAGE_EXECUTOR = Executors.newFixedThreadPool(2);

    private static volatile boolean sInitialized = false;
    private static volatile boolean sAppCheckInstalled = false;
    private static volatile String sAppCheckProviderName = "None";
    private static volatile boolean sDebugLogging = false;
    private static volatile String sUnityGameObject = "ESSNotificationManager";
    private static volatile String sChannelId = "ess_general_alerts";
    private static volatile String sChannelName = "Game Alerts & Rewards";
    private static volatile String sChannelDescription = "Game updates, rewards, and announcements.";

    private static volatile String sPendingRegistrationJson = null;
    private static volatile String sPendingUnregistrationReason = null;
    private static volatile String sLastConsumedLaunchKey = null;
    private static volatile boolean sPermissionPromptInFlight = false;
    private static volatile String sLastEmittedPermission = null;

    private ESSAndroidNotificationBridge() {
    }

    /**
     * Called from Unity C# (AndroidNativeFidPushProvider.InitializeAsync).
     */
    public static synchronized void initialize(
            String unityCallbackGameObjectName,
            String defaultChannelId,
            String defaultChannelName,
            String defaultChannelDescription,
            boolean debugLogging) {

        if (unityCallbackGameObjectName != null && !unityCallbackGameObjectName.trim().isEmpty()) {
            sUnityGameObject = unityCallbackGameObjectName.trim();
        }
        if (defaultChannelId != null && !defaultChannelId.trim().isEmpty()) {
            sChannelId = defaultChannelId.trim();
        }
        if (defaultChannelName != null && !defaultChannelName.trim().isEmpty()) {
            sChannelName = defaultChannelName.trim();
        }
        if (defaultChannelDescription != null) {
            sChannelDescription = defaultChannelDescription.trim();
        }
        sDebugLogging = debugLogging;
        sInitialized = true;

        Context ctx = getApplicationContextSafe();
        if (ctx != null) {
            String manifestChannel = getDefaultNotificationChannelMetadata();
            if (manifestChannel != null && !manifestChannel.trim().isEmpty()) {
                sChannelId = manifestChannel.trim();
            }
            ensureNotificationChannel(ctx, sChannelId, sChannelName, sChannelDescription);
        }

        logDebug("Bridge initialized (pkg=" + getRuntimePackageName()
                + ", channel=" + sChannelId
                + ", fidMode=" + isFidRegistrationModeEnabled(ctx) + ").");

        // Flush any registration or revocation that arrived before Unity finished startup
        if (sPendingUnregistrationReason != null) {
            String reason = sPendingUnregistrationReason;
            sPendingUnregistrationReason = null;
            sendToUnity("OnNativeRegistrationRevoked", reason);
        }

        if (sPendingRegistrationJson != null) {
            String json = sPendingRegistrationJson;
            sPendingRegistrationJson = null;
            sendToUnity("OnNativeRegistrationReceived", json);
        } else if (ctx != null) {
            flushCachedRegistrationFromPrefs(ctx);
        }
    }

    /**
     * Persists HTTPS telemetry endpoint + scoped installation credential in private SharedPreferences
     * so background/terminated Android FCM message deliveries can record `notification_received`
     * and `notification_displayed` even when Unity is not running.
     */
    public static void configureNativeTelemetry(
            String telemetryUrl,
            String installationUuid,
            String packageName,
            String scopedCredential) {
        Context ctx = getApplicationContextSafe();
        if (ctx == null) {
            return;
        }
        SharedPreferences prefs = ctx.getApplicationContext()
                .getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        SharedPreferences.Editor ed = prefs.edit();
        if (telemetryUrl != null && !telemetryUrl.trim().isEmpty()) {
            ed.putString(KEY_TELEMETRY_URL, telemetryUrl.trim());
        }
        if (installationUuid != null && !installationUuid.trim().isEmpty()) {
            ed.putString(KEY_TELEMETRY_INSTALL_UUID, installationUuid.trim());
        }
        if (packageName != null && !packageName.trim().isEmpty()) {
            ed.putString(KEY_TELEMETRY_PKG, packageName.trim());
        }
        if (scopedCredential != null && !scopedCredential.trim().isEmpty()) {
            ed.putString(KEY_TELEMETRY_CRED, scopedCredential.trim());
        }
        ed.apply();
    }

    /**
     * Fire-and-forget native Android HTTPS telemetry reporter for background/terminated FCM handling.
     * Strictly uses HTTPS, bounded 5s timeout, off main thread, and never logs credentials or raw tokens.
     */
    static void reportNativeTelemetryAsync(
            final Context ctx,
            final String campaignId,
            final String notificationId,
            final String eventType) {
        if (ctx == null || campaignId == null || campaignId.trim().isEmpty()
                || eventType == null || eventType.trim().isEmpty()) {
            return;
        }
        final Context appCtx = ctx.getApplicationContext();
        SharedPreferences prefs = appCtx.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        final String urlStr = prefs.getString(KEY_TELEMETRY_URL, "");
        final String installUuid = prefs.getString(KEY_TELEMETRY_INSTALL_UUID, "");
        final String pkg = prefs.getString(KEY_TELEMETRY_PKG, appCtx.getPackageName());
        final String cred = prefs.getString(KEY_TELEMETRY_CRED, "");

        if (urlStr == null || !isSafePublicHttpsUrl(urlStr)
                || installUuid == null || installUuid.trim().isEmpty()
                || cred == null || cred.trim().isEmpty()) {
            return;
        }

        IMAGE_EXECUTOR.execute(new Runnable() {
            @Override
            public void run() {
                HttpURLConnection conn = null;
                try {
                    JSONObject body = new JSONObject();
                    body.put("campaignId", campaignId.trim());
                    body.put("installationUuid", installUuid.trim());
                    body.put("packageName", pkg != null ? pkg.trim() : appCtx.getPackageName());
                    body.put("eventType", eventType.trim());
                    body.put("payloadVersion", "1");
                    if (notificationId != null && !notificationId.trim().isEmpty()) {
                        body.put("notificationId", notificationId.trim());
                    }

                    byte[] bytes = body.toString().getBytes("UTF-8");
                    URL url = new URL(urlStr);
                    conn = (HttpURLConnection) url.openConnection();
                    conn.setConnectTimeout(IMAGE_CONNECT_TIMEOUT_MS);
                    conn.setReadTimeout(IMAGE_READ_TIMEOUT_MS);
                    conn.setRequestMethod("POST");
                    conn.setDoOutput(true);
                    conn.setRequestProperty("Content-Type", "application/json; charset=utf-8");
                    conn.setRequestProperty("Accept", "application/json");
                    conn.setRequestProperty("Authorization", "Bearer " + cred.trim());
                    conn.setRequestProperty("X-ESS-SDK-Version", "1.4.1");
                    conn.getOutputStream().write(bytes);
                    conn.getOutputStream().flush();
                    conn.getResponseCode();
                } catch (Throwable ignored) {
                    // Best-effort native telemetry must never interrupt background notification delivery
                } finally {
                    if (conn != null) {
                        conn.disconnect();
                    }
                }
            }
        });
    }

    /**
     * Returns the value of com.google.firebase.messaging.default_notification_channel_id from AndroidManifest metadata,
     * or empty string if not declared.
     */
    public static String getDefaultNotificationChannelMetadata() {
        Context ctx = getApplicationContextSafe();
        if (ctx == null) {
            return "";
        }
        try {
            ApplicationInfo appInfo = ctx.getPackageManager().getApplicationInfo(
                    ctx.getPackageName(), PackageManager.GET_META_DATA);
            if (appInfo != null && appInfo.metaData != null) {
                String value = appInfo.metaData.getString(META_DEFAULT_CHANNEL, "");
                return value != null ? value.trim() : "";
            }
        } catch (Throwable ignored) {
        }
        return "";
    }

    /**
     * Installs Firebase App Check with PlayIntegrityAppCheckProviderFactory (default for production Play Store builds).
     * Uses reflection so games remain cleanly decoupled and never crash if App Check is not bundled yet.
     * DebugAppCheckProviderFactory is ONLY ever considered if BOTH allowDebugInDebuggableBuild == true
     * AND the Android APK carries ApplicationInfo.FLAG_DEBUGGABLE (strictly impossible on Release Play Store builds).
     */
    public static synchronized boolean initializeAppCheck(boolean allowDebugInDebuggableBuild) {
        if (sAppCheckInstalled) {
            return true;
        }

        Context ctx = getApplicationContextSafe();
        if (ctx == null) {
            return false;
        }

        try {
            Class<?> appCheckClass = Class.forName("com.google.firebase.appcheck.FirebaseAppCheck");
            Method getInstance = appCheckClass.getMethod("getInstance");
            Object appCheck = getInstance.invoke(null);
            if (appCheck == null) {
                return false;
            }

            boolean isDebuggableApk = (ctx.getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0;
            Object factory = null;
            String providerName = "None";

            if (allowDebugInDebuggableBuild && isDebuggableApk) {
                try {
                    Class<?> debugFactoryClass = Class.forName("com.google.firebase.appcheck.debug.DebugAppCheckProviderFactory");
                    factory = debugFactoryClass.getMethod("getInstance").invoke(null);
                    providerName = "Debug";
                } catch (Throwable ignored) {
                    // Fall back to PlayIntegrity below
                }
            }

            if (factory == null) {
                Class<?> playFactoryClass = Class.forName("com.google.firebase.appcheck.playintegrity.PlayIntegrityAppCheckProviderFactory");
                factory = playFactoryClass.getMethod("getInstance").invoke(null);
                providerName = "PlayIntegrity";
            }

            Class<?> factoryInterface = Class.forName("com.google.firebase.appcheck.AppCheckProviderFactory");
            Method installMethod = appCheckClass.getMethod("installAppCheckProviderFactory", factoryInterface);
            installMethod.invoke(appCheck, factory);

            sAppCheckInstalled = true;
            sAppCheckProviderName = providerName;
            logDebug("Firebase App Check initialized cleanly (provider=" + providerName + ").");
            return true;
        } catch (ClassNotFoundException cnfe) {
            sAppCheckProviderName = "Unavailable";
            logDebug("Firebase App Check SDK not bundled in APK (" + cnfe.getMessage() + ").");
            return false;
        } catch (Throwable t) {
            sAppCheckProviderName = "InitError";
            logWarn("Firebase App Check initialization failed safely: " + t.getMessage());
            return false;
        }
    }

    public static boolean isAppCheckAvailable() {
        return sAppCheckInstalled;
    }

    public static String getAppCheckProviderName() {
        return sAppCheckProviderName != null ? sAppCheckProviderName : "None";
    }

    /**
     * Asynchronously fetches a Firebase App Check JWT token and delivers it to Unity via OnNativeAppCheckTokenResult.
     * NEVER logs the raw JWT token value.
     */
    @SuppressWarnings({"unchecked", "rawtypes"})
    public static void requestAppCheckToken(final String requestId, final boolean forceRefresh) {
        final String safeReqId = requestId != null ? requestId : "";
        try {
            if (!sAppCheckInstalled) {
                initializeAppCheck(false);
            }
            if (!sAppCheckInstalled) {
                sendAppCheckResult(safeReqId, false, "", 0L, sAppCheckProviderName, "APP_CHECK_UNAVAILABLE");
                return;
            }

            Class<?> appCheckClass = Class.forName("com.google.firebase.appcheck.FirebaseAppCheck");
            Object appCheck = appCheckClass.getMethod("getInstance").invoke(null);
            Method getTokenMethod = appCheckClass.getMethod("getAppCheckToken", boolean.class);
            Object taskObj = getTokenMethod.invoke(appCheck, forceRefresh);

            if (taskObj instanceof Task) {
                Task task = (Task) taskObj;
                task.addOnCompleteListener(new OnCompleteListener() {
                    @Override
                    public void onComplete(Task completed) {
                        if (completed != null && completed.isSuccessful() && completed.getResult() != null) {
                            try {
                                Object tokenResult = completed.getResult();
                                String jwt = (String) tokenResult.getClass().getMethod("getToken").invoke(tokenResult);
                                Long expMs = (Long) tokenResult.getClass().getMethod("getExpireTimeMillis").invoke(tokenResult);
                                long exp = expMs != null ? expMs : 0L;
                                if (jwt != null && !jwt.trim().isEmpty()) {
                                    logDebug("Firebase App Check token acquired (provider=" + sAppCheckProviderName
                                            + ", len=" + jwt.length() + ").");
                                    sendAppCheckResult(safeReqId, true, jwt, exp, sAppCheckProviderName, "");
                                    return;
                                }
                                sendAppCheckResult(safeReqId, false, "", 0L, sAppCheckProviderName, "EMPTY_APP_CHECK_TOKEN");
                            } catch (Throwable ex) {
                                sendAppCheckResult(safeReqId, false, "", 0L, sAppCheckProviderName,
                                        "TOKEN_PARSE_ERROR: " + ex.getMessage());
                            }
                        } else {
                            Exception err = completed != null ? completed.getException() : null;
                            String msg = err != null && err.getMessage() != null ? err.getMessage() : "APP_CHECK_FETCH_FAILED";
                            logWarn("Firebase App Check token request failed safely (" + sAppCheckProviderName + "): " + msg);
                            sendAppCheckResult(safeReqId, false, "", 0L, sAppCheckProviderName, msg);
                        }
                    }
                });
            } else {
                sendAppCheckResult(safeReqId, false, "", 0L, sAppCheckProviderName, "UNEXPECTED_TASK_RESULT");
            }
        } catch (Throwable t) {
            logWarn("requestAppCheckToken error: " + t.getMessage());
            sendAppCheckResult(safeReqId, false, "", 0L, sAppCheckProviderName, t.getMessage());
        }
    }

    private static void sendAppCheckResult(
            String requestId,
            boolean ok,
            String token,
            long expireTimeMs,
            String provider,
            String error) {
        try {
            JSONObject obj = new JSONObject();
            obj.put("requestId", requestId != null ? requestId : "");
            obj.put("ok", ok);
            obj.put("token", token != null ? token : "");
            obj.put("expireTimeMs", expireTimeMs);
            obj.put("provider", provider != null ? provider : "None");
            obj.put("error", error != null ? error : "");
            sendToUnity("OnNativeAppCheckTokenResult", obj.toString());
        } catch (Throwable ignored) {
        }
    }

    /**
     * Returns the true OS-verified Android application package name from Context.getPackageName().
     */
    public static String getRuntimePackageName() {
        Context ctx = getApplicationContextSafe();
        return ctx != null ? ctx.getPackageName() : "";
    }

    /**
     * Returns "GRANTED", "DENIED", "NOT_DETERMINED", or "UNKNOWN".
     * Never falsely reports "DENIED" while the Android 13+ system permission dialog is still open on screen.
     */
    public static String getNotificationPermissionState() {
        Context ctx = getApplicationContextSafe();
        if (ctx == null) {
            return "UNKNOWN";
        }

        boolean osEnabled = areNotificationsEnabledSafe(ctx);
        if (Build.VERSION.SDK_INT < 33) {
            sPermissionPromptInFlight = false;
            return osEnabled ? "GRANTED" : "DENIED";
        }

        int grant = ctx.checkSelfPermission("android.permission.POST_NOTIFICATIONS");
        if (grant == PackageManager.PERMISSION_GRANTED) {
            sPermissionPromptInFlight = false;
            return osEnabled ? "GRANTED" : "DENIED";
        }

        // While the OS prompt is actively displayed, do not prematurely record DENIED before the player taps Allow.
        if (sPermissionPromptInFlight) {
            return "NOT_DETERMINED";
        }

        SharedPreferences prefs = ctx.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        boolean wasRequested = prefs.getBoolean(KEY_PERM_REQUESTED, false);
        return wasRequested ? "DENIED" : "NOT_DETERMINED";
    }

    /**
     * Called by Unity OnApplicationFocus(true) / OnApplicationPause(false) once the host window regains focus
     * after a translucent Android 13+ permission dialog or OS Settings visit, immediately syncing GRANTED/DENIED.
     */
    public static void notifyHostFocusRegained() {
        sPermissionPromptInFlight = false;
        String current = getNotificationPermissionState();
        if (!current.equals(sLastEmittedPermission)) {
            sLastEmittedPermission = current;
            if (sInitialized) {
                sendToUnity("OnNativePermissionChanged", current);
            }
        }
    }

    /**
     * Requests Android 13+ POST_NOTIFICATIONS safely on the UI thread without blocking gameplay.
     */
    public static void requestNotificationPermission() {
        final Activity activity = getCurrentActivitySafe();
        if (activity == null) {
            logWarn("Cannot request POST_NOTIFICATIONS: Unity currentActivity is null.");
            return;
        }

        if (Build.VERSION.SDK_INT < 33) {
            String state = getNotificationPermissionState();
            sLastEmittedPermission = state;
            sendToUnity("OnNativePermissionChanged", state);
            return;
        }

        if (activity.checkSelfPermission("android.permission.POST_NOTIFICATIONS")
                == PackageManager.PERMISSION_GRANTED) {
            String state = getNotificationPermissionState();
            sLastEmittedPermission = state;
            sendToUnity("OnNativePermissionChanged", state);
            return;
        }

        sPermissionPromptInFlight = true;
        SharedPreferences prefs = activity.getApplicationContext()
                .getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        prefs.edit().putBoolean(KEY_PERM_REQUESTED, true).apply();

        activity.runOnUiThread(new Runnable() {
            @Override
            public void run() {
                try {
                    activity.requestPermissions(
                            new String[]{"android.permission.POST_NOTIFICATIONS"},
                            REQUEST_CODE_POST_NOTIFICATIONS);
                    // Fallback re-checks for Android 13-17 devices whose translucent prompt does not trigger onPause
                    Handler mainHandler = new Handler(Looper.getMainLooper());
                    Runnable pollGrant = new Runnable() {
                        @Override
                        public void run() {
                            Context appCtx = getApplicationContextSafe();
                            if (appCtx != null
                                    && appCtx.checkSelfPermission("android.permission.POST_NOTIFICATIONS")
                                    == PackageManager.PERMISSION_GRANTED) {
                                notifyHostFocusRegained();
                            }
                        }
                    };
                    mainHandler.postDelayed(pollGrant, 2000L);
                    mainHandler.postDelayed(pollGrant, 5000L);
                } catch (Throwable t) {
                    sPermissionPromptInFlight = false;
                    logWarn("POST_NOTIFICATIONS request threw: " + t.getMessage());
                }
            }
        });
    }

    /**
     * Requests the active Firebase registration identity strictly matching the manifest configuration:
     * - When `firebase_messaging_installation_id_enabled = true`: invokes FirebaseMessaging.register()
     *   (never calling the disabled legacy getToken() API!). Result arrives in onRegistered(fid).
     * - When `firebase_messaging_installation_id_enabled = false` (or absent): invokes getToken()
     *   and emits explicitly typed "FCM_TOKEN" (never mislabeled as "FID").
     */
    public static void requestRegistration() {
        final Context ctx = getApplicationContextSafe();
        if (ctx == null) {
            logWarn("requestRegistration skipped: Android context unavailable.");
            return;
        }

        boolean fidMode = isFidRegistrationModeEnabled(ctx);
        try {
            FirebaseMessaging fm = FirebaseMessaging.getInstance();
            if (fidMode) {
                logDebug("FID mode enabled in manifest; invoking FirebaseMessaging.register().");
                boolean invoked = invokeFirebaseRegisterReflective(fm);
                if (!invoked) {
                    logWarn("FirebaseMessaging.register() method not found on runtime FirebaseMessaging class. "
                            + "Upgrade firebase-messaging to >= 25.1.0 (BoM 35.3.0 -> 26.0.3) or disable "
                            + META_FID_ENABLED + ".");
                }
            } else {
                logDebug("Legacy FCM token mode active; invoking FirebaseMessaging.getToken().");
                fm.getToken().addOnCompleteListener(new OnCompleteListener<String>() {
                    @Override
                    public void onComplete(Task<String> task) {
                        if (task == null || !task.isSuccessful()) {
                            String err = (task != null && task.getException() != null)
                                    ? task.getException().getMessage()
                                    : "unknown error";
                            logWarn("FirebaseMessaging.getToken() failed: " + err);
                            return;
                        }
                        String token = task.getResult();
                        if (token != null && !token.trim().isEmpty()) {
                            onServiceRegistration(ctx, token.trim(), "FCM_TOKEN");
                        }
                    }
                });
            }
        } catch (Throwable t) {
            logWarn("Firebase registration request failed: " + t.getMessage());
        }
    }

    /**
     * Inspects the Activity launch Intent for push notification extras from a background
     * or terminated-app notification tap, deduplicates, and delivers once to Unity.
     */
    public static void dispatchPendingLaunchNotification() {
        Activity activity = getCurrentActivitySafe();
        if (activity == null) {
            return;
        }

        Intent intent = activity.getIntent();
        if (intent == null) {
            return;
        }

        Bundle extras = intent.getExtras();
        if (extras == null || extras.isEmpty()) {
            return;
        }

        // Only consume Intents that carry verified push notification metadata
        boolean looksLikePush = extras.containsKey("google.message_id")
                || extras.containsKey("campaignId")
                || extras.containsKey("campaign_id")
                || extras.containsKey(EXTRA_OPENED_FROM_TAP);

        if (!looksLikePush) {
            return;
        }

        Map<String, String> data = new HashMap<String, String>();
        Set<String> keys = extras.keySet();
        if (keys != null) {
            for (String key : keys) {
                if (key == null || key.startsWith("android.") || EXTRA_OPENED_FROM_TAP.equals(key)) {
                    continue;
                }
                Object val = extras.get(key);
                if (val != null) {
                    data.put(key, String.valueOf(val));
                }
            }
        }

        String dedupeKey = firstNonEmpty(data, "deduplicationId", "dedupe_id", "google.message_id", "campaignId", "campaign_id");
        if (dedupeKey != null && dedupeKey.equals(sLastConsumedLaunchKey)) {
            return;
        }
        sLastConsumedLaunchKey = dedupeKey;

        // Clear consumed push extras so configuration changes / resumes do not re-trigger the tap
        intent.removeExtra("google.message_id");
        intent.removeExtra("campaignId");
        intent.removeExtra("campaign_id");
        intent.removeExtra(EXTRA_OPENED_FROM_TAP);

        String title = firstNonEmpty(data, "title", "gcm.notification.title");
        String body = firstNonEmpty(data, "body", "gcm.notification.body");
        emitMessage(title != null ? title : "", body != null ? body : "", false, true, data);
    }

    // === Internal callbacks invoked by ESSFirebaseMessagingService ===

    static boolean isFidRegistrationModeEnabled(Context ctx) {
        if (ctx == null) {
            return false;
        }
        try {
            ApplicationInfo appInfo = ctx.getPackageManager()
                    .getApplicationInfo(ctx.getPackageName(), PackageManager.GET_META_DATA);
            if (appInfo != null && appInfo.metaData != null) {
                return appInfo.metaData.getBoolean(META_FID_ENABLED, false);
            }
        } catch (Throwable ignored) {
        }
        return false;
    }

    static synchronized void onServiceRegistration(Context ctx, String identifier, String registrationType) {
        if (identifier == null || identifier.trim().isEmpty()) {
            return;
        }
        if (!"FID".equals(registrationType) && !"FCM_TOKEN".equals(registrationType)) {
            logWarn("Ignoring unknown registrationType: " + registrationType);
            return;
        }

        String cleanId = identifier.trim();
        logDebug("Captured " + registrationType + " (" + maskIdentifier(cleanId) + ").");

        if (ctx != null) {
            SharedPreferences prefs = ctx.getApplicationContext()
                    .getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
            prefs.edit()
                    .putString(KEY_CACHED_ID, cleanId)
                    .putString(KEY_CACHED_TYPE, registrationType)
                    .apply();
        }

        String json = buildRegistrationJson(cleanId, registrationType);
        if (sInitialized) {
            sendToUnity("OnNativeRegistrationReceived", json);
        } else {
            sPendingRegistrationJson = json;
        }
    }

    static synchronized void onServiceUnregistered(Context ctx, String reason) {
        String cleanReason = (reason == null || reason.trim().isEmpty()) ? "UNREGISTERED" : reason.trim();
        logDebug("Registration revoked (" + cleanReason + ").");

        if (ctx != null) {
            SharedPreferences prefs = ctx.getApplicationContext()
                    .getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
            prefs.edit()
                    .remove(KEY_CACHED_ID)
                    .remove(KEY_CACHED_TYPE)
                    .apply();
        }

        sPendingRegistrationJson = null;
        if (sInitialized) {
            sendToUnity("OnNativeRegistrationRevoked", cleanReason);
        } else {
            sPendingUnregistrationReason = cleanReason;
        }
    }

    static void emitMessage(
            String title,
            String body,
            boolean foreground,
            boolean openedFromTap,
            Map<String, String> data) {

        String json = buildMessageJson(title, body, foreground, openedFromTap, data);
        if (sInitialized) {
            sendToUnity("OnNativeMessageReceived", json);
        } else {
            logDebug("Unity not yet initialized; background tap will be picked up from launch Intent.");
        }
    }

    static boolean isAppInForeground(Context ctx) {
        if (ctx == null) {
            return false;
        }
        try {
            ActivityManager am = (ActivityManager) ctx.getSystemService(Context.ACTIVITY_SERVICE);
            if (am == null) {
                return false;
            }
            List<ActivityManager.RunningAppProcessInfo> procs = am.getRunningAppProcesses();
            if (procs == null) {
                return false;
            }
            String pkg = ctx.getPackageName();
            for (ActivityManager.RunningAppProcessInfo proc : procs) {
                if (proc != null
                        && pkg.equals(proc.processName)
                        && proc.importance == ActivityManager.RunningAppProcessInfo.IMPORTANCE_FOREGROUND) {
                    return true;
                }
            }
        } catch (Throwable ignored) {
        }
        return false;
    }

    /**
     * Displays a system tray notification ONLY for background data-only messages so notification+data
     * payloads (already displayed by Android/FCM) are never duplicated.
     */
    static void showBackgroundSystemNotification(
            Context ctx,
            String title,
            String body,
            String requestedChannelId,
            Map<String, String> data) {

        if (ctx == null) {
            return;
        }
        if ((title == null || title.trim().isEmpty()) && (body == null || body.trim().isEmpty())) {
            return;
        }

        // Respect Android 13+ permission denial gracefully without crashing
        if (Build.VERSION.SDK_INT >= 33
                && ctx.checkSelfPermission("android.permission.POST_NOTIFICATIONS")
                != PackageManager.PERMISSION_GRANTED) {
            logDebug("Skipping background system notification: POST_NOTIFICATIONS denied.");
            return;
        }

        String channelId = (requestedChannelId != null && !requestedChannelId.trim().isEmpty())
                ? requestedChannelId.trim()
                : sChannelId;

        ensureNotificationChannel(ctx, channelId, sChannelName, sChannelDescription);

        Intent launchIntent = ctx.getPackageManager().getLaunchIntentForPackage(ctx.getPackageName());
        if (launchIntent == null) {
            logWarn("Cannot display notification: launch intent unavailable for " + ctx.getPackageName());
            return;
        }

        launchIntent.addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        launchIntent.putExtra(EXTRA_OPENED_FROM_TAP, "true");
        if (title != null) {
            launchIntent.putExtra("title", title);
        }
        if (body != null) {
            launchIntent.putExtra("body", body);
        }
        if (data != null) {
            for (Map.Entry<String, String> entry : data.entrySet()) {
                if (entry.getKey() != null && entry.getValue() != null) {
                    launchIntent.putExtra(entry.getKey(), entry.getValue());
                }
            }
        }

        int notificationId = NOTIFICATION_ID_SEQ.incrementAndGet();
        int flags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= 23) {
            flags |= PendingIntent.FLAG_IMMUTABLE;
        }

        PendingIntent contentIntent = PendingIntent.getActivity(ctx, notificationId, launchIntent, flags);

        int iconResId = ctx.getApplicationInfo().icon;
        final Context appCtx = ctx.getApplicationContext();
        final String safeTitle = title != null ? title : "";
        final String safeBody = body != null ? body : "";
        final String imageUrl = firstNonEmpty(data, "imageUrl", "image_url", "gcm.notification.image");
        final String campaignId = firstNonEmpty(data, "campaignId", "campaign_id");
        final String remoteMsgId = firstNonEmpty(data, "deduplicationId", "dedupe_id", "google.message_id");

        if (imageUrl != null && isSafePublicHttpsUrl(imageUrl)) {
            IMAGE_EXECUTOR.execute(new Runnable() {
                @Override
                public void run() {
                    Bitmap bitmap = downloadSafeNotificationBitmap(imageUrl);
                    postSystemNotification(appCtx, channelId, iconResId, notificationId, safeTitle, safeBody, contentIntent, bitmap, campaignId, remoteMsgId);
                }
            });
        } else {
            postSystemNotification(appCtx, channelId, iconResId, notificationId, safeTitle, safeBody, contentIntent, null, campaignId, remoteMsgId);
        }
    }

    private static void postSystemNotification(
            Context ctx,
            String channelId,
            int iconResId,
            int notificationId,
            String title,
            String body,
            PendingIntent contentIntent,
            Bitmap bigPicture,
            String campaignId,
            String remoteMsgId) {
        try {
            Notification.Builder builder = (Build.VERSION.SDK_INT >= 26)
                    ? new Notification.Builder(ctx, channelId)
                    : new Notification.Builder(ctx);

            builder.setSmallIcon(iconResId)
                    .setContentTitle(title)
                    .setContentText(body)
                    .setAutoCancel(true)
                    .setContentIntent(contentIntent);

            if (bigPicture != null) {
                builder.setLargeIcon(bigPicture);
                Notification.BigPictureStyle style = new Notification.BigPictureStyle()
                        .bigPicture(bigPicture)
                        .setBigContentTitle(title)
                        .setSummaryText(body);
                if (Build.VERSION.SDK_INT >= 23) {
                    style.bigLargeIcon((android.graphics.drawable.Icon) null);
                }
                builder.setStyle(style);
            } else if (body != null && body.length() > 40) {
                builder.setStyle(new Notification.BigTextStyle().bigText(body));
            }

            NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm != null) {
                nm.notify(notificationId, builder.build());
                if (campaignId != null && !campaignId.trim().isEmpty()) {
                    reportNativeTelemetryAsync(ctx, campaignId, remoteMsgId, "notification_displayed");
                }
            }
        } catch (Throwable t) {
            logWarn("Failed to post system notification: " + t.getMessage());
        }
    }

    static boolean isSafePublicHttpsUrl(String rawUrl) {
        if (rawUrl == null || rawUrl.trim().isEmpty() || rawUrl.length() > 512) {
            return false;
        }
        try {
            Uri uri = Uri.parse(rawUrl.trim());
            if (uri == null || !"https".equalsIgnoreCase(uri.getScheme())) {
                return false;
            }
            String host = uri.getHost();
            if (host == null || host.trim().isEmpty()) {
                return false;
            }
            String lower = host.trim().toLowerCase(Locale.US);
            if ("localhost".equals(lower)
                    || "127.0.0.1".equals(lower)
                    || "::1".equals(lower)
                    || "0.0.0.0".equals(lower)
                    || lower.endsWith(".local")
                    || lower.endsWith(".internal")
                    || lower.startsWith("10.")
                    || lower.startsWith("192.168.")
                    || lower.startsWith("169.254.")
                    || lower.matches("^172\\.(1[6-9]|2\\d|3[0-1])\\..*")) {
                return false;
            }
            return true;
        } catch (Throwable ignored) {
            return false;
        }
    }

    private static Bitmap downloadSafeNotificationBitmap(String imageUrl) {
        HttpURLConnection conn = null;
        InputStream in = null;
        try {
            URL url = new URL(imageUrl);
            conn = (HttpURLConnection) url.openConnection();
            conn.setConnectTimeout(IMAGE_CONNECT_TIMEOUT_MS);
            conn.setReadTimeout(IMAGE_READ_TIMEOUT_MS);
            conn.setInstanceFollowRedirects(false);
            conn.setRequestMethod("GET");
            conn.setRequestProperty("Accept", "image/*");

            int status = conn.getResponseCode();
            if (status >= 300 && status < 400) {
                String location = conn.getHeaderField("Location");
                conn.disconnect();
                if (location != null && isSafePublicHttpsUrl(location)) {
                    conn = (HttpURLConnection) new URL(location).openConnection();
                    conn.setConnectTimeout(IMAGE_CONNECT_TIMEOUT_MS);
                    conn.setReadTimeout(IMAGE_READ_TIMEOUT_MS);
                    conn.setInstanceFollowRedirects(false);
                    status = conn.getResponseCode();
                } else {
                    return null;
                }
            }

            if (status < 200 || status >= 300) {
                return null;
            }

            in = conn.getInputStream();
            ByteArrayOutputStream buffer = new ByteArrayOutputStream();
            byte[] chunk = new byte[8192];
            int total = 0;
            int read;
            while ((read = in.read(chunk)) != -1) {
                total += read;
                if (total > IMAGE_MAX_BYTES) {
                    logWarn("Notification image exceeded 4 MB cap; falling back to text-only alert.");
                    return null;
                }
                buffer.write(chunk, 0, read);
            }

            byte[] bytes = buffer.toByteArray();
            BitmapFactory.Options bounds = new BitmapFactory.Options();
            bounds.inJustDecodeBounds = true;
            BitmapFactory.decodeByteArray(bytes, 0, bytes.length, bounds);
            if (bounds.outWidth <= 0 || bounds.outHeight <= 0) {
                return null;
            }

            int sampleSize = 1;
            while ((bounds.outWidth / sampleSize) > IMAGE_MAX_DIMENSION
                    || (bounds.outHeight / sampleSize) > IMAGE_MAX_DIMENSION) {
                sampleSize *= 2;
            }

            BitmapFactory.Options decodeOpts = new BitmapFactory.Options();
            decodeOpts.inSampleSize = sampleSize;
            return BitmapFactory.decodeByteArray(bytes, 0, bytes.length, decodeOpts);
        } catch (Throwable t) {
            logWarn("Notification image download failed gracefully (falling back to text): " + t.getMessage());
            return null;
        } finally {
            try {
                if (in != null) in.close();
            } catch (Throwable ignored) {
            }
            if (conn != null) {
                conn.disconnect();
            }
        }
    }

    // === Helpers ===

    private static boolean invokeFirebaseRegisterReflective(FirebaseMessaging fm) {
        try {
            Method registerMethod = fm.getClass().getMethod("register");
            Object result = registerMethod.invoke(fm);
            if (result instanceof Task) {
                @SuppressWarnings("unchecked")
                Task<Object> task = (Task<Object>) result;
                task.addOnCompleteListener(new OnCompleteListener<Object>() {
                    @Override
                    public void onComplete(Task<Object> t) {
                        if (t != null && !t.isSuccessful() && t.getException() != null) {
                            logWarn("FirebaseMessaging.register() failed: " + t.getException().getMessage());
                        }
                    }
                });
            }
            return true;
        } catch (NoSuchMethodException e) {
            return false;
        } catch (Throwable t) {
            logWarn("FirebaseMessaging.register() reflection error: " + t.getMessage());
            return false;
        }
    }

    private static void flushCachedRegistrationFromPrefs(Context ctx) {
        SharedPreferences prefs = ctx.getApplicationContext()
                .getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        String cachedId = prefs.getString(KEY_CACHED_ID, null);
        String cachedType = prefs.getString(KEY_CACHED_TYPE, null);

        if (cachedId == null || cachedId.isEmpty() || cachedType == null || cachedType.isEmpty()) {
            return;
        }

        // Enforce consistency: never replay a cached FCM_TOKEN if the app switched to FID mode (or vice versa)
        boolean fidMode = isFidRegistrationModeEnabled(ctx);
        if (fidMode && !"FID".equals(cachedType)) {
            return;
        }
        if (!fidMode && !"FCM_TOKEN".equals(cachedType)) {
            return;
        }

        sendToUnity("OnNativeRegistrationReceived", buildRegistrationJson(cachedId, cachedType));
    }

    private static void ensureNotificationChannel(
            Context ctx,
            String channelId,
            String channelName,
            String channelDescription) {

        if (Build.VERSION.SDK_INT < 26 || ctx == null) {
            return;
        }

        NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null) {
            return;
        }

        NotificationChannel existing = nm.getNotificationChannel(channelId);
        if (existing != null) {
            return;
        }

        NotificationChannel channel = new NotificationChannel(
                channelId,
                channelName,
                NotificationManager.IMPORTANCE_DEFAULT);
        channel.setDescription(channelDescription);
        nm.createNotificationChannel(channel);
    }

    private static boolean areNotificationsEnabledSafe(Context ctx) {
        if (Build.VERSION.SDK_INT < 24) {
            return true;
        }
        try {
            NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
            return nm == null || nm.areNotificationsEnabled();
        } catch (Throwable ignored) {
            return true;
        }
    }

    private static Activity getCurrentActivitySafe() {
        try {
            return UnityPlayer.currentActivity;
        } catch (Throwable ignored) {
            return null;
        }
    }

    private static Context getApplicationContextSafe() {
        Activity activity = getCurrentActivitySafe();
        return activity != null ? activity.getApplicationContext() : null;
    }

    private static void sendToUnity(String methodName, String payload) {
        try {
            UnityPlayer.UnitySendMessage(sUnityGameObject, methodName, payload != null ? payload : "");
        } catch (Throwable t) {
            logWarn("UnitySendMessage(" + methodName + ") failed: " + t.getMessage());
        }
    }

    private static String buildRegistrationJson(String identifier, String registrationType) {
        try {
            JSONObject obj = new JSONObject();
            obj.put("identifier", identifier);
            obj.put("registrationType", registrationType);
            return obj.toString();
        } catch (Throwable ignored) {
            return "{}";
        }
    }

    private static String buildMessageJson(
            String title,
            String body,
            boolean foreground,
            boolean openedFromTap,
            Map<String, String> data) {
        try {
            JSONObject obj = new JSONObject();
            obj.put("title", title != null ? title : "");
            obj.put("body", body != null ? body : "");
            obj.put("foreground", foreground);
            obj.put("openedFromTap", openedFromTap);

            JSONArray keysArr = new JSONArray();
            JSONArray valsArr = new JSONArray();
            if (data != null) {
                for (Map.Entry<String, String> entry : data.entrySet()) {
                    if (entry.getKey() != null) {
                        keysArr.put(entry.getKey());
                        valsArr.put(entry.getValue() != null ? entry.getValue() : "");
                    }
                }
            }
            obj.put("keys", keysArr);
            obj.put("values", valsArr);
            return obj.toString();
        } catch (Throwable ignored) {
            return "{}";
        }
    }

    private static String firstNonEmpty(Map<String, String> data, String... keys) {
        if (data == null || keys == null) {
            return null;
        }
        for (String key : keys) {
            String val = data.get(key);
            if (val != null && !val.trim().isEmpty()) {
                return val.trim();
            }
        }
        return null;
    }

    static String maskIdentifier(String id) {
        if (id == null || id.trim().isEmpty()) {
            return "<empty>";
        }
        String trimmed = id.trim();
        if (trimmed.length() <= 10) {
            return "****";
        }
        return trimmed.substring(0, 4) + "..." + trimmed.substring(trimmed.length() - 4)
                + " (len=" + trimmed.length() + ")";
    }

    private static void logDebug(String msg) {
        if (sDebugLogging) {
            Log.d(TAG, msg);
        }
    }

    private static void logWarn(String msg) {
        Log.w(TAG, msg);
    }
}
