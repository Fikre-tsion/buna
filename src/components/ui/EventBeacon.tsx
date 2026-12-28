'use client';

import { useEffect, useRef } from 'react';

interface EventBeaconProps {
  event:
    | 'lot_viewed'
    | 'checkout_started'
    | 'eudr_generated'
    | 'sample_paid'
    | 'wire_proof_uploaded'
    | 'reorder_sent';
  properties?: Record<string, string | number | boolean | null>;
}

/**
 * Lightweight non-blocking fire-and-forget event beacon relaying to /api/events.
 * Sends zero PII (server allowlists event names and properties).
 */
export function EventBeacon({ event, properties }: EventBeaconProps) {
  const sentRef = useRef(false);

  useEffect(() => {
    if (sentRef.current) return;
    sentRef.current = true;
    const payload = JSON.stringify({ event, properties: properties ?? {} });
    try {
      if (typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function') {
        const blob = new Blob([payload], { type: 'application/json' });
        navigator.sendBeacon('/api/events', blob);
        return;
      }
    } catch {
      // Fall through to fetch.
    }
    void fetch('/api/events', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: payload,
      keepalive: true,
    }).catch(() => {});
  }, [event, properties]);

  return null;
}
