import { UnauthorizedException } from '@nestjs/common';
import type { CanActivate, ExecutionContext } from '@nestjs/common';

export function fixtureIdentityGuard(subjects: ReadonlyMap<string, string>): CanActivate {
  return {
    canActivate(context: ExecutionContext): boolean {
      const request = context.switchToHttp().getRequest<{
        headers: { authorization?: string };
        identityUserId?: string;
      }>();
      const subject = subjects.get(request.headers.authorization ?? '');
      if (!subject) throw new UnauthorizedException();
      request.identityUserId = subject;
      return true;
    },
  };
}
