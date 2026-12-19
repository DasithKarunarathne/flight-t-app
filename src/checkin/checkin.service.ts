import { Injectable } from '@nestjs/common';
import { AuditService } from '../audit/audit.service';
import { Actor } from '../common/actor';
import { AppError } from '../common/errors';
import { minutesBetween } from '../common/time';
import { CoreService, Db } from '../core/core.module';
import { loadPolicy } from '../core/policy';
import { PrismaService } from '../prisma/prisma.module';

@Injectable()
export class CheckinService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly core: CoreService,
    private readonly audit: AuditService,
  ) {}

  async seatMap(a: Actor, flight: string) {
    const f = await this.core.getFlight(a, flight);
    const plane = await this.prisma.aircraft.findFirstOrThrow({ where: { spaceId: a.spaceId, code: f.aircraft } });
    const taken = await this.prisma.seatAssignment.findMany({ where: { spaceId: a.spaceId, flight }, orderBy: { seat: 'asc' } });
    return { flight, aircraft: plane.model, rows: plane.rows, seatLetters: 'ABCDEF', takenSeats: taken.map((t) => t.seat) };
  }

  selectSeat(a: Actor, number: string, seat: string) {
    return this.audit.track(a, 'select_seat', { number, seat }, () =>
      this.core.withSeatLock(a, async (tx) => {
        const t = await this.ownIssuedTicket(a, number, tx);
        const f = await this.core.getFlight(a, t.flight, tx);
        const plane = await tx.aircraft.findFirstOrThrow({ where: { spaceId: a.spaceId, code: f.aircraft } });
        const m = /^(\d{1,2})([A-F])$/.exec(seat);
        if (!m || Number(m[1]) < 1 || Number(m[1]) > plane.rows)
          throw new AppError('INVALID_SEAT', `${seat} is not a seat on this aircraft (rows 1-${plane.rows}, letters A-F).`, 400);
        const holder = await tx.seatAssignment.findFirst({ where: { spaceId: a.spaceId, flight: t.flight, seat } });
        if (holder && holder.ticketNumber !== number) throw new AppError('SEAT_TAKEN', `Seat ${seat} on ${t.flight} is already taken.`);
        await tx.seatAssignment.deleteMany({ where: { spaceId: a.spaceId, ticketNumber: number } });
        await tx.seatAssignment.create({ data: { spaceId: a.spaceId, flight: t.flight, seat, ticketNumber: number } });
        return { number, flight: t.flight, seat };
      }),
    );
  }

  addBaggage(a: Actor, reference: string, traveller: string, pieces: number) {
    return this.audit.track(a, 'add_baggage', { reference, traveller, pieces }, () =>
      this.core.withBookingLock(a, reference, async (tx) => {
        const b = await this.core.getOwnBooking(a, reference, tx);
        if (!['PAID', 'PARTIALLY_TICKETED', 'TICKETED'].includes(b.status))
          throw new AppError('INVALID_STATE', `Booking ${reference} is ${b.status}; bags can be added to a paid booking.`);
        if (!Number.isInteger(pieces) || pieces < 1) throw new AppError('INVALID_PIECES', 'The number of bags must be 1 or more.', 400);
        const s = { spaceId: a.spaceId, reference };
        if (!(await tx.traveller.count({ where: { ...s, name: traveller, status: 'ACTIVE' } })))
          throw new AppError('TRAVELLER_NOT_FOUND', `${traveller} is not an active traveller on ${reference}.`, 404);
        const policy = loadPolicy();
        const row = await tx.baggage.findFirst({ where: { ...s, traveller } });
        const before = row?.pieces ?? 0;
        const total = before + pieces;
        if (total > policy.maxBagsPerTraveller)
          throw new AppError('BAGGAGE_LIMIT', `A traveller can have at most ${policy.maxBagsPerTraveller} bags. ${traveller} already has ${before}.`);
        const extra = (n: number) => Math.max(0, n - policy.freeBagsPerTraveller);
        const fee = (extra(total) - extra(before)) * policy.extraBagFee;
        if (row) await tx.baggage.update({ where: { id: row.id }, data: { pieces: total } });
        else await tx.baggage.create({ data: { ...s, traveller, pieces: total } });
        if (fee > 0) await tx.payment.create({ data: { ...s, kind: 'CHARGE', method: 'CARD', purpose: 'BAGGAGE', amount: fee } });
        return { reference, traveller, pieces: total, charged: fee };
      }),
    );
  }

  checkIn(a: Actor, number: string) {
    return this.audit.track(a, 'check_in', { number }, () =>
      this.core.withSeatLock(a, async (tx) => {
        const t = await this.ownIssuedTicket(a, number, tx);
        const f = await this.core.getFlight(a, t.flight, tx);
        if (f.status === 'CANCELLED') throw new AppError('FLIGHT_CANCELLED', `Flight ${t.flight} is cancelled.`);
        const policy = loadPolicy();
        const now = await this.core.now(a, tx);
        const left = minutesBetween(now, f.departsAt);
        if (left > policy.checkInOpensHoursBefore * 60)
          throw new AppError('CHECK_IN_NOT_OPEN', `Check-in opens ${policy.checkInOpensHoursBefore} hours before departure.`);
        if (left < policy.checkInClosesMinutesBefore)
          throw new AppError('CHECK_IN_CLOSED', `Check-in closed ${policy.checkInClosesMinutesBefore} minutes before departure.`);
        if (await tx.checkIn.count({ where: { spaceId: a.spaceId, ticketNumber: number } }))
          throw new AppError('ALREADY_CHECKED_IN', `Ticket ${number} is already checked in.`);
        await tx.checkIn.create({ data: { spaceId: a.spaceId, ticketNumber: number, at: now } });
        return { number, flight: t.flight, checkedIn: true };
      }),
    );
  }

  async boardingPass(a: Actor, number: string) {
    const t = await this.prisma.ticket.findFirst({ where: { spaceId: a.spaceId, number } });
    if (!t) throw new AppError('TICKET_NOT_FOUND', `There is no ticket ${number} on your account.`, 404);
    await this.core.getBooking(a, t.reference);
    if (t.status !== 'ISSUED') throw new AppError('INVALID_STATE', `Ticket ${number} is cancelled.`);
    if (!(await this.prisma.checkIn.count({ where: { spaceId: a.spaceId, ticketNumber: number } })))
      throw new AppError('NOT_CHECKED_IN', `Ticket ${number} must be checked in first.`);
    const pass = await this.prisma.boardingPass.upsert({
      where: { spaceId_ticketNumber: { spaceId: a.spaceId, ticketNumber: number } },
      create: { spaceId: a.spaceId, ticketNumber: number, gate: 'B12' },
      update: {},
    });
    const seat = await this.prisma.seatAssignment.findFirst({ where: { spaceId: a.spaceId, ticketNumber: number } });
    return { number, traveller: t.traveller, flight: t.flight, gate: pass.gate, seat: seat?.seat ?? 'Assigned at gate' };
  }

  private async ownIssuedTicket(a: Actor, number: string, db: Db) {
    const t = await db.ticket.findFirst({ where: { spaceId: a.spaceId, number } });
    if (!t) throw new AppError('TICKET_NOT_FOUND', `There is no ticket ${number} on your account.`, 404);
    await this.core.getOwnBooking(a, t.reference, db);
    if (t.status !== 'ISSUED') throw new AppError('INVALID_STATE', `Ticket ${number} is cancelled.`);
    return t;
  }
}
