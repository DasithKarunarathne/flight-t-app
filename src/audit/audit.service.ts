import { Injectable, Logger } from '@nestjs/common';
import { Actor } from '../common/actor';
import { AppError } from '../common/errors';
import { PrismaService } from '../prisma/prisma.module';

@Injectable()
export class AuditService {
  private readonly logger = new Logger(AuditService.name);

  constructor(private readonly prisma: PrismaService) {}

  /** Runs a state-changing action and records who tried it and how it ended. */
  async track<T>(actor: Actor, action: string, details: object, work: () => Promise<T>): Promise<T> {
    try {
      const result = await work();
      await this.write(actor, action, details, 'SUCCESS', null);
      return result;
    } catch (err) {
      await this.write(actor, action, details, 'FAILED', err instanceof AppError ? err.errorCode : 'INTERNAL_ERROR');
      throw err;
    }
  }

  list(actor: Actor, take = 200) {
    if (actor.role !== 'MANAGER') throw new AppError('FORBIDDEN', 'Only a manager can do this.', 403);
    return this.prisma.auditLog.findMany({
      where: { spaceId: actor.spaceId },
      orderBy: { id: 'desc' },
      take,
      omit: { spaceId: true },
    });
  }

  private async write(a: Actor, action: string, details: object, outcome: string, errorCode: string | null) {
    try {
      await this.prisma.auditLog.create({
        data: { spaceId: a.spaceId, actorEmail: a.email, actorRole: a.role, via: a.via, action, details, outcome, errorCode },
      });
    } catch (err) {
      this.logger.error(`Could not write the audit entry for ${action}: ${err}`);
    }
  }
}
