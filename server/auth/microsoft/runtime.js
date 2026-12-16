/** @type {Record<string, any> | null} */
let runtimeOverride = null;

/**
 * Test-only dependency override.
 * @param {Record<string, any> | null} next
 */
export function setMicrosoftAuthRuntime(next) {
  runtimeOverride = next;
}

export function getMicrosoftAuthRuntime() {
  return runtimeOverride;
}
