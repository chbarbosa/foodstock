import {
  Body,
  Catch,
  Controller,
  Get,
  HttpException,
  Logger,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UseFilters,
  UseGuards,
} from '@nestjs/common';
import type { ArgumentsHost, ExceptionFilter } from '@nestjs/common';
import { HttpAdapterHost } from '@nestjs/core';
import { PrismaClientKnownRequestError } from '@prisma/client/runtime/client';
import { IdentityJwtGuard, IdentityUserId } from '../identity/identity-authentication';
import { IngredientsService } from './ingredients.service';

type ContentTypeRequest = { is(type: string): string | false | null };

const errorResponses: Partial<Record<number, { code: string; message: string }>> = {
  400: { code: 'VALIDATION_ERROR', message: 'The request is invalid.' },
  401: { code: 'UNAUTHENTICATED', message: 'Authentication required.' },
  404: { code: 'RESOURCE_NOT_FOUND', message: 'Resource not found.' },
  503: { code: 'SERVICE_UNAVAILABLE', message: 'Service temporarily unavailable.' },
};

@Catch()
export class InventoryHttpErrors implements ExceptionFilter {
  private readonly logger = new Logger(InventoryHttpErrors.name);

  constructor(private readonly host: HttpAdapterHost) {}

  catch(error: unknown, context: ArgumentsHost): void {
    const { httpAdapter } = this.host;
    const response: unknown = context.switchToHttp().getResponse();
    const status = error instanceof HttpException ? error.getStatus() : 500;
    const body = errorResponses[status];
    if (status === 401) httpAdapter.setHeader(response, 'WWW-Authenticate', 'Bearer');
    if (!body) this.logUnexpectedError(error);
    httpAdapter.reply(response, body ?? {
      code: 'INTERNAL_ERROR',
      message: 'The request could not be completed.',
    }, body ? status : 500);
  }

  private logUnexpectedError(error: unknown): void {
    const details: { message: string; prismaCode?: string; sqlState?: string } = {
      message: 'Unexpected inventory HTTP 500',
    };
    if (error instanceof PrismaClientKnownRequestError) {
      const adapterError = error.meta?.driverAdapterError as { cause?: { originalCode?: unknown } } | undefined;
      const sqlState = adapterError?.cause?.originalCode;
      if (/^P\d{4}$/.test(error.code)) details.prismaCode = error.code;
      if (typeof sqlState === 'string' && /^[0-9A-Z]{5}$/.test(sqlState)) details.sqlState = sqlState;
    }
    this.logger.error(details);
  }
}

@Controller('restaurants/:restaurantId/ingredients')
@UseFilters(InventoryHttpErrors)
@UseGuards(IdentityJwtGuard)
export class IngredientsController {
  constructor(private readonly ingredients: IngredientsService) {}

  @Get()
  list(
    @IdentityUserId() userId: string,
    @Param('restaurantId') restaurantId: string,
    @Query() query: Record<string, unknown>,
  ) {
    return this.ingredients.list(userId, restaurantId, query);
  }

  @Post()
  create(
    @IdentityUserId() userId: string,
    @Req() request: ContentTypeRequest,
    @Param('restaurantId') restaurantId: string,
    @Body() body: unknown,
  ) {
    return this.ingredients.create(userId, restaurantId, request.is('application/json') ? body : undefined);
  }

  @Get(':ingredientId')
  get(
    @IdentityUserId() userId: string,
    @Param('restaurantId') restaurantId: string,
    @Param('ingredientId') ingredientId: string,
  ) {
    return this.ingredients.get(userId, restaurantId, ingredientId);
  }

  @Patch(':ingredientId')
  rename(
    @IdentityUserId() userId: string,
    @Req() request: ContentTypeRequest,
    @Param('restaurantId') restaurantId: string,
    @Param('ingredientId') ingredientId: string,
    @Body() body: unknown,
  ) {
    return this.ingredients.rename(userId, restaurantId, ingredientId, request.is('application/json') ? body : undefined);
  }
}
