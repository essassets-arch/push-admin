'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

export type RealtimeConnectionStatus = 'connecting' | 'connected' | 'reconnecting' | 'paused';

export interface AnalyticsRealtimeMessage {
  type: 'connected' | 'subscribed' | 'pong' | 'analytics.updated';
  eventType?: string;
  gameId?: string | null;
  platform?: 'ANDROID' | 'IOS' | null;
  campaignId?: string | null;
  summary?: string;
  timestamp?: string;
  serverTime?: string;
  connectedClients?: number;
}

interface UseAnalyticsRealtimeOptions {
  enabled: boolean;
  gameId: string;
  platform: string;
  onUpdate: (msg: AnalyticsRealtimeMessage) => void;
}

export function useAnalyticsRealtime({
  enabled,
  gameId,
  platform,
  onUpdate,
}: UseAnalyticsRealtimeOptions) {
  const [status, setStatus] = useState<RealtimeConnectionStatus>(
    enabled ? 'connecting' : 'paused',
  );
  const [lastEventAt, setLastEventAt] = useState<string | null>(null);
  const [lastEventSummary, setLastEventSummary] = useState<string | null>(null);
  const [eventCount, setEventCount] = useState(0);

  const wsRef = useRef<WebSocket | null>(null);
  const onUpdateRef = useRef(onUpdate);
  const filterRef = useRef({ gameId, platform });
  const retryAttemptRef = useRef(0);
  const reconnectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pingTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const disposedRef = useRef(false);

  onUpdateRef.current = onUpdate;
  filterRef.current = { gameId, platform };

  const sendSubscription = useCallback((ws: WebSocket | null) => {
    if (!ws || ws.readyState !== WebSocket.OPEN) return;
    try {
      ws.send(
        JSON.stringify({
          type: 'subscribe',
          gameId: filterRef.current.gameId || null,
          platform: filterRef.current.platform || null,
        }),
      );
    } catch {
      // Ignore send errors on closing sockets
    }
  }, []);

  // Re-send filter subscription whenever gameId or platform changes
  useEffect(() => {
    sendSubscription(wsRef.current);
  }, [gameId, platform, sendSubscription]);

  useEffect(() => {
    disposedRef.current = false;

    const cleanupTimers = () => {
      if (reconnectTimerRef.current) {
        clearTimeout(reconnectTimerRef.current);
        reconnectTimerRef.current = null;
      }
      if (pingTimerRef.current) {
        clearInterval(pingTimerRef.current);
        pingTimerRef.current = null;
      }
    };

    if (!enabled) {
      cleanupTimers();
      if (wsRef.current) {
        wsRef.current.close(1000, 'Paused by user');
        wsRef.current = null;
      }
      setStatus('paused');
      return;
    }

    const connect = () => {
      if (disposedRef.current || typeof window === 'undefined') return;
      cleanupTimers();

      setStatus(retryAttemptRef.current === 0 ? 'connecting' : 'reconnecting');

      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      // Production Nginx upgrades same-origin /api/v1/ws/analytics directly to NestJS.
      // Local dev (Next.js on 3400 without WS rewrite) connects directly to local API 4400.
      const host =
        window.location.port === '3400' &&
        (window.location.hostname === '127.0.0.1' || window.location.hostname === 'localhost')
          ? `${window.location.hostname}:4400`
          : window.location.host;

      const wsUrl = `${proto}//${host}/api/v1/ws/analytics`;
      let ws: WebSocket;
      try {
        ws = new WebSocket(wsUrl);
      } catch {
        scheduleReconnect();
        return;
      }
      wsRef.current = ws;

      ws.onopen = () => {
        if (disposedRef.current) {
          ws.close(1000);
          return;
        }
        retryAttemptRef.current = 0;
        setStatus('connected');
        sendSubscription(ws);

        pingTimerRef.current = setInterval(() => {
          if (ws.readyState === WebSocket.OPEN) {
            try {
              ws.send(JSON.stringify({ type: 'ping' }));
            } catch {
              // Ignore
            }
          }
        }, 25_000);
      };

      ws.onmessage = (evt) => {
        if (disposedRef.current) return;
        try {
          const msg = JSON.parse(String(evt.data)) as AnalyticsRealtimeMessage;
          if (msg.type === 'analytics.updated') {
            setLastEventAt(msg.timestamp || new Date().toISOString());
            setLastEventSummary(msg.summary || 'Live analytics updated');
            setEventCount((c) => c + 1);
            onUpdateRef.current(msg);
          }
        } catch {
          // Ignore non-JSON frames
        }
      };

      ws.onerror = () => {
        // Error always precedes close; let onclose handle backoff cleanly
      };

      ws.onclose = (evt) => {
        cleanupTimers();
        if (wsRef.current === ws) {
          wsRef.current = null;
        }
        if (disposedRef.current || evt.code === 1000) return;

        // If access cookie expired, refresh silently before reconnecting
        const attemptRefreshAndReconnect = async () => {
          if (retryAttemptRef.current === 0) {
            try {
              await fetch('/api/v1/auth/refresh', {
                method: 'POST',
                credentials: 'include',
                headers: { 'Content-Type': 'application/json' },
              });
            } catch {
              // Proceed to normal backoff
            }
          }
          scheduleReconnect();
        };
        void attemptRefreshAndReconnect();
      };
    };

    const scheduleReconnect = () => {
      if (disposedRef.current) return;
      retryAttemptRef.current += 1;
      const delayMs = Math.min(15_000, 1000 * Math.pow(2, Math.min(retryAttemptRef.current - 1, 4)));
      setStatus('reconnecting');
      reconnectTimerRef.current = setTimeout(() => {
        connect();
      }, delayMs);
    };

    connect();

    return () => {
      disposedRef.current = true;
      cleanupTimers();
      if (wsRef.current) {
        wsRef.current.close(1000, 'Component unmounted');
        wsRef.current = null;
      }
    };
  }, [enabled, sendSubscription]);

  return {
    status,
    lastEventAt,
    lastEventSummary,
    eventCount,
  };
}
