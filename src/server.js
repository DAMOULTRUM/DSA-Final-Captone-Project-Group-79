import { pathToFileURL } from 'node:url';
import { config } from './config.js';
import { createApp } from './http/app.js';

export function startServer(port = config.port) {
  const server = createApp();
  server.listen(port, () => {
    const address = server.address();
    const listeningPort = typeof address === 'object' && address ? address.port : port;
    console.log(`Event ticketing server listening on port ${listeningPort}.`);
  });
  return server;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  startServer();
}
