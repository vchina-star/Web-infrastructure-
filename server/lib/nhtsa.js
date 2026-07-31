const TIMEOUT_MS = 5000;

// NHTSA vPIC VIN decode API: https://vpic.nhtsa.dot.gov/api/
// decodevinvalues returns Results as a single flat object (unlike
// decodevin, which returns Variable/Value pairs).
async function decodeVin(vin) {
  const url = `https://vpic.nhtsa.dot.gov/api/vehicles/decodevinvalues/${encodeURIComponent(vin)}?format=json`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);

  let res;
  try {
    res = await fetch(url, { signal: controller.signal });
  } catch (err) {
    return { ok: false, reason: 'timeout_or_network' };
  } finally {
    clearTimeout(timer);
  }

  if (!res.ok) {
    return { ok: false, reason: 'upstream_error' };
  }

  const body = await res.json();
  const result = body.Results && body.Results[0];

  if (!result || !result.Make || result.ErrorCode !== '0') {
    return { ok: false, reason: 'not_found' };
  }

  return {
    ok: true,
    make: result.Make,
    model: result.Model || '',
    year: result.ModelYear || '',
  };
}

module.exports = { decodeVin };
