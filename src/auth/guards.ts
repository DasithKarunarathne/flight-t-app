import {
  CanActivate, createParamDecorator, ExecutionContext, ForbiddenException, Injectable, UnauthorizedException,
} from '@nestjs/common';
import { env } from '../common/env';
import { AuthService, jwt } from './auth.service';

const bearer = (ctx: ExecutionContext): string =>
  String(ctx.switchToHttp().getRequest().headers.authorization ?? '').replace(/^Bearer /i, '');

@Injectable()
export class UserGuard implements CanActivate {
  constructor(private readonly auth: AuthService) {}

  async canActivate(ctx: ExecutionContext) {
    Object.assign(ctx.switchToHttp().getRequest(), await this.auth.authenticate(bearer(ctx)));
    return true;
  }
}

@Injectable()
export class QaGuard implements CanActivate {
  canActivate(ctx: ExecutionContext) {
    if (env('QA_HARNESS_ENABLED', 'true') === 'false' || process.env.NODE_ENV === 'production')
      throw new ForbiddenException('The testing API is switched off.');
    let role: string | undefined;
    try {
      role = jwt.verify<{ role?: string }>(bearer(ctx)).role;
    } catch {
      throw new UnauthorizedException('Sign in first.');
    }
    if (role !== 'QA_ADMIN') throw new ForbiddenException('QA admin only.');
    return true;
  }
}

export const CurrentActor = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext) => ctx.switchToHttp().getRequest().actor,
);
export const SessionId = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext) => ctx.switchToHttp().getRequest().sessionId,
);
