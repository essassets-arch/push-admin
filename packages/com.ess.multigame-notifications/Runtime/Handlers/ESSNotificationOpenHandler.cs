using System;
using System.Collections.Generic;
using ESS.MultiGameNotifications.Core;
using ESS.MultiGameNotifications.Models;
using ESS.MultiGameNotifications.Utilities;
using UnityEngine;

namespace ESS.MultiGameNotifications.Handlers
{
    /// <summary>
    /// Handles background and terminated-app notification opens, redirects validated public HTTPS
    /// click URLs to the device browser (when AutoOpenHttpsClickUrls is enabled), and validates
    /// in-game deep links against an explicit per-game scheme allowlist while preserving non-push
    /// OAuth routes (e.g., carromclash://oauth).
    /// </summary>
    public sealed class ESSNotificationOpenHandler
    {
        private readonly ESSNotificationSettings _settings;
        private readonly Action<string> _externalUrlOpener;
        private readonly HashSet<string> _handledOpenKeys = new HashSet<string>(StringComparer.Ordinal);

        public event Action<ESSNotificationPayload> NotificationOpened;
        public event Action<string, ESSNotificationPayload> DeepLinkValidated;

        public ESSNotificationOpenHandler(
            ESSNotificationSettings settings,
            Action<string> externalUrlOpener = null)
        {
            _settings = settings;
            _externalUrlOpener = externalUrlOpener ?? Application.OpenURL;
        }

        public bool HandleNotificationOpen(ESSNotificationPayload payload)
        {
            if (payload == null)
            {
                return false;
            }

            string openKey = "open:" + payload.EffectiveDeduplicationKey;
            if (_handledOpenKeys.Contains(openKey))
            {
                ESSNotificationLogger.Debug($"Suppressed duplicate notification open '{openKey}'.");
                return false;
            }

            _handledOpenKeys.Add(openKey);
            NotificationOpened?.Invoke(payload);

            string destination = !string.IsNullOrWhiteSpace(payload.ClickUrl)
                ? payload.ClickUrl
                : payload.DeepLink;

            if (!string.IsNullOrWhiteSpace(destination))
            {
                if (IsDeepLinkAllowed(destination, out string rejectionReason))
                {
                    DeepLinkValidated?.Invoke(destination, payload);

                    bool shouldAutoOpenWeb = _settings == null || _settings.AutoOpenHttpsClickUrls;
                    if (shouldAutoOpenWeb &&
                        destination.Trim().StartsWith("https://", StringComparison.OrdinalIgnoreCase))
                    {
                        try
                        {
                            _externalUrlOpener?.Invoke(destination.Trim());
                        }
                        catch (Exception ex)
                        {
                            ESSNotificationLogger.Warn($"Could not open notification click URL '{destination}': {ex.Message}");
                        }
                    }
                }
                else
                {
                    ESSNotificationLogger.Warn($"Blocked push destination '{destination}': {rejectionReason}");
                }
            }

            return true;
        }

        public bool IsDeepLinkAllowed(string deepLink, out string rejectionReason)
        {
            rejectionReason = null;
            if (!ESSNotificationPayload.IsSafeDeepLinkSyntax(deepLink))
            {
                rejectionReason = "Failed URI syntax or unsafe scheme check.";
                return false;
            }

            string trimmed = deepLink.Trim();

            // Never hijack OAuth or reserved non-push game deep-link routes!
            if (_settings?.ReservedNonPushDeepLinkPrefixes != null)
            {
                for (int i = 0; i < _settings.ReservedNonPushDeepLinkPrefixes.Length; i++)
                {
                    string reserved = _settings.ReservedNonPushDeepLinkPrefixes[i];
                    if (!string.IsNullOrWhiteSpace(reserved) &&
                        trimmed.StartsWith(reserved.Trim(), StringComparison.OrdinalIgnoreCase))
                    {
                        rejectionReason = $"Deep link matches reserved non-push prefix '{reserved}'.";
                        return false;
                    }
                }
            }

            int schemeEnd = trimmed.IndexOf("://", StringComparison.Ordinal);
            string scheme = trimmed.Substring(0, schemeEnd).ToLowerInvariant();

            if (_settings?.AllowedDeepLinkSchemes != null && _settings.AllowedDeepLinkSchemes.Length > 0)
            {
                for (int i = 0; i < _settings.AllowedDeepLinkSchemes.Length; i++)
                {
                    string allowed = _settings.AllowedDeepLinkSchemes[i];
                    if (!string.IsNullOrWhiteSpace(allowed) &&
                        string.Equals(scheme, allowed.Trim(), StringComparison.OrdinalIgnoreCase))
                    {
                        return true;
                    }
                }

                rejectionReason = $"Scheme '{scheme}' is not in AllowedDeepLinkSchemes.";
                return false;
            }

            return true;
        }
    }
}
