const TIMEOUT_MS = 6000;
const HOST = 'check-car-insurance-italy-controllo-assicurazione-targa-italia.p.rapidapi.com';

// Third-party plate lookup, used as an optional cross-check alongside the
// policy record an owner enters by hand. Covers Italian-registered plates,
// so it will not return a match for most vehicles in this app, and that is
// expected, not a bug: it is presented as "additional verification if your
// plate is Italian-registered" rather than a required step.
async function checkInsuranceByPlate(plateNumber, vehicleType = 'car') {
  if (!process.env.RAPIDAPI_KEY) {
    return { ok: false, reason: 'not_configured' };
  }

  const url = `https://${HOST}/insurance?plateNumber=${encodeURIComponent(plateNumber)}&vehicleType=${encodeURIComponent(vehicleType)}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);

  let res;
  try {
    res = await fetch(url, {
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        'x-rapidapi-host': HOST,
        'x-rapidapi-key': process.env.RAPIDAPI_KEY,
      },
    });
  } catch (err) {
    return { ok: false, reason: 'timeout_or_network' };
  } finally {
    clearTimeout(timer);
  }

  const body = await res.json().catch(() => null);

  if (!res.ok || !body) {
    return { ok: false, reason: 'upstream_error', detail: body && body.message };
  }
  if (body.message && !body.insured && !body.data) {
    // The API returns a plain { message } object for subscription and
    // plan errors instead of an HTTP error status.
    return { ok: false, reason: 'upstream_error', detail: body.message };
  }

  return { ok: true, data: body };
}

module.exports = { checkInsuranceByPlate };
