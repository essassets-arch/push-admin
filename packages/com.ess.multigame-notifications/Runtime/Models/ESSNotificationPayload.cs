using System;
using System.Collections.Generic;

namespace ESS.MultiGameNotifications.Models
{
    /// <summary>
    /// Versioned notification payload model parsed from foreground, background, or cold-start opens.
    /// Strictly validates incoming fields and rejects untrusted URI schemes.
    /// </summary>
    [Serializable]
    public sealed class ESSNotificationPayload
    {
        public const string SupportedSchemaVersion = "1";

        public string SchemaVersion;
        public string CampaignId;
        public string GameId;
        public string NotificationType;
        public string Title;
        public string Body;
        public string ImageUrl;
        public string ClickUrl;
        public string DeepLink;
        public string DeduplicationId;
        public string ChannelId;
        public bool OpenedFromTap;
        public bool ReceivedInForeground;
        public Dictionary<string, string> RawData = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);

        public bool HasImage => !string.IsNullOrWhiteSpace(ImageUrl);
        public bool HasClickUrl => !string.IsNullOrWhiteSpace(ClickUrl);
        public bool IsWebClickUrl =>
            HasClickUrl && ClickUrl.Trim().StartsWith("https://", StringComparison.OrdinalIgnoreCase);

        public string EffectiveDeduplicationKey
        {
            get
            {
                if (!string.IsNullOrWhiteSpace(DeduplicationId))
                {
                    return DeduplicationId.Trim();
                }

                if (!string.IsNullOrWhiteSpace(CampaignId))
                {
                    return $"camp:{CampaignId.Trim()}:{(OpenedFromTap ? "open" : "msg")}";
                }

                return $"fallback:{Title ?? string.Empty}|{Body ?? string.Empty}";
            }
        }

        public static bool TryParse(
            IDictionary<string, string> data,
            string title,
            string body,
            bool receivedInForeground,
            bool openedFromTap,
            out ESSNotificationPayload payload,
            out string error)
        {
            payload = null;
            error = null;

            var normalized = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
            if (data != null)
            {
                foreach (var kv in data)
                {
                    if (!string.IsNullOrWhiteSpace(kv.Key) && kv.Value != null)
                    {
                        normalized[kv.Key.Trim()] = kv.Value.Trim();
                    }
                }
            }

            string schema = FirstNonEmpty(normalized, "schemaVersion", "payload_version") ?? SupportedSchemaVersion;
            if (!string.Equals(schema, SupportedSchemaVersion, StringComparison.Ordinal))
            {
                error = $"Unsupported notification payload schemaVersion '{schema}'.";
                return false;
            }

            string clickDestination = FirstNonEmpty(normalized, "clickUrl", "click_url", "deepLink", "deep_link");
            if (!string.IsNullOrEmpty(clickDestination) && !IsSafeDeepLinkSyntax(clickDestination))
            {
                error = $"Rejected unsafe click URL / deep link URI '{clickDestination}'.";
                return false;
            }

            string imageUrl = FirstNonEmpty(normalized, "imageUrl", "image_url", "gcm.notification.image");
            if (!string.IsNullOrEmpty(imageUrl) && !IsSafePublicHttpsUrl(imageUrl))
            {
                // Drop invalid image URL without discarding the notification text
                imageUrl = null;
            }

            string rawType = FirstNonEmpty(normalized, "notificationType", "notification_type", "category");
            string normalizedType = !string.IsNullOrWhiteSpace(rawType)
                ? rawType.Trim().ToUpperInvariant()
                : (!string.IsNullOrEmpty(imageUrl) && !string.IsNullOrEmpty(clickDestination)
                    ? "IMAGE_URL"
                    : (!string.IsNullOrEmpty(imageUrl) ? "IMAGE" : "TEXT"));

            payload = new ESSNotificationPayload
            {
                SchemaVersion = schema,
                CampaignId = FirstNonEmpty(normalized, "campaignId", "campaign_id") ?? string.Empty,
                GameId = FirstNonEmpty(normalized, "gameId", "game_id", "game_slug") ?? string.Empty,
                NotificationType = normalizedType,
                Title = !string.IsNullOrWhiteSpace(title) ? title.Trim() : (FirstNonEmpty(normalized, "title") ?? string.Empty),
                Body = !string.IsNullOrWhiteSpace(body) ? body.Trim() : (FirstNonEmpty(normalized, "body") ?? string.Empty),
                ImageUrl = imageUrl,
                ClickUrl = clickDestination,
                DeepLink = clickDestination,
                DeduplicationId = FirstNonEmpty(normalized, "deduplicationId", "dedupe_id", "google.message_id") ?? string.Empty,
                ChannelId = FirstNonEmpty(normalized, "channelId", "channel_id") ?? string.Empty,
                ReceivedInForeground = receivedInForeground,
                OpenedFromTap = openedFromTap,
                RawData = normalized
            };

            return true;
        }

        public static bool IsSafeDeepLinkSyntax(string uri)
        {
            if (string.IsNullOrWhiteSpace(uri) || uri.Length > 512)
            {
                return false;
            }

            string trimmed = uri.Trim();
            string lower = trimmed.ToLowerInvariant();
            if (lower.StartsWith("javascript:", StringComparison.Ordinal) ||
                lower.StartsWith("data:", StringComparison.Ordinal) ||
                lower.StartsWith("file:", StringComparison.Ordinal) ||
                lower.StartsWith("vbscript:", StringComparison.Ordinal) ||
                lower.StartsWith("intent:", StringComparison.Ordinal) ||
                lower.StartsWith("content:", StringComparison.Ordinal))
            {
                return false;
            }

            int schemeEnd = trimmed.IndexOf("://", StringComparison.Ordinal);
            if (schemeEnd <= 0)
            {
                return false;
            }

            string scheme = lower.Substring(0, schemeEnd);
            if (scheme == "https")
            {
                return IsSafePublicHttpsUrl(trimmed);
            }

            for (int i = 0; i < scheme.Length; i++)
            {
                char c = scheme[i];
                bool valid = (c >= 'a' && c <= 'z') ||
                             (i > 0 && ((c >= '0' && c <= '9') || c == '+' || c == '.' || c == '-'));
                if (!valid)
                {
                    return false;
                }
            }

            return trimmed.Length > schemeEnd + 3;
        }

        public static bool IsSafePublicHttpsUrl(string rawUrl)
        {
            if (string.IsNullOrWhiteSpace(rawUrl) || rawUrl.Length > 512)
            {
                return false;
            }

            if (!Uri.TryCreate(rawUrl.Trim(), UriKind.Absolute, out Uri parsed))
            {
                return false;
            }

            if (!string.Equals(parsed.Scheme, "https", StringComparison.OrdinalIgnoreCase))
            {
                return false;
            }

            string host = (parsed.Host ?? string.Empty).ToLowerInvariant();
            if (string.IsNullOrEmpty(host) ||
                host == "localhost" ||
                host == "127.0.0.1" ||
                host == "::1" ||
                host == "0.0.0.0" ||
                host.EndsWith(".local", StringComparison.Ordinal) ||
                host.EndsWith(".internal", StringComparison.Ordinal) ||
                host.StartsWith("10.", StringComparison.Ordinal) ||
                host.StartsWith("192.168.", StringComparison.Ordinal) ||
                host.StartsWith("169.254.", StringComparison.Ordinal))
            {
                return false;
            }

            return true;
        }

        private static string FirstNonEmpty(Dictionary<string, string> dict, params string[] keys)
        {
            for (int i = 0; i < keys.Length; i++)
            {
                if (dict.TryGetValue(keys[i], out string val) && !string.IsNullOrWhiteSpace(val))
                {
                    return val;
                }
            }

            return null;
        }
    }
}
