// Express 4 doesn't forward rejected promises from async handlers to
// next() on its own; without this, a thrown/rejected query hangs the
// request instead of hitting the error middleware.
function asyncHandler(fn) {
  return (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
}

module.exports = asyncHandler;
