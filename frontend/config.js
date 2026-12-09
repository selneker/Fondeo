/* Fondeo frontend — API base configuration (single source of truth).
 *
 * Loaded before the app script. The app reads it as:
 *     var API_BASE = window.FONDEO_API_BASE || '/v1';
 * An already-set window.FONDEO_API_BASE is never overwritten, and the '/v1'
 * fallback in the app keeps backward compatibility when this file is absent.
 *
 * Production   : https://api.fondeo.store/v1   (fondeo.store / www.fondeo.store)
 * Development  : http://localhost:3000/v1      (local NestJS API, PORT=3000)
 * Preview      : https://preview.invalid/v1    (never calls production; set
 *                window.FONDEO_PREVIEW_API_BASE before this script to point a
 *                Pages preview at a preview backend once one exists)
 */
(function () {
  if (window.FONDEO_API_BASE) return;
  var host = location.hostname;

  if (host === 'localhost' || host === '127.0.0.1' || host === '') {
    window.FONDEO_API_BASE = 'http://localhost:3000/v1';
    return;
  }
  if (host === 'fondeo.store' || host === 'www.fondeo.store') {
    window.FONDEO_API_BASE = 'https://api.fondeo.store/v1';
    return;
  }
  /* The Worker's own *.workers.dev address, used until the apex DNS records
     are moved to the Worker. Same API, so cookies and CORS behave the same. */
  if (host === 'fondeo.selnekerdino.workers.dev') {
    window.FONDEO_API_BASE = 'https://api.fondeo.store/v1';
    return;
  }

  /* Any other host is a Pages preview (or unknown). Never fall back to the
     production API: '.invalid' never resolves, so the app shows its normal
     "API injoignable" state instead of hitting production by accident. */
  window.FONDEO_API_BASE = window.FONDEO_PREVIEW_API_BASE || 'https://preview.invalid/v1';
})();