/**
 * Anonymous product analytics (PostHog). The point is to see what works and
 * what breaks — never who the user is — so by design:
 *  - no `identify()`, no person profiles, no email / name / account id;
 *  - no autocapture, no session replay, no screen text or typed input;
 *  - events carry only coarse, allow-listed properties (see `TelemetryEvents`),
 *    amounts are bucketed, and API paths have ids stripped.
 *
 * The SDK is loaded lazily behind a try/catch for the same reason as the other
 * native-backed libs here: a binary built before it was added must degrade to
 * "no analytics" instead of crashing at import. With no key configured, every
 * call is a silent no-op.
 */
import type PostHogType from 'posthog-react-native';

const KEY = process.env.EXPO_PUBLIC_POSTHOG_KEY?.trim();
const HOST = process.env.EXPO_PUBLIC_POSTHOG_HOST?.trim() || 'https://us.i.posthog.com';

/** Every event the app sends, with the only properties each may carry. */
export interface TelemetryEvents {
  // Acquisition & activation
  signup_started: undefined;
  signup_verification_sent: undefined;
  signup_completed: undefined;
  login_succeeded: undefined;
  login_failed: { reason: 'invalid_credentials' | 'network' | 'other' };
  login_verification_required: undefined;
  logout: undefined;
  account_deleted: undefined;
  // Core loop
  subscription_created: {
    category: string;
    billing_cycle: string;
    currency: string;
    price_bucket: string;
    is_first: boolean;
  };
  subscription_updated: undefined;
  subscription_deleted: undefined;
  subscription_paused: undefined;
  subscription_resumed: undefined;
  // Feature usage
  forecast_range_changed: { months: number };
  calendar_day_selected: undefined;
  calendar_month_changed: undefined;
  ai_insights_loaded: { count: number; empty: boolean };
  ai_insights_refreshed: undefined;
  theme_changed: { mode: string };
  push_reminders_toggled: { enabled: boolean };
  avatar_changed: undefined;
  // Health
  api_error: { method: string; path: string; status: number | 'network' | 'timeout' };
}

export type TelemetryEvent = keyof TelemetryEvents;

let client: PostHogType | null | undefined;

function getClient(): PostHogType | null {
  if (client !== undefined) return client;
  client = null;
  if (!KEY) return client;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { default: PostHog } = require('posthog-react-native') as typeof import('posthog-react-native');
    client = new PostHog(KEY, {
      host: HOST,
      personProfiles: 'never',
      disableGeoip: true,
      enableSessionReplay: false,
      captureAppLifecycleEvents: true,
      flushAt: 10,
      flushInterval: 30_000,
    });
  } catch {
    client = null;
  }
  return client;
}

/** Call once at startup so lifecycle events and the opt-out state load early. */
export function initTelemetry(): void {
  getClient();
}

export function track<E extends TelemetryEvent>(
  event: E,
  ...props: TelemetryEvents[E] extends undefined ? [] : [TelemetryEvents[E]]
): void {
  try {
    void getClient()?.capture(event, props[0] as Record<string, never> | undefined);
  } catch {
    // Analytics must never be able to break the app.
  }
}

/** Logical screen name for a route; never includes a record id. */
export function trackScreen(name: string): void {
  try {
    void getClient()?.screen(name);
  } catch {
    // see track()
  }
}

export function isTelemetryEnabled(): boolean {
  const c = getClient();
  return c ? !c.optedOut : false;
}

export function isTelemetryAvailable(): boolean {
  return getClient() !== null;
}

export async function setTelemetryEnabled(enabled: boolean): Promise<void> {
  const c = getClient();
  if (!c) return;
  try {
    if (enabled) await c.optIn();
    else await c.optOut();
  } catch {
    // see track()
  }
}

/** Coarse price bands so exact amounts never leave the device. */
export function priceBucket(amount: number): string {
  if (!(amount > 0)) return '0';
  if (amount < 100) return '<100';
  if (amount < 500) return '100-499';
  if (amount < 1000) return '500-999';
  if (amount < 5000) return '1000-4999';
  return '5000+';
}

/** Replaces ids / numbers / uuids in a request path: "/subscriptions/ab12" → "/subscriptions/:id". */
export function normalizePath(path: string): string {
  return path
    .split('?')[0]
    .split('/')
    .map((part) => (/^[0-9a-f-]{8,}$/i.test(part) || /^\d+$/.test(part) ? ':id' : part))
    .join('/');
}
