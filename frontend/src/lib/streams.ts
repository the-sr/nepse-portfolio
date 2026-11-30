import { useEffect, useRef } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { getAccessToken } from '@/lib/api';
import type { AlertEvent, MarketStatusInfo, Stock } from '@/types';

type PriceHandler = (stocks: Stock[]) => void;
type StatusHandler = (status: MarketStatusInfo['marketStatus']) => void;

// One EventSource shared by every price/status subscriber on the page.
const priceHandlers = new Set<PriceHandler>();
const statusHandlers = new Set<StatusHandler>();
let marketStream: EventSource | null = null;
let marketStreamRefs = 0;

function ensureMarketStream() {
  if (marketStream) return;
  marketStream = new EventSource('/api/market/stream');

  marketStream.addEventListener('prices', (event) => {
    try {
      const stocks = JSON.parse((event as MessageEvent).data) as Stock[];
      priceHandlers.forEach((handler) => handler(stocks));
    } catch {
      // Ignore malformed frames; the stream will send another tick.
    }
  });

  marketStream.addEventListener('status', (event) => {
    try {
      const status = JSON.parse((event as MessageEvent).data) as MarketStatusInfo['marketStatus'];
      statusHandlers.forEach((handler) => handler(status));
    } catch {
      // Ignore malformed frames; the stream will send another tick.
    }
  });
}

function acquireMarketStream() {
  ensureMarketStream();
  marketStreamRefs++;
}

function releaseMarketStream() {
  marketStreamRefs--;
  if (marketStreamRefs <= 0 && marketStream) {
    marketStream.close();
    marketStream = null;
    marketStreamRefs = 0;
  }
}

export function usePriceStream(onPrices: PriceHandler) {
  const handler = useRef(onPrices);
  handler.current = onPrices;

  useEffect(() => {
    const listener: PriceHandler = (stocks) => handler.current(stocks);
    priceHandlers.add(listener);
    acquireMarketStream();
    return () => {
      priceHandlers.delete(listener);
      releaseMarketStream();
    };
  }, []);
}

/** Keeps the React Query status cache fresh from the backend's 90s snapshot. */
export function useMarketStatusStream() {
  const queryClient = useQueryClient();

  useEffect(() => {
    const listener: StatusHandler = (status) => {
      queryClient.setQueryData<MarketStatusInfo>(['market-status'], (current) => {
        const base: MarketStatusInfo = current ?? { marketStatus: status };
        return { ...base, marketStatus: status };
      });
    };
    statusHandlers.add(listener);
    acquireMarketStream();
    return () => {
      statusHandlers.delete(listener);
      releaseMarketStream();
    };
  }, [queryClient]);
}

export function useAlertStream(onAlert: (event: AlertEvent) => void) {
  const handler = useRef(onAlert);
  handler.current = onAlert;
  const token = getAccessToken();

  useEffect(() => {
    if (!token) return;
    const source = new EventSource(`/api/alerts/stream?access_token=${encodeURIComponent(token)}`);
    const listener = (event: MessageEvent) => {
      try {
        handler.current(JSON.parse(event.data) as AlertEvent);
      } catch {
        // Ignore malformed frames.
      }
    };
    source.addEventListener('alert', listener as EventListener);
    return () => {
      source.removeEventListener('alert', listener as EventListener);
      source.close();
    };
  }, [token]);
}
