// A tiny form app used only by FlowGuard's own tests. It has nothing to do with
// the TaskPilot demo: different labels, different behaviour switches.
//
//   node app-server.mjs            listens on PORT (default 0 = any free port)
//   import { startApp } from ...   for in-process use
//
// The form at /form?mode=... handles a rejected submission in different ways:
//   keeps        shows an error and keeps everything (correct)
//   clears       empties "Full name" and "Notes" at once (the classic bug)
//   clears-late  empties them 120 ms after showing the error
//   remounts     rebuilds the form, so the fields disappear and come back empty
//   unticks      keeps text but unticks the checkbox and resets the dropdown

import http from 'node:http';

const page = (title, body) => `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><title>${title}</title>
<style>body{font:16px system-ui,sans-serif;margin:24px;max-width:560px}label{display:block;margin-top:12px}
input,textarea,select{font:inherit;width:100%;box-sizing:border-box}input[type=checkbox]{width:auto}
[role=alert]{color:#a00000;margin-top:12px}button{font:inherit;margin-top:16px;padding:8px 14px}</style></head>
<body>${body}</body></html>`;

function formPage(mode, outsideOrigin) {
  return page(
    'Workshop sign-up',
    `<h1>Workshop sign-up</h1>
<form id="signup" novalidate>
  <label for="name">Full name</label><input id="name" name="name" autocomplete="off">
  <label for="notes">Notes</label><textarea id="notes" name="notes"></textarea>
  <label for="plan">Plan</label><select id="plan" name="plan"><option value="">Choose a plan</option><option value="std">Standard</option><option value="pro">Professional</option></select>
  <label><input type="checkbox" id="news" name="news"> Send me updates</label>
  <label for="email">Contact email</label><input id="email" name="email" autocomplete="off">
  <div id="error" role="alert"></div>
  <button type="submit">Sign up</button>
  <button type="button" id="locked" disabled>Locked action</button>
</form>
<p id="done" hidden>Thanks, you are signed up.</p>
<p style="display:none">Hidden helper text</p>
<script>
const mode = ${JSON.stringify(mode)};
const form = document.getElementById('signup');
const get = (id) => document.getElementById(id);
form.addEventListener('submit', (event) => {
  event.preventDefault();
  const ok = /^[^@\\s]+@[^@\\s]+\\.[^@\\s]+$/.test(get('email').value) && get('name').value.trim() !== '';
  if (ok) {
    form.hidden = true; get('done').hidden = false;
    history.pushState({}, '', '/done');
    return;
  }
  const clear = () => { get('name').value = ''; get('notes').value = ''; };
  if (mode === 'clears') clear();
  if (mode === 'unticks') { get('news').checked = false; get('plan').value = ''; }
  if (mode === 'remounts') {
    const html = form.innerHTML; form.innerHTML = '';
    setTimeout(() => { form.innerHTML = html; get('error').textContent = 'Enter a valid contact email.'; }, 150);
    return;
  }
  get('error').textContent = get('name').value.trim() === '' && mode !== 'clears' ? 'Enter your full name.' : 'Enter a valid contact email.';
  if (mode === 'clears-late') setTimeout(clear, 120);
  get('email').focus();
});
</script>
${outsideOrigin ? `<img alt="" src="${outsideOrigin}/pixel.png" width="1" height="1">` : ''}`,
  );
}

// A classic server-rendered form: it posts, the server answers with a new page.
//   /posted?drop=never|always|second&delay=MS&defer=MS
// "second" keeps the values on the first rejected post and drops them on the
// second one. The delay makes the old page linger, the way a slow server does.
// With "defer", a script submits the form a moment after the click instead of
// at once, the way a handler with an animation or an analytics call does.
function postedPage(query, values, error, attempt) {
  const value = (name) => String(values[name] ?? '').replace(/[&<"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '"': '&quot;' })[c]);
  return page(
    'Posted form',
    `<h1>Posted form</h1>
<form method="post" action="/posted?${query}">
  <input type="hidden" name="attempt" value="${attempt}">
  <label for="name">Full name</label><input id="name" name="name" value="${value('name')}">
  <label for="email">Contact email</label><input id="email" name="email" value="${value('email')}">
  ${error ? `<div role="alert">${error}</div>` : ''}
  <button type="submit">Send</button>
</form>
<script>
const defer = Number(new URLSearchParams(location.search).get('defer') ?? 0);
if (defer > 0) {
  const form = document.querySelector('form');
  form.addEventListener('submit', (event) => { event.preventDefault(); setTimeout(() => form.submit(), defer); });
}
</script>`,
  );
}

export function startApp({ port = 0, outsideOrigin = '' } = {}) {
  const server = http.createServer((request, response) => {
    const url = new URL(request.url ?? '/', 'http://app.invalid');
    const html = (body, status = 200) => {
      response.writeHead(status, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
      response.end(body);
    };
    if (url.pathname === '/form' || url.pathname === '/done') {
      return html(formPage(url.searchParams.get('mode') ?? 'keeps', url.searchParams.has('tracker') ? outsideOrigin : ''));
    }
    if (url.pathname === '/posted') {
      const query = url.searchParams.toString();
      if (request.method !== 'POST') return html(postedPage(query, {}, '', 0));
      let body = '';
      request.on('data', (chunk) => (body += chunk));
      request.on('end', () => {
        const values = Object.fromEntries(new URLSearchParams(body));
        const attempt = Number(values.attempt ?? 0) + 1;
        const drop = url.searchParams.get('drop') ?? 'never';
        const delay = Number(url.searchParams.get('delay') ?? 0);
        const valid = /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(values.email ?? '');
        setTimeout(() => {
          if (valid) {
            response.writeHead(303, { location: '/done' });
            response.end();
            return;
          }
          const forget = drop === 'always' || (drop === 'second' && attempt >= 2);
          html(postedPage(query, forget ? { email: values.email } : values, 'Enter a valid contact email.', attempt), 422);
        }, delay);
      });
      return undefined;
    }
    if (url.pathname === '/twins') {
      return html(page('Twins', '<label for="a">Reference</label><input id="a"><label for="b">Reference</label><input id="b">'));
    }
    if (url.pathname === '/links') {
      return html(page('Links', `<h1>Links</h1><a href="${outsideOrigin}/elsewhere">Partner site</a> <a href="/form">Sign-up form</a>`));
    }
    if (url.pathname === '/leave') {
      response.writeHead(302, { location: `${outsideOrigin}/elsewhere` });
      return response.end();
    }
    if (url.pathname === '/broken') {
      return html(page('Broken', '<h1>Broken</h1><script>throw new Error("boom from the page");</script>'));
    }
    if (url.pathname === '/health') {
      response.writeHead(200, { 'content-type': 'text/plain' });
      return response.end('ok');
    }
    return html(page('Not found', '<h1>Not found</h1>'), 404);
  });
  return new Promise((resolve) => {
    server.listen(port, '127.0.0.1', () => {
      const address = server.address();
      resolve({
        origin: `http://127.0.0.1:${address.port}`,
        close: () => new Promise((done) => { server.closeAllConnections(); server.close(() => done()); }),
      });
    });
  });
}

if (import.meta.url === `file://${process.argv[1]}` || process.argv[1]?.endsWith('app-server.mjs')) {
  if (process.env.APP_FAIL_AT_START) {
    console.error('fixture: refusing to start (APP_FAIL_AT_START is set)');
    process.exit(7);
  }
  const app = await startApp({ port: Number(process.env.PORT ?? 0), outsideOrigin: process.env.OUTSIDE_ORIGIN ?? '' });
  console.log(`fixture app listening on ${app.origin}`);
}
