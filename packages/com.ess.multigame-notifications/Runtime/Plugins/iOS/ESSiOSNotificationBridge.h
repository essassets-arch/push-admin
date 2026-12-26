#ifndef ESSiOSNotificationBridge_h
#define ESSiOSNotificationBridge_h

#include <stdbool.h>

#ifdef __cplusplus
extern "C" {
#endif

/**
 * Initializes the native iOS Firebase Messaging + UNUserNotificationCenter bridge.
 * Must be called after ESS_iOS_InitializeAppCheck (if App Check is enabled) so the
 * App Check provider factory is registered prior to [FIRApp configure].
 */
void ESS_iOS_Initialize(const char *unityGameObjectName, bool debugLogging);

/**
 * Requests the current Firebase Cloud Messaging registration token for iOS (FCM_TOKEN)
 * and dispatches the result to Unity's OnNativeRegistrationReceived callback.
 */
void ESS_iOS_RequestRegistration(void);

/**
 * Returns the cached iOS notification authorization status:
 * "GRANTED", "DENIED", "NOT_DETERMINED", or "UNKNOWN".
 * Memory is allocated via strdup and freed automatically by Unity's P/Invoke marshaler.
 */
const char *ESS_iOS_GetPermissionState(void);

/**
 * Prompts the iOS user for push notification permission via UNUserNotificationCenter
 * and registers with APNs if granted.
 */
void ESS_iOS_RequestNotificationPermission(void);

/**
 * Flushes any cold-start or background notification tap payload captured prior to Unity startup.
 */
void ESS_iOS_PollPendingLaunchNotification(void);

/**
 * Returns [[NSBundle mainBundle] bundleIdentifier] (allocated via strdup for P/Invoke).
 */
const char *ESS_iOS_GetRuntimeBundleId(void);

/**
 * Registers Firebase App Check (App Attest on iOS 14+ devices with DeviceCheck fallback).
 * Debug provider is permitted strictly in DEBUG builds when allowDebugInDebugBuild is true.
 */
bool ESS_iOS_InitializeAppCheck(bool allowDebugInDebugBuild);

/**
 * Requests a short-lived Apple-attested Firebase App Check JWT and dispatches the JSON
 * result to Unity's OnNativeAppCheckTokenResult callback. Never logs raw tokens.
 */
void ESS_iOS_RequestAppCheckToken(const char *requestId, bool forceRefresh);

#ifdef __cplusplus
}
#endif

#endif /* ESSiOSNotificationBridge_h */
