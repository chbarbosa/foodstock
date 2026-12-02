import { HttpException } from '@nestjs/common';
import { PrismaClientInitializationError, PrismaClientKnownRequestError } from '@prisma/client/runtime/client';

export class IdentityError extends HttpException {
  constructor(status: number, code: string, message: string) {
    super({ code, message }, status);
  }
}

export const validationError = () => new IdentityError(400, 'VALIDATION_ERROR', 'The request is invalid.');
export const unauthenticated = () => new IdentityError(401, 'UNAUTHENTICATED', 'Authentication required.');
export const resourceNotFound = () => new IdentityError(404, 'RESOURCE_NOT_FOUND', 'Resource not found.');
export const unavailable = () => new IdentityError(503, 'SERVICE_UNAVAILABLE', 'Service temporarily unavailable.');
export const internalError = () => new IdentityError(500, 'INTERNAL_ERROR', 'The request could not be completed.');

const connectionErrors = new Set(['P1001', 'P1002', 'P1017', 'P2024', 'P2037']);
const postgresUnavailable = new Set(['53300', '57P01', '57P02', '57P03']);

export function databaseError(error: unknown): IdentityError {
  if (error instanceof IdentityError) return error;
  if (error instanceof PrismaClientInitializationError && connectionErrors.has(error.errorCode ?? '')) {
    return unavailable();
  }
  if (error instanceof PrismaClientKnownRequestError) {
    const sqlState = error.meta?.code;
    if (connectionErrors.has(error.code) || (error.code === 'P2010' && typeof sqlState === 'string' &&
      (sqlState.startsWith('08') || postgresUnavailable.has(sqlState)))) {
      return unavailable();
    }
  }
  return internalError();
}
