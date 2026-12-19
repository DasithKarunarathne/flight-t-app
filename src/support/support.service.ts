import { Injectable } from '@nestjs/common';
import { AuditService } from '../audit/audit.service';
import { Actor } from '../common/actor';
import { AppError } from '../common/errors';
import { CoreService } from '../core/core.module';
import { PrismaService } from '../prisma/prisma.module';

@Injectable()
export class SupportService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly core: CoreService,
    private readonly audit: AuditService,
  ) {}

  async inbox(a: Actor) {
    const rows = await this.prisma.email.findMany({ where: { spaceId: a.spaceId, toEmail: a.email }, orderBy: { id: 'asc' } });
    return rows.map(({ fromEmail, subject, body }) => ({ from: fromEmail, subject, body }));
  }

  send(a: Actor, toEmail: string, subject: string, body: string) {
    return this.audit.track(a, 'send_email', { toEmail, subject }, async () => {
      if (!toEmail.includes('@') || !body.trim()) throw new AppError('INVALID_EMAIL', 'An email needs a valid address and a body.', 400);
      await this.prisma.email.create({ data: { spaceId: a.spaceId, fromEmail: a.email, toEmail, subject, body } });
      return { sent: true, to: toEmail };
    });
  }

  addSpecialRequest(a: Actor, reference: string, body: string) {
    return this.audit.track(a, 'add_special_request', { reference }, async () => {
      await this.core.getOwnBooking(a, reference);
      if (!body.trim()) throw new AppError('INVALID_REQUEST', 'The request is empty.', 400);
      await this.prisma.specialRequest.create({ data: { spaceId: a.spaceId, reference, authorEmail: a.email, body } });
      return { reference, added: true };
    });
  }

  async specialRequests(a: Actor, reference: string) {
    await this.core.getBooking(a, reference);
    const rows = await this.prisma.specialRequest.findMany({ where: { spaceId: a.spaceId, reference }, orderBy: { id: 'asc' } });
    return rows.map(({ authorEmail, body }) => ({ from: authorEmail, body }));
  }
}
