/* Fondeo frontend — API base configuration (single source of truth).
 *
 * Loaded before the app script. The app reads it as:
 *     var API_BASE = window.FONDEO_API_BASE || '/v1';
 * An already-set window.FONDEO_API_BASE is never overwritten, and the '/v1'
 * fallback in the app keeps backward compatibility when this file is absent.
 *
 * Production  : https://api.fondeo.store/v1   (site served at fondeo.store)
 * Development : http://localhost:3000/v1      (local NestJS API, PORT=3000)
 */
(function () {
  if (window.FONDEO_API_BASE) return;
  var host = location.hostname;
  var isLocal = host === 'localhost' || host === '127.0.0.1' || host === '';
  window.FONDEO_API_BASE = isLocal
    ? 'http://localhost:3000/v1'
    : 'https://api.fondeo.store/v1';
})();
