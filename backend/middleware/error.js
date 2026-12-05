// wraps async route handlers so errors reach the error middleware
const asyncHandler = (fn) => (req, res, next) =>
  Promise.resolve(fn(req, res, next)).catch(next);

const notFound = (req, res) =>
  res.status(404).json({ message: `Route not found: ${req.originalUrl}` });

const errorHandler = (err, req, res, next) => {
  let status = err.status || (res.statusCode !== 200 ? res.statusCode : 500);
  let message = err.message || 'Server error';

  if (err.name === 'ValidationError') {
    status = 400;
    message = Object.values(err.errors).map((e) => e.message).join(', ');
  }
  if (err.name === 'CastError') {
    status = 404;
    message = 'Resource not found';
  }
  if (err.code === 11000) {
    status = 400;
    message = `${Object.keys(err.keyValue)[0]} already exists`;
  }
  res.status(status).json({ message });
};

// helper: create an error with a status code
const httpError = (status, message) => {
  const e = new Error(message);
  e.status = status;
  return e;
};

module.exports = { asyncHandler, notFound, errorHandler, httpError };