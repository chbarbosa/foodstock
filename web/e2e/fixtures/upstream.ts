import { createServer } from 'node:http';
import type { Server } from 'node:http';

export const upstreamPort = 32147;
export const tokenSentinel = 'synthetic-token-sentinel';
export interface ObservedRequest {
  method: string | undefined;
  path: string | undefined;
  body: string;
  authorization: string | undefined;
  idempotencyKey: string | string[] | undefined;
}

export function startUpstream(observed: ObservedRequest[]): Promise<Server> {
  const server = createServer(async (request, response) => {
    let body = '';
    for await (const chunk of request) body += chunk.toString();
    observed.push({
      method: request.method, path: request.url, body,
      authorization: request.headers.authorization,
      idempotencyKey: request.headers['idempotency-key'],
    });
    const query = new URL(request.url ?? '/', 'http://127.0.0.1').searchParams;
    const status = Number(query.get('status') ?? 200);
    const codes: Record<number, string> = {
      401: 'UNAUTHENTICATED', 404: 'RESOURCE_NOT_FOUND', 503: 'SERVICE_UNAVAILABLE',
    };
    response.setHeader('Cache-Control', 'no-store');
    if (query.has('redirect')) {
      response.writeHead(302, { Location: '/health?redirected=1' }).end();
      return;
    }
    response.writeHead(status, { 'Content-Type': 'application/json' });
    response.end(JSON.stringify(codes[status] ? { code: codes[status] } : { status: 'ok' }));
  });

  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(upstreamPort, '127.0.0.1', () => resolve(server));
  });
}

export function stopUpstream(server: Server): Promise<void> {
  return new Promise((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve());
    server.closeAllConnections();
  });
}
