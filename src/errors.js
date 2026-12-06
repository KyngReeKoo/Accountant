export function httpError(status, message) {
  const error = new Error(message);
  error.status = status;
  return error;
}

export function notFound(what) {
  return httpError(404, `${what} not found.`);
}

export function assert(condition, status, message) {
  if (!condition) throw httpError(status, message);
}
