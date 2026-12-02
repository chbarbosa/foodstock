import { Catch, HttpException } from '@nestjs/common';
import type { ArgumentsHost, ExceptionFilter } from '@nestjs/common';
import { HttpAdapterHost } from '@nestjs/core';

const errors = {
  400: { code: 'VALIDATION_ERROR', message: 'The request is invalid.' },
  401: { code: 'UNAUTHENTICATED', message: 'Authentication required.' },
  404: { code: 'RESOURCE_NOT_FOUND', message: 'Resource not found.' },
  500: { code: 'INTERNAL_ERROR', message: 'The request could not be completed.' },
  503: { code: 'SERVICE_UNAVAILABLE', message: 'Service temporarily unavailable.' },
};

@Catch()
export class RestaurantErrorFilter implements ExceptionFilter {
  constructor(private readonly adapterHost: HttpAdapterHost) {}

  catch(exception: unknown, host: ArgumentsHost): void {
    const status = exception instanceof HttpException ? exception.getStatus() : 500;
    const { httpAdapter } = this.adapterHost;
    const response: unknown = host.switchToHttp().getResponse();
    if (status === 401) {
      httpAdapter.setHeader(response, 'WWW-Authenticate', 'Bearer');
    }
    if (Object.hasOwn(errors, status)) {
      httpAdapter.reply(response, errors[status as keyof typeof errors], status);
    } else {
      httpAdapter.reply(response, errors[500], 500);
    }
  }
}
