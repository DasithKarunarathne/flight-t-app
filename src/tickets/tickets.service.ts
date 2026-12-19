import { randomBytes } from 'crypto';
import { Injectable } from '@nestjs/common';
import { AuditService } from '../audit/audit.service';
import { Actor } from '../common/actor';
import { AppError } from '../common/errors';
import { CoreService, Db } from '../core/core.module';
import { loadPolicy } from '../core/policy';
import { PrismaService } from '../prisma/prisma.module';

const newNumber = () => `TK-${randomBytes(5).toString('hex').toUpperCase()}`;

@Injectable()
export class TicketsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly core: CoreService,
    private readonly audit: AuditService,
  ) {}

  async list(a: Actor, reference: string) {
    await this.core.getBooking(a, reference);
    const rows = await this.prisma.ticket.findMany({ where: { spaceId: a.spaceId, reference }, orderBy: { id: 'asc' } });
    return rows.map(({ number, traveller, flight, status }) => ({ number, traveller, flight, status }));
  }

  /**
   * Issues one ticket per active traveller and flight. A traveller without a passport number
   * cannot be ticketed: the others still are, and the booking becomes PARTIALLY_TICKETED.
   */
  issue(a: Actor, reference: string) {
    return this.audit.track(a, 'issue_tickets', { reference }, () =>
      this.core.withBookingLock(a, reference, async (tx) => {
        const b = await this.core.getBooking(a, reference, tx);
        this.core.requireRole(a, 'PASSENGER', 'STAFF');
        if (b.status === 'TICKETED') throw new AppError('ALREADY_TICKETED', `Booking ${reference} is already ticketed.`);
        if (b.status === 'HELD' || b.status === 'EXPIRED') throw new AppError('NOT_PAID', `Booking ${reference} has not been paid.`);
        if (!['PAID', 'PARTIALLY_TICKETED'].includes(b.status)) throw new AppError('INVALID_STATE', `Booking ${reference} is ${b.status}.`);

        const s = { spaceId: a.spaceId, reference };
        const segments = await this.core.segments(a, reference, tx);
        for (const seg of segments) {
          if ((await this.core.getFlight(a, seg.flight, tx)).status === 'CANCELLED')
            throw new AppError('FLIGHT_CANCELLED', `Flight ${seg.flight} on this booking is cancelled, so no tickets were issued.`);
        }
        const existing = await tx.ticket.findMany({ where: { ...s, status: 'ISSUED' } });
        const travellers = await this.core.activeTravellers(a, reference, tx);
        const issued: { number: string; traveller: string; flight: string }[] = [];
        const failed: { traveller: string; reason: string }[] = [];
        for (const t of travellers) {
          if (!t.passportNo) {
            failed.push({ traveller: t.name, reason: 'MISSING_PASSPORT' });
            continue;
          }
          for (const seg of segments) {
            if (existing.some((x) => x.traveller === t.name && x.flight === seg.flight)) continue;
            const ticket = { number: newNumber(), traveller: t.name, flight: seg.flight };
            await tx.ticket.create({ data: { ...s, ...ticket, status: 'ISSUED' } });
            issued.push(ticket);
          }
        }
        if (failed.length === travellers.length)
          throw new AppError('MISSING_PASSPORT', 'No traveller on this booking has a passport number, so no tickets were issued.');
        const status = failed.length > 0 ? 'PARTIALLY_TICKETED' : 'TICKETED';
        await tx.booking.update({ where: { id: b.id }, data: { status } });
        return { reference, status, issued, failed };
      }),
    );
  }

  cancelTicket(a: Actor, number: string) {
    return this.audit.track(a, 'cancel_ticket', { number }, async () => {
      const found = await this.ownTicket(a, number);
      return this.core.withBookingLock(a, found.reference, async (tx) => {
        const t = await tx.ticket.findFirstOrThrow({ where: { id: found.id } });
        if (t.status !== 'ISSUED') throw new AppError('INVALID_STATE', `Ticket ${number} is already cancelled.`);
        if (await tx.checkIn.count({ where: { spaceId: a.spaceId, ticketNumber: number } }))
          throw new AppError('ALREADY_CHECKED_IN', `Ticket ${number} has already been checked in.`);
        await tx.ticket.update({ where: { id: t.id }, data: { status: 'CANCELLED' } });
        await tx.seatAssignment.deleteMany({ where: { spaceId: a.spaceId, ticketNumber: number } });
        await tx.booking.updateMany({
          where: { spaceId: a.spaceId, reference: t.reference, status: 'TICKETED' },
          data: { status: 'PARTIALLY_TICKETED' },
        });
        return { number, status: 'CANCELLED' };
      });
    });
  }

  async changeQuote(a: Actor, reference: string, from: string, to: string, db: Db = this.prisma) {
    const b = await this.core.getBooking(a, reference, db);
    const segments = await this.core.segments(a, reference, db);
    if (!segments.some((x) => x.flight === from)) throw new AppError('SEGMENT_NOT_FOUND', `Flight ${from} is not on booking ${reference}.`, 404);
    const [oldFlight, newFlight] = [await this.core.getFlight(a, from, db), await this.core.getFlight(a, to, db)];
    if (oldFlight.origin !== newFlight.origin || oldFlight.destination !== newFlight.destination)
      throw new AppError('DIFFERENT_ROUTE', `${to} does not fly ${oldFlight.origin} to ${oldFlight.destination}.`);
    if (newFlight.status === 'CANCELLED') throw new AppError('FLIGHT_CANCELLED', `Flight ${to} is cancelled.`);
    if (newFlight.departsAt <= (await this.core.now(a, db))) throw new AppError('FLIGHT_DEPARTED', `Flight ${to} has already departed.`);
    const price = async (flight: string) =>
      (await db.fare.findFirst({ where: { spaceId: a.spaceId, flight, fareClass: b.fareClass } }))?.price ?? 0;
    const difference = Math.max(0, (await price(to)) - (await price(from)));
    const waived = oldFlight.status === 'CANCELLED';
    const travellers = (await this.core.activeTravellers(a, reference, db)).length;
    const perTraveller = waived ? 0 : loadPolicy().changeFeePerTraveller[b.fareClass] + difference;
    return { reference, from, to, travellers, fareDifferencePerTraveller: waived ? 0 : difference, total: perTraveller * travellers, waived };
  }

  change(a: Actor, reference: string, from: string, to: string) {
    return this.audit.track(a, 'change_flight', { reference, from, to }, () =>
      this.core.withSeatLock(a, async (tx) => {
        await this.core.getOwnBooking(a, reference, tx);
        const q = await this.changeQuote(a, reference, from, to, tx);
        await this.move(a, reference, from, to, tx);
        if (q.total > 0)
          await tx.payment.create({ data: { spaceId: a.spaceId, reference, kind: 'CHARGE', method: 'CARD', purpose: 'CHANGE', amount: q.total } });
        return { reference, from, to, charged: q.total };
      }),
    );
  }

  /** Moves a booking from one flight to another and reissues its tickets. Used by changes and by staff rebooking. */
  async move(a: Actor, reference: string, from: string, to: string, tx: Db) {
    const b = await this.core.getBooking(a, reference, tx);
    if (!['PAID', 'PARTIALLY_TICKETED', 'TICKETED'].includes(b.status))
      throw new AppError('INVALID_STATE', `Booking ${reference} is ${b.status}; only a paid booking can be moved.`);
    await this.changeQuote(a, reference, from, to, tx);
    const travellers = await this.core.activeTravellers(a, reference, tx);
    if ((await this.core.seatsLeft(a, to, b.fareClass, tx)) < travellers.length)
      throw new AppError('NOT_ENOUGH_SEATS', `Flight ${to} does not have ${travellers.length} ${b.fareClass} seat(s) left.`);
    const s = { spaceId: a.spaceId, reference };
    const old = await tx.ticket.findMany({ where: { ...s, flight: from, status: 'ISSUED' } });
    const numbers = old.map((t) => t.number);
    if (await tx.checkIn.count({ where: { spaceId: a.spaceId, ticketNumber: { in: numbers } } }))
      throw new AppError('ALREADY_CHECKED_IN', `A traveller has already checked in for ${from}.`);
    await tx.segment.updateMany({ where: { ...s, flight: from }, data: { flight: to } });
    await tx.ticket.updateMany({ where: { ...s, flight: from, status: 'ISSUED' }, data: { status: 'CANCELLED' } });
    await tx.seatAssignment.deleteMany({ where: { spaceId: a.spaceId, ticketNumber: { in: numbers } } });
    for (const t of old)
      await tx.ticket.create({ data: { ...s, number: newNumber(), traveller: t.traveller, flight: to, status: 'ISSUED' } });
  }

  private async ownTicket(a: Actor, number: string) {
    const t = await this.prisma.ticket.findFirst({ where: { spaceId: a.spaceId, number } });
    if (!t) throw new AppError('TICKET_NOT_FOUND', `There is no ticket ${number} on your account.`, 404);
    await this.core.getOwnBooking(a, t.reference);
    return t;
  }
}
