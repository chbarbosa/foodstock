import { Body, Controller, Get, Headers, HttpCode, Post, UseGuards } from '@nestjs/common';
import { IdentityJwtGuard, IdentityUserId } from './identity-authentication';
import { validationError } from './identity-errors';
import { IdentityService } from './identity.service';

const EMAIL = /^[a-z\d!#$%&'*+/=?^_`{|}~-]+(?:\.[a-z\d!#$%&'*+/=?^_`{|}~-]+)*@[a-z\d](?:[a-z\d-]*[a-z\d])?(?:\.[a-z\d](?:[a-z\d-]*[a-z\d])?)*(?![\s\S])/i;

@Controller()
export class IdentityController {
  constructor(private readonly identity: IdentityService) {}

  @Post('auth/token')
  @HttpCode(200)
  createAccessToken(@Body() body: unknown, @Headers('content-type') contentType?: string) {
    if (contentType?.split(';', 1)[0].trim().toLowerCase() !== 'application/json' ||
      !body || typeof body !== 'object' || Array.isArray(body) || Object.keys(body).length !== 2 ||
      !('email' in body) || typeof body.email !== 'string' ||
      !('password' in body) || typeof body.password !== 'string' || body.password.length === 0) {
      throw validationError();
    }

    const email = body.email.replace(/^ +| +(?![\s\S])/g, '');
    if (!EMAIL.test(email)) throw validationError();
    return this.identity.createAccessToken(email, body.password);
  }

  @Get('me/restaurant-memberships')
  @UseGuards(IdentityJwtGuard)
  listMemberships(@IdentityUserId() userId: string) {
    return this.identity.listMemberships(userId);
  }
}
