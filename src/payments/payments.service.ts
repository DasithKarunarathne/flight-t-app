import { Injectable } from '@nestjs/common';
import { AuditService } from '../audit/audit.service';
import { Actor } from '../common/actor';
import { AppError } from '../common/errors';
import { CoreService, Db } from '../core/core.module';
import { loadPolicy } from '../core/policy';
import { PrismaService } from '../prisma/prisma.module';

@Injectable()
export class PaymentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly core: CoreService,
    private readonly audit: AuditService,
  ) {}

  async history(a: Actor, reference: string) {
    await this.core.getBooking(a, reference);
    const rows = await this.prisma.payment.findMany({ where: { spaceId: a.spaceId, reference }, orderBy: { id: 'asc' } });
    return rows.map(({ kind, method, purpose, amount }) => ({ kind, method, purpose, amount }));
  }

  async vouchers(a: Actor) {
    const rows = await this.prisma.voucher.findMany({ where: { spaceId: a.spaceId, ownerEmail: a.email }, orderBy: { id: 'asc' } });
    return rows.map(({ code, balance }) => ({ code, balance }));
  }

  /** Pays for a held booking by card, or with a voucher first and the rest by card. */
  pay(a: Actor, reference: string, voucherCode?: string) {
    return this.audit.track(a, 'pay_booking', { reference, voucherCode: voucherCode ?? null }, () =>
      this.core.withBookingLock(a, reference, async (tx) => {
        const b = await this.core.getOwnBooking(a, reference, tx);
        const now = await this.core.now(a, tx);
        if (b.status === 'EXPIRED' || (b.status === 'HELD' && b.holdExpiresAt <= now))
          throw new AppError('HOLD_EXPIRED', `The hold on ${reference} has ended and the seats were released. Nothing was charged.`);
        if (['PAID', 'PARTIALLY_TICKETED', 'TICKETED'].includes(b.status)) throw new AppError('ALREADY_PAID', `Booking ${reference} is already paid.`);
        if (b.status !== 'HELD') throw new AppError('INVALID_STATE', `Booking ${reference} is ${b.status} and cannot be paid.`);

        const s = { spaceId: a.spaceId, reference, kind: 'CHARGE', purpose: 'FARE' };
        let due = b.pricePerTraveller * (await this.core.activeTravellers(a, reference, tx)).length;
        const total = due;
        if (voucherCode) {
          const v = await tx.voucher.findFirst({ where: { spaceId: a.spaceId, code: voucherCode, ownerEmail: a.email } });
          if (!v) throw new AppError('VOUCHER_NOT_FOUND', `You have no voucher ${voucherCode}.`, 404);
          if (v.balance <= 0) throw new AppError('VOUCHER_EMPTY', `Voucher ${voucherCode} has no balance left.`);
          const used = Math.min(v.balance, due);
          await tx.voucher.update({ where: { id: v.id }, data: { balance: v.balance - used } });
          await tx.payment.create({ data: { ...s, method: 'VOUCHER', amount: used, voucherCode } });
          due -= used;
        }
        if (due > 0) await tx.payment.create({ data: { ...s, method: 'CARD', amount: due } });
        await tx.booking.update({ where: { id: b.id }, data: { status: 'PAID' } });
        return { reference, status: 'PAID', total, chargedToCard: due, paidByVoucher: total - due };
      }),
    );
  }

  async quote(a: Actor, reference: string, db: Db = this.prisma) {
    const b = await this.core.getBooking(a, reference, db);
    const policy = loadPolicy();
    const rows = await db.payment.findMany({ where: { spaceId: a.spaceId, reference } });
    const sum = (kind: string, purpose: string) =>
      rows.filter((p) => p.kind === kind && p.purpose === purpose).reduce((n, p) => n + p.amount, 0);
    const travellers = await db.traveller.findMany({ where: { spaceId: a.spaceId, reference } });
    const closed = ['CANCELLED', 'REFUNDED'].includes(b.status);
    const active = closed ? 0 : travellers.filter((t) => t.status === 'ACTIVE').length;
    const cancelled = travellers.length - active;
    const fee = b.airlineCancelled ? 0 : policy.cancellationFeePerTraveller[b.fareClass] * cancelled;
    const fareCharged = sum('CHARGE', 'FARE');
    const refunded = sum('REFUND', 'REFUND');
    const refundable = fareCharged === 0 ? 0 : Math.max(0, fareCharged - refunded - b.pricePerTraveller * active - fee);
    return {
      reference, fareCharged, alreadyRefunded: refunded, cancellationFee: fee, refundable,
      needsManagerApproval: refundable > policy.managerApprovalAbove,
      currency: policy.currency,
    };
  }

  requestRefund(a: Actor, reference: string) {
    return this.audit.track(a, 'request_refund', { reference }, () =>
      this.core.withBookingLock(a, reference, async (tx) => {
        await this.core.getOwnBooking(a, reference, tx);
        if (await tx.refundRequest.count({ where: { spaceId: a.spaceId, reference, status: 'PENDING' } }))
          throw new AppError('REFUND_PENDING', `A refund for ${reference} is already waiting for a manager.`);
        const q = await this.quote(a, reference, tx);
        if (q.refundable <= 0) throw new AppError('NOTHING_TO_REFUND', `Nothing is owed back on booking ${reference}. Cancel the booking or a passenger first.`);
        if (q.needsManagerApproval) {
          await tx.refundRequest.create({ data: { spaceId: a.spaceId, reference, amount: q.refundable, status: 'PENDING' } });
          return { reference, status: 'PENDING_APPROVAL', amount: q.refundable, message: 'This refund is large, so a manager must approve it. No money has been returned yet.' };
        }
        await this.payOut(a, reference, q.refundable, tx);
        return { reference, status: 'REFUNDED', amount: q.refundable };
      }),
    );
  }

  /** Returns money for a booking: voucher money goes back to the voucher first, the rest to the card. */
  async payOut(a: Actor, reference: string, amount: number, tx: Db) {
    const rows = await tx.payment.findMany({ where: { spaceId: a.spaceId, reference } });
    const fromVoucher = rows.filter((p) => p.kind === 'CHARGE' && p.method === 'VOUCHER');
    const backAlready = rows.filter((p) => p.kind === 'REFUND' && p.method === 'VOUCHER').reduce((n, p) => n + p.amount, 0);
    const toVoucher = Math.min(amount, fromVoucher.reduce((n, p) => n + p.amount, 0) - backAlready);
    const s = { spaceId: a.spaceId, reference, kind: 'REFUND', purpose: 'REFUND' };
    if (toVoucher > 0) {
      const code = fromVoucher[0].voucherCode!;
      await tx.voucher.updateMany({ where: { spaceId: a.spaceId, code }, data: { balance: { increment: toVoucher } } });
      await tx.payment.create({ data: { ...s, method: 'VOUCHER', amount: toVoucher, voucherCode: code } });
    }
    if (amount - toVoucher > 0) await tx.payment.create({ data: { ...s, method: 'CARD', amount: amount - toVoucher } });
    await tx.booking.updateMany({ where: { spaceId: a.spaceId, reference, status: 'CANCELLED' }, data: { status: 'REFUNDED' } });
  }
}
