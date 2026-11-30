import { createReadStream } from 'node:fs';
import { realpath, stat } from 'node:fs/promises';
import { createServer } from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DomainError } from '../domain/errors.js';
import { createRouter } from './router.js';

const DEFAULT_PUBLIC_DIR = fileURLToPath(new URL('../../public/', import.meta.url));

const CONTENT_TYPES = new Map([
  ['.css', 'text/css; charset=utf-8'],
  ['.html', 'text/html; charset=utf-8'],
  ['.ico', 'image/x-icon'],
  ['.js', 'text/javascript; charset=utf-8'],
  ['.json', 'application/json; charset=utf-8'],
  ['.png', 'image/png'],
  ['.svg', 'image/svg+xml'],
  ['.txt', 'text/plain; charset=utf-8'],
]);

const ERROR_STATUSES = new Map([
  ['VALIDATION', 400],
  ['INVALID_JSON', 400],
  ['PAYLOAD_TOO_LARGE', 413],
  ['NOT_FOUND', 404],
  ['FORBIDDEN', 403],
  ['INVALID_STATE', 409],
  ['INVALID_TRANSITION', 409],
  ['CONFLICT', 409],
]);

function sendJson(response, statusCode, value) {
  response.writeHead(statusCode, { 'content-type': 'application/json; charset=utf-8' });
  response.end(JSON.stringify(value));
}

function sendError(response, error) {
  const isDomainError = error instanceof DomainError;
  const code = isDomainError ? error.code : 'INTERNAL_ERROR';
  const message = isDomainError ? error.message : 'An unexpected error occurred.';
  sendJson(response, ERROR_STATUSES.get(code) ?? (isDomainError ? 400 : 500), {
    error: { code, message },
  });
}

async function readJsonBody(request) {
  if (!String(request.headers['content-type'] || '').toLowerCase().includes('application/json')) {
    return undefined;
  }

  const chunks = [];
  let length = 0;
  for await (const chunk of request) {
    length += chunk.length;
    if (length > 1024 * 1024) {
      throw new DomainError('JSON request body exceeds 1 MiB.', 'PAYLOAD_TOO_LARGE');
    }
    chunks.push(chunk);
  }

  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new DomainError('Request body must contain valid JSON.', 'INVALID_JSON');
  }
}

function isWithinDirectory(root, target) {
  const relative = path.relative(root, target);
  return (
    relative === '' ||
    (relative !== '..' &&
      !relative.startsWith(`..${path.sep}`) &&
      !path.isAbsolute(relative))
  );
}

async function serveStatic(request, response, publicDir, pathname) {
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    throw new DomainError('Resource was not found.', 'NOT_FOUND');
  }

  let decodedPath;
  try {
    decodedPath = decodeURIComponent(pathname);
  } catch {
    throw new DomainError('Request path contains invalid encoding.', 'VALIDATION');
  }
  if (decodedPath.includes('\0')) {
    throw new DomainError('Request path is invalid.', 'VALIDATION');
  }

  const root = await realpath(publicDir);
  const relativePath = decodedPath.replace(/[\\/]+/g, path.sep).replace(/^[/\\]+/, '');
  const resolvedPath = path.resolve(root, relativePath || 'index.html');
  if (!isWithinDirectory(root, resolvedPath)) {
    throw new DomainError('Resource was not found.', 'NOT_FOUND');
  }

  let filePath = resolvedPath;
  let details;
  try {
    details = await stat(filePath);
    if (details.isDirectory()) {
      filePath = path.join(filePath, 'index.html');
      details = await stat(filePath);
    }

    const realFilePath = await realpath(filePath);
    if (!isWithinDirectory(root, realFilePath)) {
      throw new DomainError('Resource was not found.', 'NOT_FOUND');
    }
    filePath = realFilePath;
    details = await stat(filePath);
  } catch (error) {
    if (error instanceof DomainError) {
      throw error;
    }
    if (error.code === 'ENOENT' || error.code === 'ENOTDIR') {
      throw new DomainError('Resource was not found.', 'NOT_FOUND');
    }
    throw error;
  }

  response.writeHead(200, {
    'content-length': details.size,
    'content-type': CONTENT_TYPES.get(path.extname(filePath).toLowerCase()) ?? 'application/octet-stream',
    'x-content-type-options': 'nosniff',
  });
  if (request.method === 'HEAD') {
    response.end();
    return;
  }

  await new Promise((resolve, reject) => {
    const stream = createReadStream(filePath);
    stream.on('error', reject);
    response.on('close', resolve);
    response.on('finish', resolve);
    stream.pipe(response);
  });
}

export function createApp({ router = createRouter(), publicDir = DEFAULT_PUBLIC_DIR } = {}) {
  router.get('/health', (_request, response) => {
    sendJson(response, 200, { status: 'ok' });
  });

  return createServer((request, response) => {
    void (async () => {
      try {
        const url = new URL(request.url, 'http://localhost');
        if (url.pathname === '/health' && request.method !== 'GET') {
          throw new DomainError('Resource was not found.', 'NOT_FOUND');
        }

        const match = router.match(request.method, url.pathname);
        if (match) {
          request.body = await readJsonBody(request);
          await match.handler(request, response, match.params);
          if (!response.writableEnded) {
            response.end();
          }
          return;
        }

        if (url.pathname === '/api' || url.pathname.startsWith('/api/')) {
          throw new DomainError('API route was not found.', 'NOT_FOUND');
        }

        await serveStatic(request, response, publicDir, url.pathname);
      } catch (error) {
        if (!(error instanceof DomainError)) {
          console.error(error);
        }
        if (!response.headersSent) {
          sendError(response, error);
        } else {
          response.destroy();
        }
      }
    })();
  });
}
