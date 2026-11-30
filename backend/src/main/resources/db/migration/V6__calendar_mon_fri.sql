-- NEPSE moved from a Sunday-Thursday week to Monday-Friday in April 2026.
-- V4 had rewritten the stored setting to the old week; restore the current one
-- while leaving any admin-configured session times intact.

UPDATE app_settings
SET setting_value = jsonb_set(
        setting_value::jsonb,
        '{tradingDays}',
        '["MON","TUE","WED","THU","FRI"]'::jsonb
    )::text,
    updated_at = NOW()
WHERE setting_key = 'market-calendar'
  AND setting_value ~ '^\s*\{';
