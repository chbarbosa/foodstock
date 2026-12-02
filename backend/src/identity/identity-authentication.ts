import { createParamDecorator, CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { IdentityError, unauthenticated } from './identity-errors';
import { verifyAccessToken } from './identity-tokens';

type AuthenticatedRequest = {
  headers: { authorization?: string };
  headersDistinct?: { authorization?: string[] };
  identityUserId?: string;
};

@Injectable()
export class IdentityJwtGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const match = /^Bearer +([^\s,]+)(?![\s\S])/i.exec(request.headers.authorization ?? '');
    try {
      if (!match || (request.headersDistinct?.authorization?.length ?? 0) > 1) throw unauthenticated();
      request.identityUserId = verifyAccessToken(match[1]);
      return true;
    } catch (error) {
      if (error instanceof IdentityError && error.getStatus() === 401) {
        context.switchToHttp().getResponse<{ setHeader(name: string, value: string): void }>()
          .setHeader('WWW-Authenticate', 'Bearer');
      }
      throw error;
    }
  }
}

export const IdentityUserId = createParamDecorator((_data: unknown, context: ExecutionContext): string => {
  const { identityUserId } = context.switchToHttp().getRequest<AuthenticatedRequest>();
  if (!identityUserId) throw unauthenticated();
  return identityUserId;
});
