// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
/** Lightweight client telemetry hook for UX funnel and error tracking. */

export function trackAdminEvent(
  event: string,
  properties?: Record<string, unknown>,
): void {
  if (typeof window === 'undefined' || typeof window.dispatchEvent !== 'function') {
    return;
  }
  try {
    window.dispatchEvent(
      new CustomEvent('synapsedx:telemetry', {
        detail: { event, properties, at: new Date().toISOString() },
      }),
    );
  } catch {
    /* Telemetry must never block user interactions. */
  }
}
