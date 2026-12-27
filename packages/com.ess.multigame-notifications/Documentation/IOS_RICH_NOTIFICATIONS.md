# iOS Rich Push Notifications & Background Delivery Tracking (`v1.4.0`)

The ESS Multi-Game Push Backend automatically attaches iOS APNs `mutable-content: 1` on **every** iOS notification (`TEXT`, `IMAGE`, and `IMAGE_URL`) so an iOS `UNNotificationServiceExtension` can both download rich promo banners AND record confirmed background/terminated delivery receipts:

```json
{
  "apns": {
    "headers": { "apns-priority": "10" },
    "payload": {
      "aps": {
        "alert": { "title": "...", "body": "..." },
        "sound": "default",
        "mutable-content": 1
      }
    },
    "fcm_options": {
      "image": "https://cdn.emperorsmartsolutions.com/promo.jpg"
    }
  }
}
```

## Enabling Expanded Images & Delivery Receipts on iOS Builds

1. In Xcode (after Unity builds the iOS workspace), go to **File → New → Target → Notification Service Extension** (e.g., `ESSNotificationService`).
2. Add the same **App Group** (e.g., `group.com.emperorsmartsolutions.shared`) to both the main game target and `ESSNotificationService` if you want the extension to post `notification_displayed` telemetry using the stored `installationUuid` and scoped bearer credential.
3. Link `FirebaseMessaging` (`Messaging.serviceExtension()`) so `fcm_options.image` is downloaded cleanly and attached before calling `contentHandler(bestAttemptContent)`:

```swift
import UserNotifications
import FirebaseMessaging

final class NotificationService: UNNotificationServiceExtension {
    private var contentHandler: ((UNNotificationContent) -> Void)?
    private var bestAttemptContent: UNMutableNotificationContent?

    override func didReceive(
        _ request: UNNotificationRequest,
        withContentHandler contentHandler: @escaping (UNNotificationContent) -> Void
    ) {
        self.contentHandler = contentHandler
        bestAttemptContent = (request.content.mutableCopy() as? UNMutableNotificationContent)

        guard let bestAttemptContent = bestAttemptContent else {
            contentHandler(request.content)
            return
        }

        // Optional: report confirmed background/terminated delivery when shared App Group config exists
        if let campaignId = bestAttemptContent.userInfo["campaignId"] as? String,
           !campaignId.isEmpty {
            reportDeliveryReceipt(
                campaignId: campaignId,
                notificationId: bestAttemptContent.userInfo["google.message_id"] as? String
            )
        }

        Messaging.serviceExtension().populateNotificationContent(
            bestAttemptContent,
            withContentHandler: contentHandler
        )
    }

    override func serviceExtensionTimeWillExpire() {
        if let contentHandler = contentHandler, let bestAttemptContent = bestAttemptContent {
            contentHandler(bestAttemptContent)
        }
    }

    private func reportDeliveryReceipt(campaignId: String, notificationId: String?) {
        guard let defaults = UserDefaults(suiteName: "group.com.emperorsmartsolutions.shared"),
              let urlStr = defaults.string(forKey: "ess_telemetry_url"),
              let url = URL(string: urlStr),
              let installUuid = defaults.string(forKey: "ess_install_uuid"),
              let pkg = defaults.string(forKey: "ess_package_name"),
              let bearer = defaults.string(forKey: "ess_scoped_cred"),
              !bearer.isEmpty else {
            return
        }

        var req = URLRequest(url: url, timeoutInterval: 4.0)
        req.httpMethod = "POST"
        req.setValue("application/json", forHTTPHeaderField: "Content-Type")
        req.setValue("Bearer \(bearer)", forHTTPHeaderField: "Authorization")
        req.setValue("1.4.0", forHTTPHeaderField: "X-ESS-SDK-Version")

        var payload: [String: String] = [
            "campaignId": campaignId,
            "installationUuid": installUuid,
            "packageName": pkg,
            "eventType": "notification_displayed",
            "payloadVersion": "1"
        ]
        if let nid = notificationId, !nid.isEmpty {
            payload["notificationId"] = nid
        }
        req.httpBody = try? JSONSerialization.data(withJSONObject: payload, options: [])
        URLSession.shared.dataTask(with: req).resume()
    }
}
```

## Click URL & Deep-Link Handling on iOS

- When `ESSNotificationManager` receives a tap payload with `notificationType = "IMAGE_URL"`:
  - Public `https://` URLs open automatically in Safari via `ESSNotificationOpenHandler` when `ESSNotificationSettings.AutoOpenHttpsClickUrls = true` (default).
  - Game schemes (e.g., `essgame://rewards`) emit `ESSNotificationManager.Instance.OnDeepLinkRequested` for in-game routing.
- On cold-start or background tap, `ESSiOSNotificationBridge.mm` captures the payload and `ESSNotificationManager` reports `notification_opened` automatically (with offline queue retry if the device reconnects after launch).
