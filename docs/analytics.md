# Analytics (PostHog)

Anonymous product analytics, to see what works and what breaks. Code lives in
`src/lib/telemetry.ts`; every event is typed there (`TelemetryEvents`) so a new
property can't slip in unreviewed.

## Privacy rules (keep these)

- No `identify()`, no person profiles (`personProfiles: 'never'`), no email, name,
  Clerk id or account id. Users are an anonymous per-install id.
- No autocapture, no session replay, no screen text or typed input.
- Subscription names, notes and exact amounts are never sent. Price is bucketed
  (`priceBucket`), category comes from the fixed `CATEGORIES` list.
- API errors carry only method, status and an id-stripped path (`normalizePath`).
- Users can switch it off in Account → Privacy (`optOut()`, persisted by PostHog).
- Turn on **Discard client IP data** in PostHog → Project settings, so IPs are not stored.

## Setup

1. Create a PostHog project and copy its public key (`phc_…`) and region host.
2. `eas env:create --name EXPO_PUBLIC_POSTHOG_KEY --value phc_xxx --environment production --visibility plaintext`
   and the same for `EXPO_PUBLIC_POSTHOG_HOST`.
3. Make a new native build (the SDK needs `expo-application`, `expo-device`,
   `expo-file-system`, `expo-localization`). With no key set, analytics is a no-op.

## Events → KPIs

| KPI | Events |
|---|---|
| Activation | `signup_started` → `signup_verification_sent` → `signup_completed` → `subscription_created` (`is_first: true`) |
| Sign-in health | `login_succeeded`, `login_failed` (`reason`), `login_verification_required` |
| Core use | `subscription_created/updated/deleted/paused/resumed`, `$screen` (overview, calendar, subscriptions, insights, add_subscription, subscription_detail, account) |
| Feature adoption | `forecast_range_changed`, `calendar_day_selected`, `calendar_month_changed`, `ai_insights_refreshed`, `theme_changed`, `push_reminders_toggled`, `avatar_changed` |
| What's broken | `api_error` (`status`, `path`), `ai_insights_loaded` with `empty: true` |
| Retention | PostHog's built-in `Application Opened` lifecycle event |
| Churn | `logout`, `account_deleted` |

Suggested PostHog dashboards: signup funnel; first-subscription-within-24h rate;
weekly retention on `Application Opened`; `api_error` by path and status;
share of `ai_insights_loaded` that is `empty`.

## Store disclosures

Declare analytics in Play Data safety / App Store privacy: "App interactions" and
"Diagnostics", not linked to identity, used for analytics only. Update the privacy policy.
