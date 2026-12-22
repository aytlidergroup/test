/**
 * AYT - optimizare traseu (proiect Apps Script SEPARAT).
 * Project Settings > Script properties:
 *   MAPS_KEY  = cheia Google (Routes API activat)
 *   ROUTE_PIN = un cod ales de tine (min. 6 caractere)
 * Deploy > New deployment > Web app > Execute as: Me, Access: Anyone
 */
const DAILY_LIMIT = 150; // apeluri Google pe zi, protectie pentru costuri

function doPost(e) {
  try {
    const body = JSON.parse(e.postData.contents);
    const props = PropertiesService.getScriptProperties();
    const pin = props.getProperty('ROUTE_PIN');
    if (!pin || String(body.pin) !== pin) return out_({ status: 'error', message: 'PIN greșit' });
    if (body.action !== 'route') return out_({ status: 'error', message: 'Acțiune necunoscută' });
    if (!body.origin || !body.destination || (body.stops || []).length > 25) {
      return out_({ status: 'error', message: 'Cerere invalidă (max. 25 opriri pe apel)' });
    }
    count_(props);

    const req = {
      origin: wp_(body.origin),
      destination: wp_(body.destination),
      intermediates: (body.stops || []).map(wp_),
      travelMode: 'DRIVE',
      routingPreference: 'TRAFFIC_AWARE',
      optimizeWaypointOrder: !!body.optimize && (body.stops || []).length > 1
    };
    // Google accepta doar ora de plecare din viitor
    if (body.departure && new Date(body.departure).getTime() > Date.now() + 60000) {
      req.departureTime = new Date(body.departure).toISOString();
    }

    const res = UrlFetchApp.fetch('https://routes.googleapis.com/directions/v2:computeRoutes', {
      method: 'post',
      contentType: 'application/json',
      headers: {
        'X-Goog-Api-Key': props.getProperty('MAPS_KEY'),
        'X-Goog-FieldMask': 'routes.duration,routes.staticDuration,routes.distanceMeters,routes.optimizedIntermediateWaypointIndex'
      },
      payload: JSON.stringify(req),
      muteHttpExceptions: true
    });
    const json = JSON.parse(res.getContentText());
    if (res.getResponseCode() !== 200 || !json.routes || !json.routes.length) {
      return out_({ status: 'error', message: (json.error && json.error.message) || 'Google nu a găsit traseul' });
    }
    const r = json.routes[0];
    return out_({
      status: 'success',
      order: req.optimizeWaypointOrder ? r.optimizedIntermediateWaypointIndex : (body.stops || []).map((_, i) => i),
      meters: r.distanceMeters || 0,
      seconds: parseInt(r.duration, 10) || 0,
      staticSeconds: parseInt(r.staticDuration, 10) || 0
    });
  } catch (err) {
    return out_({ status: 'error', message: String(err.message || err) });
  }
}

function wp_(p) {
  return p.lat !== undefined
    ? { location: { latLng: { latitude: Number(p.lat), longitude: Number(p.lng) } } }
    : { address: String(p.address) };
}

function count_(props) {
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const day = Utilities.formatDate(new Date(), 'Europe/Bucharest', 'yyyy-MM-dd');
    const [d, n] = (props.getProperty('USAGE') || '').split(':');
    const used = d === day ? Number(n) : 0;
    if (used >= DAILY_LIMIT) throw new Error('Limita zilnică atinsă');
    props.setProperty('USAGE', day + ':' + (used + 1));
  } finally {
    lock.releaseLock();
  }
}

function out_(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}
