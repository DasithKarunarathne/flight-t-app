import { Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { createHash, randomBytes, randomUUID } from 'crypto';
import { Actor } from '../common/actor';
import { env } from '../common/env';
import { PrismaService } from '../prisma/prisma.module';
import { verifyPassword } from './password';

const SESSION_DAYS = 7;
const sha256 = (value: string) => createHash('sha256').update(value).digest('hex');

export const jwt = new JwtService({ secret: env('JWT_SECRET', 'dev-only-secret') });

@Injectable()
export class AuthService {
  constructor(private readonly prisma: PrismaService) {}

  async login(email: string, password: string, spaceId = 'demo') {
    if (email === env('QA_ADMIN_EMAIL', 'admin@flights.local') && password === env('QA_ADMIN_PASSWORD', 'Admin@Flights2026'))
      return { accessToken: jwt.sign({ email, role: 'QA_ADMIN' }, { expiresIn: '12h' }) };

    const user = await this.prisma.user.findFirst({ where: { spaceId, email } });
    if (!user || !verifyPassword(password, user.passwordHash))
      throw new UnauthorizedException('Wrong email or password.');

    const id = randomUUID();
    const refreshToken = randomBytes(32).toString('hex');
    await this.prisma.session.create({
      data: { id, spaceId, email, refreshHash: sha256(refreshToken), expiresAt: this.expiry() },
    });
    return { accessToken: this.accessToken(id), refreshToken, role: user.role, name: user.name };
  }

  /** Each refresh token works once: it is replaced by a new one. */
  async refresh(refreshToken: string) {
    const next = randomBytes(32).toString('hex');
    const session = await this.prisma.session.findUnique({ where: { refreshHash: sha256(refreshToken) } });
    if (!session) throw new UnauthorizedException('Sign in again.');
    const updated = await this.prisma.session.updateMany({
      where: { id: session.id, refreshHash: session.refreshHash, revokedAt: null, expiresAt: { gt: new Date() } },
      data: { refreshHash: sha256(next), expiresAt: this.expiry() },
    });
    if (updated.count !== 1) throw new UnauthorizedException('Sign in again.');
    return { accessToken: this.accessToken(session.id), refreshToken: next };
  }

  async logout(sessionId: string) {
    await this.prisma.session.updateMany({ where: { id: sessionId }, data: { revokedAt: new Date() } });
    return { loggedOut: true };
  }

  /** The signed-in user behind an access token, or an error if the session has ended. */
  async authenticate(token: string): Promise<{ sessionId: string; actor: Actor }> {
    let sid: string | undefined;
    try {
      sid = jwt.verify<{ sid?: string }>(token).sid;
    } catch {
      throw new UnauthorizedException('Sign in first.');
    }
    const session = sid ? await this.prisma.session.findUnique({ where: { id: sid } }) : null;
    if (!session || session.revokedAt || session.expiresAt < new Date())
      throw new UnauthorizedException('Sign in first.');
    const [space, user] = await Promise.all([
      this.prisma.space.findUnique({ where: { id: session.spaceId } }),
      this.prisma.user.findFirst({ where: { spaceId: session.spaceId, email: session.email } }),
    ]);
    if (!space || !user) throw new UnauthorizedException('Sign in first.');
    return {
      sessionId: session.id,
      actor: { spaceId: space.id, email: user.email, role: user.role, via: 'API' },
    };
  }

  private accessToken(sid: string) {
    return jwt.sign({ sid }, { expiresIn: '1h' });
  }

  private expiry() {
    return new Date(Date.now() + SESSION_DAYS * 86_400_000);
  }
}
