export function notFoundHandler(req, res) {
  res.status(404).json({ error: `Route ${req.method} ${req.originalUrl} not found` });
}

export function errorHandler(error, _req, res, _next) {
  if (error.type === 'entity.parse.failed') {
    res.status(400).json({ error: 'Invalid JSON payload' });
    return;
  }

  const status = error.status ?? 500;

  if (status >= 500) {
    console.error(error);
  }

  const body = { error: error.message || 'Internal server error' };
  if (error.details) {
    body.details = error.details;
  }

  res.status(status).json(body);
}
