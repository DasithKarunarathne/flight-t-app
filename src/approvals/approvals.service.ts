import { Injectable } from '@nestjs/common';
import { AuditService } from '../audit/audit.service';
import { Actor } from '../common/actor';
import { AppError } from '../common/errors';
import { CoreService, Db } from '../core/core.module';
import { PaymentsService } from '../payments/payments.service';
import { PrismaService } from '../prisma/prisma.module';

@Injectable()
export class ApprovalsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly core: CoreService,
    private readonly audit: AuditService,
    private readonly payments: PaymentsService,
  ) {}

  async pending(a: Actor) {
    this.core.requireRole(a, 'MANAGER');
    const rows = await this.prisma.refundRequest.findMany({ where: { spaceId: a.spaceId, status: 'PENDING' }, orderBy: { id: 'asc' } });
    return rows.map(({ reference, amount, status }) => ({ reference, amount, status }));
  }

  approve(a: Actor, reference: string) {
    return this.audit.track(a, 'approve_refund', { reference }, () =>
      this.core.withBookingLock(a, reference, async (tx) => {
        this.core.requireRole(a, 'MANAGER');
        const request = await this.findPending(a, reference, tx);
        const owed = (await this.payments.quote(a, reference, tx)).refundable;
        const amount = Math.min(request.amount, owed);
        if (amount <= 0) throw new AppError('NOTHING_TO_REFUND', `Nothing is owed back on booking ${reference} any more.`);
        await this.payments.payOut(a, reference, amount, tx);
        await tx.refundRequest.update({ where: { id: request.id }, data: { status: 'APPROVED', decidedBy: a.email } });
        return { reference, status: 'APPROVED', amount };
      }),
    );
  }

  reject(a: Actor, reference: string) {
    return this.audit.track(a, 'reject_refund', { reference }, () =>
      this.core.withBookingLock(a, reference, async (tx) => {
        this.core.requireRole(a, 'MANAGER');
        const request = await this.findPending(a, reference, tx);
        await tx.refundRequest.update({ where: { id: request.id }, data: { status: 'REJECTED', decidedBy: a.email } });
        return { reference, status: 'REJECTED' };
      }),
    );
  }

  private async findPending(a: Actor, reference: string, tx: Db) {
    const request = await tx.refundRequest.findFirst({ where: { spaceId: a.spaceId, reference, status: 'PENDING' } });
    if (!request) throw new AppError('NO_PENDING_REQUEST', `There is no refund waiting for approval on ${reference}.`, 404);
    return request;
  }
}
