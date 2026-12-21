# iOS Rich Push Notifications (Image & Image + Clickable URL)

The ESS Multi-Game Push Backend automatically attaches iOS APNs rich-media headers on every `IMAGE` and `IMAGE_URL` campaign:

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

## Enabling Expanded Images on iOS Builds

1. In Xcode (after Unity builds the iOS workspace), go to **File → New → Target → Notification Service Extension** (e.g., `ESSNotificationService`).
2. Link `FirebaseMessaging` (`Messaging.serviceExtension()`) or download `fcm_options.image` into a temporary file and attach it as a `UNNotificationAttachment` before calling `contentHandler(bestAttemptContent)`:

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
}
```

## Click URL & Deep-Link Handling on iOS

- When `ESSNotificationManager` receives a tap payload with `notificationType = "IMAGE_URL"`:
  - Public `https://` URLs open automatically in Safari via `ESSNotificationOpenHandler` when `ESSNotificationSettings.AutoOpenHttpsClickUrls = true` (default).
  - Game schemes (e.g., `essgame://rewards`) emit `ESSNotificationManager.Instance.OnDeepLinkRequested` for in-game routing.
