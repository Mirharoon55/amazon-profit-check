// A small server for trying the page on your own computer: npm start
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('.', import.meta.url));
const types = { '.html': 'text/html', '.mjs': 'text/javascript', '.csv': 'text/csv', '.txt': 'text/plain' };
const port = Number(process.env.PORT ?? 8120);

createServer(async (request, response) => {
  try {
    const path = fileURLToPath(new URL(`.${new URL(request.url, 'http://localhost').pathname}`, import.meta.url));
    const file = path.endsWith(sep) ? `${path}index.html` : path;
    if (!file.startsWith(root) || !types[extname(file)]) throw new Error('not served');
    const body = await readFile(file);
    response.writeHead(200, { 'content-type': `${types[extname(file)]}; charset=utf-8`, 'cache-control': 'no-store' }).end(body);
  } catch {
    response.writeHead(404).end('Not found');
  }
}).listen(port, '127.0.0.1', () => console.log(`http://localhost:${port}`));
