import { Module } from '@nestjs/common';
import { APP_FILTER } from '@nestjs/core';
import { RESTAURANT_AUTHORIZATION } from '../shared/authorization';
import { IdentityJwtGuard } from './identity-authentication';
import { IdentityDatabase } from './identity-database';
import { IdentityHttpFilter } from './identity-http.filter';
import { IdentityController } from './identity.controller';
import { IdentityService } from './identity.service';

@Module({
  controllers: [IdentityController],
  providers: [
    IdentityDatabase,
    IdentityService,
    IdentityJwtGuard,
    { provide: RESTAURANT_AUTHORIZATION, useExisting: IdentityService },
    { provide: APP_FILTER, useClass: IdentityHttpFilter },
  ],
  exports: [RESTAURANT_AUTHORIZATION, IdentityJwtGuard],
})
export class IdentityModule {}
