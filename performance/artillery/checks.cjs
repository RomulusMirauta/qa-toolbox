// Artillery processor: content checks and the custom metrics the ensure thresholds in smoke.yml read.
//
//   qa.response_time       histogram  every request, whole response incl. body (k6: http_req_duration)
//   qa.page.response_time  histogram  HTML pages only (k6: http_req_duration{kind:page})
//   qa.http_errors         counter    responses outside 2xx/3xx (k6: http_req_failed)
//   qa.check_failures      counter    status 200, expected content type, non-empty body (k6: check_failures)
//
// Artillery's own http.response_time stops at the first byte; the qa.* timings include the body, like k6.
// Both counters are emitted with 0 on every response, so they always exist and the ensure expressions
// never divide by a missing metric.

// What each URL must return (content type substring).
const EXPECT = {
  '/': 'text/html',
  '/cv/': 'text/html',
  '/robots.txt': 'text/plain',
  '/sitemap.xml': 'xml',
};

function check(req, res, context, events, next) {
  // The path relative to the target, so a target with a path prefix (a preview URL) still matches EXPECT.
  const base = new URL(context.vars.target || req.url).pathname.replace(/\/+$/, '');
  const path = new URL(req.url).pathname.slice(base.length) || '/';
  const expect = EXPECT[path] || '';
  const ms = res.timings?.phases?.total;
  if (typeof ms === 'number') {
    events.emit('histogram', 'qa.response_time', ms);
    if (expect === 'text/html') events.emit('histogram', 'qa.page.response_time', ms);
  }

  const status = res.statusCode;
  events.emit('counter', 'qa.http_errors', status >= 200 && status < 400 ? 0 : 1);

  const problems = [];
  if (status !== 200) problems.push(`status ${status}`);
  if (!String(res.headers['content-type'] || '').includes(expect)) problems.push(`content type ${res.headers['content-type']}`);
  if (!res.body || res.body.length === 0) problems.push('empty body');
  events.emit('counter', 'qa.check_failures', problems.length ? 1 : 0);
  if (problems.length) events.emit('counter', `qa.check_failed ${path}: ${problems.join(', ')}`, 1);
  return next();
}

// Think time: 1-2 s after every request, as in k6. Keeps the rate around 2-3 requests per second.
function thinkTime(context, events, next) {
  setTimeout(next, 1000 + Math.random() * 1000);
}

module.exports = { check, thinkTime };
