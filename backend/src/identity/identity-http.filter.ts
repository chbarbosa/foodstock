import { ArgumentsHost, Catch, HttpException } from '@nestjs/common';
import { BaseExceptionFilter, HttpAdapterHost } from '@nestjs/core';
import { IdentityError, internalError, validationError } from './identity-errors';

@Catch()
export class IdentityHttpFilter extends BaseExceptionFilter {
  constructor(adapterHost: HttpAdapterHost) {
    super(adapterHost.httpAdapter);
  }

  override catch(error: unknown, host: ArgumentsHost): void {
    // Express parser failures reach the global filter before route filters can handle them.
    if (error instanceof HttpException && error.getStatus() === 400 && !(error instanceof IdentityError)) {
      super.catch(validationError(), host);
      return;
    }

    const request = host.switchToHttp().getRequest<{ method: string; path: string }>();
    const path = request.path.toLowerCase().replace(/\/$/, '');
    const isIdentityRoute = (request.method === 'POST' && path === '/auth/token') ||
      (request.method === 'GET' && path === '/me/restaurant-memberships');
    if (!isIdentityRoute || error instanceof IdentityError) {
      super.catch(error, host);
      return;
    }

    super.catch(internalError(), host);
  }
}
