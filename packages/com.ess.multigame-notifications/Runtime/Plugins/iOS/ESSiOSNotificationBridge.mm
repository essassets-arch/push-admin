#import "ESSiOSNotificationBridge.h"
#import <Foundation/Foundation.h>
#import <UIKit/UIKit.h>
#import <UserNotifications/UserNotifications.h>
#include <stdlib.h>
#include <string.h>

#if __has_include(<FirebaseCore/FirebaseCore.h>)
#import <FirebaseCore/FirebaseCore.h>
#define ESS_HAS_FIREBASE_CORE 1
#else
#define ESS_HAS_FIREBASE_CORE 0
#endif

#if __has_include(<FirebaseMessaging/FirebaseMessaging.h>)
#import <FirebaseMessaging/FirebaseMessaging.h>
#define ESS_HAS_FIREBASE_MESSAGING 1
#else
#define ESS_HAS_FIREBASE_MESSAGING 0
#endif

#if __has_include(<FirebaseAppCheck/FirebaseAppCheck.h>)
#import <FirebaseAppCheck/FirebaseAppCheck.h>
#define ESS_HAS_FIREBASE_APP_CHECK 1
#else
#define ESS_HAS_FIREBASE_APP_CHECK 0
#endif

extern "C" {
void UnitySendMessage(const char *obj, const char *method, const char *msg);
}

static NSString *sUnityGameObject = @"ESSNotificationManager";
static BOOL sInitialized = NO;
static BOOL sDebugLogging = NO;
static BOOL sAppCheckConfigured = NO;
static NSString *sAppCheckProviderName = @"None";
static NSString *sCachedPermissionState = @"UNKNOWN";
static NSString *sPendingRegistrationJson = nil;
static NSString *sPendingLaunchMessageJson = nil;
static NSString *sLastConsumedLaunchKey = nil;

static void ESSLogInfo(NSString *message) {
    NSLog(@"[ESS.Notifications.iOS] %@", message);
}

static void ESSLogDebug(NSString *message) {
    if (sDebugLogging) {
        NSLog(@"[ESS.Notifications.iOS][DEBUG] %@", message);
    }
}

static char *ESSCopyCString(NSString *str) {
    const char *utf8 = str ? [str UTF8String] : "";
    if (!utf8) {
        utf8 = "";
    }
    return strdup(utf8);
}

static NSString *ESSMaskIdentifier(NSString *value) {
    if (!value || value.length == 0) {
        return @"<empty>";
    }
    if (value.length <= 10) {
        return @"****";
    }
    return [NSString stringWithFormat:@"%@...%@ (len=%lu)",
            [value substringToIndex:4],
            [value substringFromIndex:value.length - 4],
            (unsigned long)value.length];
}

static NSString *ESSSerializeJsonObject(NSDictionary *dict) {
    if (!dict) {
        return @"{}";
    }
    NSError *err = nil;
    NSData *data = [NSJSONSerialization dataWithJSONObject:dict options:0 error:&err];
    if (err || !data) {
        return @"{}";
    }
    NSString *json = [[NSString alloc] initWithData:data encoding:NSUTF8StringEncoding];
    return json ?: @"{}";
}

static void ESSSendToUnity(NSString *method, NSString *payload) {
    if (!method) {
        return;
    }
    NSString *targetObj = (sUnityGameObject && sUnityGameObject.length > 0)
        ? sUnityGameObject
        : @"ESSNotificationManager";
    NSString *safePayload = payload ?: @"";
    dispatch_async(dispatch_get_main_queue(), ^{
        UnitySendMessage([targetObj UTF8String], [method UTF8String], [safePayload UTF8String]);
    });
}

static NSString *ESSBuildMessageEnvelopeJson(
    NSDictionary *userInfo,
    NSString *explicitTitle,
    NSString *explicitBody,
    BOOL foreground,
    BOOL openedFromTap
) {
    NSMutableArray<NSString *> *keys = [NSMutableArray array];
    NSMutableArray<NSString *> *values = [NSMutableArray array];

    NSString *title = explicitTitle ?: @"";
    NSString *body = explicitBody ?: @"";

    if ([userInfo isKindOfClass:[NSDictionary class]]) {
        NSDictionary *aps = userInfo[@"aps"];
        if ([aps isKindOfClass:[NSDictionary class]]) {
            id alert = aps[@"alert"];
            if ([alert isKindOfClass:[NSDictionary class]]) {
                if (title.length == 0 && [alert[@"title"] isKindOfClass:[NSString class]]) {
                    title = alert[@"title"];
                }
                if (body.length == 0 && [alert[@"body"] isKindOfClass:[NSString class]]) {
                    body = alert[@"body"];
                }
            } else if ([alert isKindOfClass:[NSString class]] && body.length == 0) {
                body = (NSString *)alert;
            }
        }

        // Extract rich image URL from APNs fcm_options.image if not already in custom data
        NSDictionary *fcmOptions = userInfo[@"fcm_options"];
        NSString *fcmImage = nil;
        if ([fcmOptions isKindOfClass:[NSDictionary class]] &&
            [fcmOptions[@"image"] isKindOfClass:[NSString class]]) {
            fcmImage = fcmOptions[@"image"];
        }

        BOOL hasImageKey = NO;
        for (id rawKey in userInfo) {
            if (![rawKey isKindOfClass:[NSString class]]) {
                continue;
            }
            NSString *k = (NSString *)rawKey;
            if ([k isEqualToString:@"aps"] || [k isEqualToString:@"fcm_options"]) {
                continue;
            }
            id rawVal = userInfo[k];
            NSString *strVal = nil;
            if ([rawVal isKindOfClass:[NSString class]]) {
                strVal = (NSString *)rawVal;
            } else if ([rawVal isKindOfClass:[NSNumber class]]) {
                strVal = [(NSNumber *)rawVal stringValue];
            }
            if (strVal != nil) {
                [keys addObject:k];
                [values addObject:strVal];
                if ([k caseInsensitiveCompare:@"imageUrl"] == NSOrderedSame ||
                    [k caseInsensitiveCompare:@"image_url"] == NSOrderedSame) {
                    hasImageKey = YES;
                }
            }
        }

        if (!hasImageKey && fcmImage.length > 0) {
            [keys addObject:@"imageUrl"];
            [values addObject:fcmImage];
        }
    }

    NSDictionary *envelope = @{
        @"title": title ?: @"",
        @"body": body ?: @"",
        @"foreground": @(foreground),
        @"openedFromTap": @(openedFromTap),
        @"keys": keys,
        @"values": values
    };
    return ESSSerializeJsonObject(envelope);
}

#if ESS_HAS_FIREBASE_APP_CHECK
@interface ESSiOSAppCheckProviderFactory : NSObject <FIRAppCheckProviderFactory>
@end

@implementation ESSiOSAppCheckProviderFactory

- (nullable id<FIRAppCheckProvider>)createProviderWithApp:(FIRApp *)app {
#if !TARGET_OS_SIMULATOR
    if (@available(iOS 14.0, *)) {
        sAppCheckProviderName = @"AppAttest";
        return [[FIRAppAttestProvider alloc] initWithApp:app];
    }
#endif
    sAppCheckProviderName = @"DeviceCheck";
    return [[FIRDeviceCheckProvider alloc] initWithApp:app];
}

@end
#endif

@interface ESSiOSNotificationBridgeDelegate : NSObject <UNUserNotificationCenterDelegate
#if ESS_HAS_FIREBASE_MESSAGING
    , FIRMessagingDelegate
#endif
>
@property (nonatomic, weak) id<UNUserNotificationCenterDelegate> previousCenterDelegate;
+ (instancetype)sharedInstance;
- (void)refreshPermissionStatusAndNotify:(BOOL)notifyUnity;
@end

@implementation ESSiOSNotificationBridgeDelegate

+ (void)load {
    // Capture cold-start remote notification payloads even before Unity finishes initializing.
    [[NSNotificationCenter defaultCenter]
        addObserverForName:UIApplicationDidFinishLaunchingNotification
                    object:nil
                     queue:[NSOperationQueue mainQueue]
                usingBlock:^(NSNotification *note) {
                    NSDictionary *launchOpts = note.userInfo;
                    NSDictionary *remoteNotif = launchOpts[UIApplicationLaunchOptionsRemoteNotificationKey];
                    if ([remoteNotif isKindOfClass:[NSDictionary class]]) {
                        NSString *json = ESSBuildMessageEnvelopeJson(remoteNotif, nil, nil, NO, YES);
                        if (sInitialized) {
                            ESSSendToUnity(@"OnNativeMessageReceived", json);
                        } else {
                            sPendingLaunchMessageJson = json;
                        }
                    }
                }];
}

+ (instancetype)sharedInstance {
    static ESSiOSNotificationBridgeDelegate *instance = nil;
    static dispatch_once_t onceToken;
    dispatch_once(&onceToken, ^{
        instance = [[ESSiOSNotificationBridgeDelegate alloc] init];
    });
    return instance;
}

- (void)refreshPermissionStatusAndNotify:(BOOL)notifyUnity {
    [[UNUserNotificationCenter currentNotificationCenter]
        getNotificationSettingsWithCompletionHandler:^(UNNotificationSettings *settings) {
            NSString *mapped = @"UNKNOWN";
            switch (settings.authorizationStatus) {
                case UNAuthorizationStatusAuthorized:
                case UNAuthorizationStatusProvisional:
                case UNAuthorizationStatusEphemeral:
                    mapped = @"GRANTED";
                    break;
                case UNAuthorizationStatusDenied:
                    mapped = @"DENIED";
                    break;
                case UNAuthorizationStatusNotDetermined:
                    mapped = @"NOT_DETERMINED";
                    break;
                default:
                    mapped = @"UNKNOWN";
                    break;
            }
            BOOL changed = ![sCachedPermissionState isEqualToString:mapped];
            sCachedPermissionState = mapped;
            if (notifyUnity && changed && sInitialized) {
                ESSSendToUnity(@"OnNativePermissionChanged", mapped);
            }
        }];
}

#if ESS_HAS_FIREBASE_MESSAGING
- (void)messaging:(FIRMessaging *)messaging didReceiveRegistrationToken:(nullable NSString *)fcmToken {
    if (!fcmToken || fcmToken.length == 0) {
        return;
    }

    ESSLogDebug([NSString stringWithFormat:@"Received iOS FCM registration token: %@", ESSMaskIdentifier(fcmToken)]);
    NSString *json = ESSSerializeJsonObject(@{
        @"identifier": fcmToken,
        @"registrationType": @"FCM_TOKEN"
    });

    if (sInitialized) {
        ESSSendToUnity(@"OnNativeRegistrationReceived", json);
    } else {
        sPendingRegistrationJson = json;
    }
}
#endif

- (void)userNotificationCenter:(UNUserNotificationCenter *)center
       willPresentNotification:(UNNotification *)notification
         withCompletionHandler:(void (^)(UNNotificationPresentationOptions options))completionHandler {
    UNNotificationContent *content = notification.request.content;
    NSString *json = ESSBuildMessageEnvelopeJson(
        content.userInfo,
        content.title,
        content.body,
        YES,
        NO
    );

    if (sInitialized) {
        ESSSendToUnity(@"OnNativeMessageReceived", json);
    }

    id<UNUserNotificationCenterDelegate> prev = self.previousCenterDelegate;
    if (prev && prev != self && [prev respondsToSelector:@selector(userNotificationCenter:willPresentNotification:withCompletionHandler:)]) {
        [prev userNotificationCenter:center willPresentNotification:notification withCompletionHandler:completionHandler];
        return;
    }

    if (@available(iOS 14.0, *)) {
        completionHandler(UNNotificationPresentationOptionBanner | UNNotificationPresentationOptionList | UNNotificationPresentationOptionSound | UNNotificationPresentationOptionBadge);
    } else {
        completionHandler(UNNotificationPresentationOptionAlert | UNNotificationPresentationOptionSound | UNNotificationPresentationOptionBadge);
    }
}

- (void)userNotificationCenter:(UNUserNotificationCenter *)center
didReceiveNotificationResponse:(UNNotificationResponse *)response
         withCompletionHandler:(void (^)(void))completionHandler {
    UNNotificationContent *content = response.notification.request.content;
    NSString *dedupKey = [NSString stringWithFormat:@"%@|%@",
                          response.notification.request.identifier ?: @"",
                          content.userInfo[@"campaignId"] ?: @""];

    if (![dedupKey isEqualToString:sLastConsumedLaunchKey]) {
        sLastConsumedLaunchKey = dedupKey;
        NSString *json = ESSBuildMessageEnvelopeJson(
            content.userInfo,
            content.title,
            content.body,
            NO,
            YES
        );

        if (sInitialized) {
            ESSSendToUnity(@"OnNativeMessageReceived", json);
        } else {
            sPendingLaunchMessageJson = json;
        }
    }

    id<UNUserNotificationCenterDelegate> prev = self.previousCenterDelegate;
    if (prev && prev != self && [prev respondsToSelector:@selector(userNotificationCenter:didReceiveNotificationResponse:withCompletionHandler:)]) {
        [prev userNotificationCenter:center didReceiveNotificationResponse:response withCompletionHandler:completionHandler];
        return;
    }

    completionHandler();
}

@end

static void ESSEnsureFirebaseConfigured(void) {
#if ESS_HAS_FIREBASE_CORE
    if ([FIRApp defaultApp] != nil) {
        return;
    }
    NSString *plistPath = [[NSBundle mainBundle] pathForResource:@"GoogleService-Info" ofType:@"plist"];
    if (!plistPath || plistPath.length == 0) {
        ESSLogInfo(@"GoogleService-Info.plist not found in main bundle; Firebase configuration skipped cleanly.");
        return;
    }
    [FIRApp configure];
    ESSLogDebug(@"Configured default FIRApp from GoogleService-Info.plist.");
#else
    ESSLogInfo(@"FirebaseCore pod not linked yet; run 'pod install' in the exported Xcode workspace.");
#endif
}

extern "C" {

bool ESS_iOS_InitializeAppCheck(bool allowDebugInDebugBuild) {
#if ESS_HAS_FIREBASE_APP_CHECK
    if (sAppCheckConfigured) {
        return true;
    }
#if DEBUG
    if (allowDebugInDebugBuild) {
        sAppCheckProviderName = @"Debug";
        [FIRAppCheck setAppCheckProviderFactory:[[FIRAppCheckDebugProviderFactory alloc] init]];
        sAppCheckConfigured = YES;
        ESSLogInfo(@"Configured Firebase App Check Debug provider (DEBUG build only).");
        return true;
    }
#endif
    static ESSiOSAppCheckProviderFactory *factory = nil;
    factory = [[ESSiOSAppCheckProviderFactory alloc] init];
    [FIRAppCheck setAppCheckProviderFactory:factory];
    sAppCheckConfigured = YES;
    ESSLogDebug(@"Registered ESSiOSAppCheckProviderFactory (App Attest / DeviceCheck).");
    return true;
#else
    (void)allowDebugInDebugBuild;
    ESSLogInfo(@"FirebaseAppCheck pod not linked; iOS App Check attestation unavailable until pod install.");
    return false;
#endif
}

void ESS_iOS_RequestAppCheckToken(const char *requestId, bool forceRefresh) {
    NSString *reqId = requestId ? [NSString stringWithUTF8String:requestId] : @"";
#if ESS_HAS_FIREBASE_APP_CHECK
    ESSEnsureFirebaseConfigured();
    FIRAppCheck *appCheck = [FIRAppCheck appCheck];
    if (!appCheck) {
        NSString *errJson = ESSSerializeJsonObject(@{
            @"requestId": reqId,
            @"ok": @(NO),
            @"token": @"",
            @"expireTimeMs": @(0),
            @"provider": sAppCheckProviderName ?: @"AppAttest",
            @"error": @"APP_CHECK_NOT_INITIALIZED"
        });
        ESSSendToUnity(@"OnNativeAppCheckTokenResult", errJson);
        return;
    }

    [appCheck tokenForcingRefresh:forceRefresh
                       completion:^(FIRAppCheckToken * _Nullable token, NSError * _Nullable error) {
                           if (error || !token || token.token.length == 0) {
                               NSString *errCode = error.localizedDescription ?: @"APP_CHECK_TOKEN_FAILED";
                               NSString *errJson = ESSSerializeJsonObject(@{
                                   @"requestId": reqId,
                                   @"ok": @(NO),
                                   @"token": @"",
                                   @"expireTimeMs": @(0),
                                   @"provider": sAppCheckProviderName ?: @"AppAttest",
                                   @"error": errCode
                               });
                               ESSSendToUnity(@"OnNativeAppCheckTokenResult", errJson);
                               return;
                           }

                           long long expireMs = (long long)([token.expirationDate timeIntervalSince1970] * 1000.0);
                           NSString *okJson = ESSSerializeJsonObject(@{
                               @"requestId": reqId,
                               @"ok": @(YES),
                               @"token": token.token,
                               @"expireTimeMs": @(expireMs),
                               @"provider": sAppCheckProviderName ?: @"AppAttest",
                               @"error": @""
                           });
                           ESSSendToUnity(@"OnNativeAppCheckTokenResult", okJson);
                       }];
#else
    (void)forceRefresh;
    NSString *errJson = ESSSerializeJsonObject(@{
        @"requestId": reqId,
        @"ok": @(NO),
        @"token": @"",
        @"expireTimeMs": @(0),
        @"provider": @"None",
        @"error": @"FIREBASE_APP_CHECK_NOT_LINKED"
    });
    ESSSendToUnity(@"OnNativeAppCheckTokenResult", errJson);
#endif
}

void ESS_iOS_Initialize(const char *unityGameObjectName, bool debugLogging) {
    if (unityGameObjectName && strlen(unityGameObjectName) > 0) {
        sUnityGameObject = [NSString stringWithUTF8String:unityGameObjectName];
    }
    sDebugLogging = debugLogging;
    sInitialized = YES;

    ESSEnsureFirebaseConfigured();

    ESSiOSNotificationBridgeDelegate *shared = [ESSiOSNotificationBridgeDelegate sharedInstance];
    UNUserNotificationCenter *center = [UNUserNotificationCenter currentNotificationCenter];
    if (center.delegate && center.delegate != shared) {
        shared.previousCenterDelegate = center.delegate;
    }
    center.delegate = shared;

#if ESS_HAS_FIREBASE_MESSAGING
    [FIRMessaging messaging].delegate = shared;
#endif

    dispatch_async(dispatch_get_main_queue(), ^{
        [[UIApplication sharedApplication] registerForRemoteNotifications];
    });

    [shared refreshPermissionStatusAndNotify:NO];

    if (sPendingRegistrationJson) {
        NSString *pending = sPendingRegistrationJson;
        sPendingRegistrationJson = nil;
        ESSSendToUnity(@"OnNativeRegistrationReceived", pending);
    }
}

void ESS_iOS_RequestRegistration(void) {
    if (sPendingRegistrationJson) {
        NSString *pending = sPendingRegistrationJson;
        sPendingRegistrationJson = nil;
        ESSSendToUnity(@"OnNativeRegistrationReceived", pending);
    }

#if ESS_HAS_FIREBASE_MESSAGING
    ESSEnsureFirebaseConfigured();
    [[FIRMessaging messaging] tokenWithCompletion:^(NSString * _Nullable token, NSError * _Nullable error) {
        if (error || !token || token.length == 0) {
            ESSLogDebug([NSString stringWithFormat:@"iOS FCM token fetch deferred: %@",
                         error.localizedDescription ?: @"APNs token pending"]);
            return;
        }
        ESSLogDebug([NSString stringWithFormat:@"Fetched iOS FCM token: %@", ESSMaskIdentifier(token)]);
        NSString *json = ESSSerializeJsonObject(@{
            @"identifier": token,
            @"registrationType": @"FCM_TOKEN"
        });
        ESSSendToUnity(@"OnNativeRegistrationReceived", json);
    }];
#else
    ESSLogInfo(@"FirebaseMessaging pod not linked; cannot fetch iOS FCM token until pod install.");
#endif
}

const char *ESS_iOS_GetPermissionState(void) {
    [[ESSiOSNotificationBridgeDelegate sharedInstance] refreshPermissionStatusAndNotify:YES];
    return ESSCopyCString(sCachedPermissionState ?: @"UNKNOWN");
}

void ESS_iOS_RequestNotificationPermission(void) {
    UNAuthorizationOptions opts = (UNAuthorizationOptionAlert | UNAuthorizationOptionSound | UNAuthorizationOptionBadge);
    [[UNUserNotificationCenter currentNotificationCenter]
        requestAuthorizationWithOptions:opts
                      completionHandler:^(BOOL granted, NSError * _Nullable error) {
                          if (error) {
                              ESSLogDebug([NSString stringWithFormat:@"Notification permission error: %@", error.localizedDescription]);
                          }
                          sCachedPermissionState = granted ? @"GRANTED" : @"DENIED";
                          if (granted) {
                              dispatch_async(dispatch_get_main_queue(), ^{
                                  [[UIApplication sharedApplication] registerForRemoteNotifications];
                              });
                              dispatch_after(dispatch_time(DISPATCH_TIME_NOW, (int64_t)(2.0 * NSEC_PER_SEC)), dispatch_get_main_queue(), ^{
                                  ESS_iOS_RequestRegistration();
                              });
                          }
                          if (sInitialized) {
                              ESSSendToUnity(@"OnNativePermissionChanged", sCachedPermissionState);
                          }
                      }];
}

void ESS_iOS_PollPendingLaunchNotification(void) {
    if (sPendingLaunchMessageJson && sInitialized) {
        NSString *pending = sPendingLaunchMessageJson;
        sPendingLaunchMessageJson = nil;
        ESSSendToUnity(@"OnNativeMessageReceived", pending);
    }
}

const char *ESS_iOS_GetRuntimeBundleId(void) {
    NSString *bundleId = [[NSBundle mainBundle] bundleIdentifier] ?: @"";
    return ESSCopyCString(bundleId);
}

} // extern "C"
