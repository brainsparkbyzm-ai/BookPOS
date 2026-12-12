/**
 * Merge an edited store profile into existing settings without dropping
 * device-specific integration configuration (cloud URL/token/store ID, etc.).
 * Values not present in the submitted profile are intentionally preserved.
 */
export function mergeStoreSettings(existing = {}, submitted = {}) {
  return {
    ...existing,
    ...submitted,
    id: 'main'
  };
}
