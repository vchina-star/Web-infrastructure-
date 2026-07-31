// Standard VIN charset excludes I, O, Q (too easily confused with 1, 0, 9).
const VIN_RE = /^[A-HJ-NPR-Z0-9]{17}$/i;

function isValidVin(vin) {
  return typeof vin === 'string' && VIN_RE.test(vin.trim());
}

module.exports = { isValidVin };
