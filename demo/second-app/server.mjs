// Spoke & Sprocket: a second, deliberately different demo app.
//
// It exists to show that the FlowGuard check is not tied to TaskPilot. It shares
// nothing with it: no framework, no build step, no dependencies, other labels,
// another port, and a classic server-rendered form that posts and reloads.
//
//   node server.mjs                              the correct app, on port 4310
//   REPAIR_SHOP_BUG=drop-values node server.mjs  a disclosed, planted bug: when a
//                                                booking is rejected, the form comes
//                                                back without what the user typed
//
// All data is made up and kept in memory until the process stops.

import http from 'node:http';

const PORT = Number(process.env.PORT ?? 4310);
const DROP_VALUES = process.env.REPAIR_SHOP_BUG === 'drop-values';
const BIKES = ['City bike', 'Road bike', 'Mountain bike', 'E-bike'];
const bookings = new Map();

const escapeHtml = (text) =>
  String(text).replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);

const page = (title, body) => `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)} | Spoke &amp; Sprocket</title>
<style>
  :root { --ink: #1f2a1c; --leaf: #2f6b3a; --paper: #fbfaf5; --line: #b9c2b0; --warn: #9c2f1f; }
  * { box-sizing: border-box; }
  body { margin: 0; background: var(--paper); color: var(--ink); font: 1rem/1.5 Georgia, 'Times New Roman', serif; }
  header { padding: 1rem 1.25rem; border-bottom: 3px double var(--line); }
  header a { color: var(--ink); font-size: 1.35rem; font-weight: bold; text-decoration: none; }
  main { max-width: 36rem; margin: 0 auto; padding: 1.5rem 1.25rem 3rem; }
  h1 { margin: 0 0 0.5rem; font-size: 1.9rem; line-height: 1.15; }
  label, legend { display: block; margin-top: 1.1rem; font-weight: bold; }
  input, select, textarea { width: 100%; margin-top: 0.3rem; padding: 0.55rem 0.6rem; border: 1px solid #5d6a57; border-radius: 3px; background: #fff; color: var(--ink); font: 1rem/1.4 Verdana, Geneva, sans-serif; }
  input[type=checkbox] { width: auto; margin-right: 0.5rem; }
  .check { display: flex; align-items: center; font-weight: normal; }
  .error { margin: 1rem 0 0; padding: 0.75rem 1rem; border: 2px solid var(--warn); background: #fff; color: var(--warn); font-weight: bold; }
  button { margin-top: 1.5rem; padding: 0.7rem 1.4rem; border: 0; border-radius: 3px; background: var(--leaf); color: #fff; font: bold 1rem Verdana, Geneva, sans-serif; cursor: pointer; }
  :focus-visible { outline: 3px solid #d9a400; outline-offset: 2px; }
  dl { display: grid; grid-template-columns: max-content 1fr; gap: 0.4rem 1.25rem; padding: 1rem; border: 1px solid var(--line); background: #fff; }
  dt { font-weight: bold; } dd { margin: 0; overflow-wrap: anywhere; }
  footer { max-width: 36rem; margin: 0 auto; padding: 0 1.25rem 2rem; color: #4d5a48; font-size: 0.9rem; }
</style>
</head>
<body>
<header><a href="/">Spoke &amp; Sprocket</a></header>
<main>${body}</main>
<footer>Demo workshop with made-up data. Nothing is stored after the server stops, and nobody is contacted.</footer>
</body>
</html>`;

function form(values = {}, error = '') {
  const v = (name) => escapeHtml(values[name] ?? '');
  const options = ['<option value="">Choose a bike type</option>']
    .concat(BIKES.map((bike) => `<option${values.bike === bike ? ' selected' : ''}>${escapeHtml(bike)}</option>`))
    .join('');
  return page(
    'Book a repair',
    `<h1>Book a repair</h1>
<p>Tell us what is wrong with your bike. We will confirm the day by message.</p>
${error ? `<p class="error" role="alert">${escapeHtml(error)}</p>` : ''}
<form method="post" action="/book" novalidate>
  <label for="rider">Your name</label>
  <input id="rider" name="rider" value="${v('rider')}" autocomplete="off">
  <label for="bike">Bike type</label>
  <select id="bike" name="bike">${options}</select>
  <label for="problem">What needs fixing</label>
  <textarea id="problem" name="problem" rows="4">${v('problem')}</textarea>
  <label for="day">Preferred day</label>
  <input id="day" name="day" type="date" value="${v('day')}">
  <label for="contact">Email or mobile number</label>
  <input id="contact" name="contact" value="${v('contact')}" autocomplete="off"${error ? ' autofocus' : ''}>
  <label class="check" for="text"><input id="text" name="text" type="checkbox"${values.text ? ' checked' : ''}> Message me when it is ready</label>
  <button type="submit">Request booking</button>
</form>`,
  );
}

function validate(values) {
  if (!values.rider?.trim()) return 'Enter your name.';
  if (!BIKES.includes(values.bike)) return 'Choose a bike type.';
  if (!values.problem?.trim()) return 'Tell us what needs fixing.';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(values.day ?? '')) return 'Choose a preferred day.';
  const contact = (values.contact ?? '').trim();
  const isEmail = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(contact);
  const isPhone = /^\+?[\d\s-]{7,}$/.test(contact);
  if (!isEmail && !isPhone) return 'Enter an email address or a mobile number we can reach you on.';
  return '';
}

const send = (response, status, html, headers = {}) => {
  response.writeHead(status, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', ...headers });
  response.end(html);
};

const server = http.createServer((request, response) => {
  const url = new URL(request.url ?? '/', `http://127.0.0.1:${PORT}`);

  if (request.method === 'GET' && url.pathname === '/') return send(response, 200, form());

  if (request.method === 'POST' && url.pathname === '/book') {
    let body = '';
    request.on('data', (chunk) => {
      body += chunk;
      if (body.length > 20_000) request.destroy();
    });
    request.on('end', () => {
      const values = Object.fromEntries(new URLSearchParams(body));
      const error = validate(values);
      if (error) {
        // The planted bug: forget everything except the contact field.
        const shown = DROP_VALUES ? { contact: values.contact } : values;
        return send(response, 422, form(shown, error));
      }
      const id = `r${bookings.size + 1}`;
      bookings.set(id, values);
      response.writeHead(303, { location: `/booked/${id}` });
      response.end();
    });
    return undefined;
  }

  const booked = /^\/booked\/(r\d+)$/.exec(url.pathname);
  if (request.method === 'GET' && booked && bookings.has(booked[1])) {
    const b = bookings.get(booked[1]);
    return send(
      response,
      200,
      page(
        'Repair requested',
        `<h1>Repair requested</h1>
<p role="status">Thanks, ${escapeHtml(b.rider)}. We have your request and will confirm the day.</p>
<dl>
  <dt>Bike</dt><dd>${escapeHtml(b.bike)}</dd>
  <dt>Job</dt><dd>${escapeHtml(b.problem)}</dd>
  <dt>Preferred day</dt><dd>${escapeHtml(b.day)}</dd>
  <dt>Contact</dt><dd>${escapeHtml(b.contact)}</dd>
  <dt>Ready message</dt><dd>${b.text ? 'Yes' : 'No'}</dd>
</dl>
<p><a href="/">Book another repair</a></p>`,
      ),
    );
  }

  return send(response, 404, page('Not found', '<h1>Not found</h1><p><a href="/">Book a repair</a></p>'));
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`Spoke & Sprocket is listening on http://127.0.0.1:${PORT}${DROP_VALUES ? ' (planted bug: drop-values)' : ''}`);
});
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => server.close(() => process.exit(0)));
