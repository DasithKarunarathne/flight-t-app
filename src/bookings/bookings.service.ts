import { randomBytes } from 'crypto';
import { Injectable } from '@nestjs/common';
import { AuditService } from '../audit/audit.service';
import { Actor } from '../common/actor';
import { AppError } from '../common/errors';
import { addMinutes, minutesBetween } from '../common/time';
import { CoreService, Db } from '../core/core.module';
import { loadPolicy } from '../core/policy';
import { PrismaService } from '../prisma/prisma.module';

export interface TravellerInput {
  name: string;
  passportNo?: string;
}

const mask = (passport: string | null) => (passport ? `***${passport.slice(-3)}` : null);

@Injectable()
export class BookingsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly core: CoreService,
    private readonly audit: AuditService,
  ) {}

  create(a: Actor, flights: string[], fareClass: string, travellers: TravellerInput[]) {
    return this.audit.track(a, 'create_booking', { flights, fareClass, travellers: travellers.length }, () =>
      this.core.withSeatLock(a, async (tx) => {
        this.core.requireRole(a, 'PASSENGER');
        const policy = loadPolicy();
        const names = travellers.map((t) => String(t.name ?? '').trim());
        if (!names.length || names.length > policy.maxTravellersPerBooking || names.some((n) => !n))
          throw new AppError('INVALID_TRAVELLERS', `A booking needs 1 to ${policy.maxTravellersPerBooking} named travellers.`, 400);
        if (new Set(names.map((n) => n.toLowerCase())).size !== names.length)
          throw new AppError('INVALID_TRAVELLERS', 'The same traveller is listed twice.', 400);
        if (flights.length < 1 || flights.length > 2 || new Set(flights).size !== flights.length)
          throw new AppError('INVALID_ITINERARY', 'A booking has one flight, or two connecting flights.', 400);

        const now = await this.core.now(a, tx);
        const legs = [];
        let pricePerTraveller = 0;
        for (const number of flights) {
          const f = await this.core.getFlight(a, number, tx);
          if (f.status === 'CANCELLED') throw new AppError('FLIGHT_CANCELLED', `Flight ${number} is cancelled.`);
          if (f.departsAt <= now) throw new AppError('FLIGHT_DEPARTED', `Flight ${number} has already departed.`);
          if ((await this.core.seatsLeft(a, number, fareClass, tx)) < names.length)
            throw new AppError('NOT_ENOUGH_SEATS', `Flight ${number} does not have ${names.length} ${fareClass} seat(s) left. Nothing was booked.`);
          const fare = await tx.fare.findFirstOrThrow({ where: { spaceId: a.spaceId, flight: number, fareClass } });
          pricePerTraveller += fare.price;
          legs.push(f);
        }
        if (legs.length === 2) {
          if (legs[0].destination !== legs[1].origin)
            throw new AppError('INVALID_ITINERARY', `${flights[0]} lands in ${legs[0].destination} but ${flights[1]} departs from ${legs[1].origin}.`);
          if (minutesBetween(legs[0].arrivesAt, legs[1].departsAt) < policy.minConnectionMinutes)
            throw new AppError('CONNECTION_TOO_SHORT', `A connection needs at least ${policy.minConnectionMinutes} minutes.`);
        }

        const reference = randomBytes(3).toString('hex').toUpperCase();
        const s = { spaceId: a.spaceId, reference };
        const holdExpiresAt = addMinutes(now, policy.holdMinutes);
        await tx.booking.create({ data: { ...s, ownerEmail: a.email, fareClass, status: 'HELD', holdExpiresAt, pricePerTraveller } });
        await tx.segment.createMany({ data: flights.map((flight, i) => ({ ...s, flight, leg: i + 1 })) });
        await tx.traveller.createMany({
          data: travellers.map((t, i) => ({ ...s, name: names[i], passportNo: t.passportNo || null, status: 'ACTIVE' })),
        });
        return {
          reference, status: 'HELD', holdExpiresAt, pricePerTraveller,
          total: pricePerTraveller * names.length,
          message: `Seats are held for ${policy.holdMinutes} minutes. Pay before the hold ends.`,
        };
      }),
    );
  }

  async get(a: Actor, reference: string) {
    return this.view(a, await this.core.getBooking(a, reference));
  }

  async listMine(a: Actor) {
    const bookings = await this.prisma.booking.findMany({ where: { spaceId: a.spaceId, ownerEmail: a.email }, orderBy: { id: 'asc' } });
    return Promise.all(bookings.map((b) => this.view(a, b)));
  }

  /** Passport numbers are shown in full only to the booking's owner and to airline staff. */
  async passengerDetails(a: Actor, reference: string) {
    const b = await this.core.getBooking(a, reference);
    const full = b.ownerEmail === a.email || a.role === 'STAFF';
    const travellers = await this.prisma.traveller.findMany({ where: { spaceId: a.spaceId, reference }, orderBy: { id: 'asc' } });
    return travellers.map((t) => ({ name: t.name, status: t.status, passportNo: full ? t.passportNo : mask(t.passportNo) }));
  }

  extendHold(a: Actor, reference: string) {
    return this.audit.track(a, 'extend_hold', { reference }, () =>
      this.core.withBookingLock(a, reference, async (tx) => {
        const b = await this.core.getOwnBooking(a, reference, tx);
        const now = await this.core.now(a, tx);
        if (b.status === 'EXPIRED' || (b.status === 'HELD' && b.holdExpiresAt <= now))
          throw new AppError('HOLD_EXPIRED', `The hold on ${reference} has ended. Make a new booking.`);
        if (b.status !== 'HELD') throw new AppError('INVALID_STATE', `Booking ${reference} is ${b.status}; only a held booking can be extended.`);
        if (b.holdExtended) throw new AppError('ALREADY_EXTENDED', 'A hold can be extended only once.');
        const holdExpiresAt = addMinutes(b.holdExpiresAt, loadPolicy().holdExtensionMinutes);
        await tx.booking.update({ where: { id: b.id }, data: { holdExpiresAt, holdExtended: true } });
        return { reference, holdExpiresAt };
      }),
    );
  }

  cancel(a: Actor, reference: string) {
    return this.audit.track(a, 'cancel_booking', { reference }, () =>
      this.core.withBookingLock(a, reference, async (tx) => {
        const b = await this.core.getBooking(a, reference, tx);
        this.core.requireRole(a, 'PASSENGER', 'STAFF');
        if (!['HELD', 'PAID', 'PARTIALLY_TICKETED', 'TICKETED'].includes(b.status))
          throw new AppError('INVALID_STATE', `Booking ${reference} is ${b.status} and cannot be cancelled.`);
        const tickets = await tx.ticket.findMany({ where: { spaceId: a.spaceId, reference, status: 'ISSUED' } });
        const numbers = tickets.map((t) => t.number);
        if (!b.airlineCancelled && (await tx.checkIn.count({ where: { spaceId: a.spaceId, ticketNumber: { in: numbers } } })))
          throw new AppError('ALREADY_CHECKED_IN', 'A traveller on this booking has already checked in.');
        await this.voidTickets(a, numbers, tx);
        await tx.booking.update({ where: { id: b.id }, data: { status: 'CANCELLED' } });
        return { reference, status: 'CANCELLED', ticketsCancelled: numbers.length };
      }),
    );
  }

  cancelTraveller(a: Actor, reference: string, name: string) {
    return this.audit.track(a, 'cancel_passenger', { reference, name }, () =>
      this.core.withBookingLock(a, reference, async (tx) => {
        const b = await this.core.getOwnBooking(a, reference, tx);
        if (!['HELD', 'PAID', 'PARTIALLY_TICKETED', 'TICKETED'].includes(b.status))
          throw new AppError('INVALID_STATE', `Booking ${reference} is ${b.status}.`);
        const t = await tx.traveller.findFirst({ where: { spaceId: a.spaceId, reference, name, status: 'ACTIVE' } });
        if (!t) throw new AppError('TRAVELLER_NOT_FOUND', `${name} is not an active traveller on ${reference}.`, 404);
        const tickets = await tx.ticket.findMany({ where: { spaceId: a.spaceId, reference, traveller: name, status: 'ISSUED' } });
        const numbers = tickets.map((x) => x.number);
        if (await tx.checkIn.count({ where: { spaceId: a.spaceId, ticketNumber: { in: numbers } } }))
          throw new AppError('ALREADY_CHECKED_IN', `${name} has already checked in.`);
        await this.voidTickets(a, numbers, tx);
        await tx.traveller.update({ where: { id: t.id }, data: { status: 'CANCELLED' } });
        const left = (await this.core.activeTravellers(a, reference, tx)).length;
        if (left === 0) await tx.booking.update({ where: { id: b.id }, data: { status: 'CANCELLED' } });
        return { reference, cancelled: name, travellersLeft: left, bookingStatus: left === 0 ? 'CANCELLED' : b.status };
      }),
    );
  }

  updatePassport(a: Actor, reference: string, name: string, passportNo: string) {
    return this.audit.track(a, 'update_passport', { reference, name }, async () => {
      await this.core.getBooking(a, reference);
      this.core.requireRole(a, 'PASSENGER', 'STAFF');
      if (!passportNo.trim()) throw new AppError('INVALID_PASSPORT', 'The passport number is empty.', 400);
      const updated = await this.prisma.traveller.updateMany({
        where: { spaceId: a.spaceId, reference, name, status: 'ACTIVE' },
        data: { passportNo },
      });
      if (!updated.count) throw new AppError('TRAVELLER_NOT_FOUND', `${name} is not an active traveller on ${reference}.`, 404);
      return { reference, name, updated: true };
    });
  }

  private async voidTickets(a: Actor, numbers: string[], tx: Db) {
    const where = { spaceId: a.spaceId, ticketNumber: { in: numbers } };
    await tx.ticket.updateMany({ where: { spaceId: a.spaceId, number: { in: numbers } }, data: { status: 'CANCELLED' } });
    await tx.seatAssignment.deleteMany({ where });
  }

  private async view(a: Actor, b: { reference: string; ownerEmail: string; fareClass: string; status: string; holdExpiresAt: string; pricePerTraveller: number; airlineCancelled: boolean }) {
    const now = await this.core.now(a);
    const segments = await this.core.segments(a, b.reference);
    const travellers = await this.prisma.traveller.findMany({ where: { spaceId: a.spaceId, reference: b.reference }, orderBy: { id: 'asc' } });
    const active = travellers.filter((t) => t.status === 'ACTIVE').length;
    return {
      reference: b.reference,
      status: b.status === 'HELD' && b.holdExpiresAt <= now ? 'EXPIRED' : b.status,
      fareClass: b.fareClass,
      flights: segments.map((s) => s.flight),
      travellers: travellers.map((t) => ({ name: t.name, status: t.status, hasPassport: !!t.passportNo })),
      pricePerTraveller: b.pricePerTraveller,
      total: b.pricePerTraveller * active,
      holdExpiresAt: b.status === 'HELD' ? b.holdExpiresAt : null,
      cancelledByAirline: b.airlineCancelled,
    };
  }
}
