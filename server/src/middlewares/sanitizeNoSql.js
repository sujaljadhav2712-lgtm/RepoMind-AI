function stripDangerousKeys(value, depth = 0) {
  if (depth > 10 || value === null || value === undefined) {
    return value;
  }

  if (Array.isArray(value)) {
    return value.map((item) => stripDangerousKeys(item, depth + 1));
  }

  if (typeof value === 'object') {
    const clean = {};
    for (const [key, val] of Object.entries(value)) {
      if (key.startsWith('$') || key.includes('.')) {
        continue;
      }
      clean[key] = stripDangerousKeys(val, depth + 1);
    }
    return clean;
  }

  return value;
}

/**
 * Prevents MongoDB operator injection ($gt, $ne, dotted paths) across body, query, and params.
 */
export function sanitizeNoSql(req, _res, next) {
  if (req.body && typeof req.body === 'object') {
    req.body = stripDangerousKeys(req.body);
  }
  if (req.query && typeof req.query === 'object') {
    const cleanedQuery = stripDangerousKeys(req.query);
    for (const key of Object.keys(req.query)) {
      if (!(key in cleanedQuery)) {
        delete req.query[key];
      } else {
        req.query[key] = cleanedQuery[key];
      }
    }
  }
  if (req.params && typeof req.params === 'object') {
    req.params = stripDangerousKeys(req.params);
  }
  next();
}
