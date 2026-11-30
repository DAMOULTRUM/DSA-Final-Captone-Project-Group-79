import { DomainError } from './domain/errors.js';

export function readConfig(environment = process.env) {
  const configuredPort = environment.PORT ?? '3000';
  const port = Number(configuredPort);

  if (
    typeof configuredPort !== 'string' ||
    configuredPort.trim().length === 0 ||
    !Number.isInteger(port) ||
    port < 0 ||
    port > 65535
  ) {
    throw new DomainError('PORT must be an integer from 0 to 65535.', 'VALIDATION');
  }

  return Object.freeze({ port });
}

export const config = readConfig();
