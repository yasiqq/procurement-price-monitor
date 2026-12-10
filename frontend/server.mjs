import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const host = '127.0.0.1';
const port = Number(process.env.FRONTEND_PORT ?? 5173);
const api = 'http://127.0.0.1:8000';
const files = new Map([
  ['/', ['index.html', 'text/html']],
  ['/styles.css', ['styles.css', 'text/css']],
  ['/app.js', ['app.js', 'text/javascript']],
  ['/chart.js', ['chart.js', 'text/javascript']],
]);
const apiRoute = /^\/api\/(dashboard\/(monthly|supplier)-overpayments|purchases|commodities(\/\d+\/quotes)?)$/;

function send(response, status, type, body) {
  response.writeHead(status, {
    'Content-Type': type + '; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  response.end(body);
}

const server = createServer(async (request, response) => {
  const url = new URL(request.url, 'http://localhost');
  if (request.method !== 'GET') {
    response.setHeader('Allow', 'GET');
    return send(response, 405, 'text/plain', 'Method not allowed');
  }
  if (apiRoute.test(url.pathname)) {
    try {
      const upstream = await fetch(api + url.pathname + url.search, {
        signal: AbortSignal.timeout(8000),
        redirect: 'error',
      });
      return send(response, upstream.status, 'application/json', await upstream.text());
    } catch {
      return send(response, 502, 'application/json', JSON.stringify({
        detail: 'FastAPI недоступен. Проверьте, что он запущен на 127.0.0.1:8000.',
      }));
    }
  }
  const file = files.get(url.pathname);
  if (!file) return send(response, 404, 'text/plain', 'Not found');
  const [name, type] = file;
  try {
    const body = await readFile(fileURLToPath(new URL(name, import.meta.url)));
    send(response, 200, type, body);
  } catch {
    send(response, 500, 'text/plain', 'Could not read frontend file');
  }
});

server.on('error', (error) => {
  console.error(error.message);
  process.exitCode = 1;
});
server.listen(port, host, () => {
  console.log(`Procurement Price Monitor — http://${host}:${server.address().port}`);
});
