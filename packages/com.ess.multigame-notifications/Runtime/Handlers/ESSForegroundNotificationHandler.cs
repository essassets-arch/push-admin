using System;
using System.Collections.Generic;
using ESS.MultiGameNotifications.Models;
using ESS.MultiGameNotifications.Utilities;

namespace ESS.MultiGameNotifications.Handlers
{
    /// <summary>
    /// Deduplicates and routes foreground notifications without interrupting gameplay
    /// or duplicating system-tray notifications.
    /// </summary>
    public sealed class ESSForegroundNotificationHandler
    {
        private readonly int _maxDedupeCacheSize;
        private readonly HashSet<string> _seenKeys = new HashSet<string>(StringComparer.Ordinal);
        private readonly Queue<string> _seenOrder = new Queue<string>();

        public event Action<ESSNotificationPayload> NotificationReceivedInForeground;

        public ESSForegroundNotificationHandler(int maxDedupeCacheSize = 64)
        {
            _maxDedupeCacheSize = Math.Max(8, maxDedupeCacheSize);
        }

        public bool HandleForegroundMessage(ESSNotificationPayload payload)
        {
            if (payload == null)
            {
                return false;
            }

            string key = payload.EffectiveDeduplicationKey;
            if (!TryRecordUniqueKey(key))
            {
                ESSNotificationLogger.Debug($"Suppressed duplicate foreground notification '{key}'.");
                return false;
            }

            ESSNotificationLogger.Info($"Foreground notification received (campaign={payload.CampaignId}, type={payload.NotificationType}).");
            NotificationReceivedInForeground?.Invoke(payload);
            return true;
        }

        private bool TryRecordUniqueKey(string key)
        {
            if (string.IsNullOrEmpty(key))
            {
                return true;
            }

            if (_seenKeys.Contains(key))
            {
                return false;
            }

            _seenKeys.Add(key);
            _seenOrder.Enqueue(key);
            while (_seenOrder.Count > _maxDedupeCacheSize)
            {
                string oldest = _seenOrder.Dequeue();
                _seenKeys.Remove(oldest);
            }

            return true;
        }
    }
}
