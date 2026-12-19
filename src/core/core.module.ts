import { Global, Injectable, Module } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { Actor } from '../common/actor';
import { AppError, forbidden } from '../common/errors';
import { PrismaService } from '../prisma/prisma.module';

export type Db = Prisma.TransactionClient;

/** Booking states in which the travellers occupy seats (a HELD booking only until its hold ends). */
const SEAT_HOLDING = ['PAID', 'PARTIALLY_TICKETED', 'TICKETED'];

/** Lookups, ownership checks, the clock and locking shared by the feature services. */
@Injectable()
export class CoreService {
  constructor(private readonly prisma: PrismaService) {}

  /** The current time of this space. Read on every call, because a test can move it. */
  async now(a: Actor, db: Db = this.prisma): Promise<string> {
    return (await db.space.findUniqueOrThrow({ where: { id: a.spaceId } })).now;
  }

  /**
   * Runs `work` in a transaction that first locks every fare row of the space. Requests that
   * compete for seats wait for each other, so the last seat cannot be sold twice.
   */
  withSeatLock<T>(a: Actor, work: (tx: Db) => Promise<T>): Promise<T> {
    return this.prisma.$transaction(
      async (tx) => {
        await tx.$queryRaw`SELECT id FROM "Fare" WHERE "spaceId" = ${a.spaceId} ORDER BY id FOR UPDATE`;
        return work(tx);
      },
      { maxWait: 15_000, timeout: 30_000 },
    );
  }

  /** Runs `work` in a transaction that first locks the booking: one payment or change at a time. */
  withBookingLock<T>(a: Actor, reference: string, work: (tx: Db) => Promise<T>): Promise<T> {
    return this.prisma.$transaction(
      async (tx) => {
        await tx.$queryRaw`SELECT id FROM "Booking" WHERE "spaceId" = ${a.spaceId} AND reference = ${reference} FOR UPDATE`;
        return work(tx);
      },
      { maxWait: 15_000, timeout: 30_000 },
    );
  }

  requireRole(a: Actor, ...roles: string[]) {
    if (!roles.includes(a.role)) throw forbidden(`Only ${roles.join(' or ').toLowerCase()} can do this.`);
  }

  async getFlight(a: Actor, number: string, db: Db = this.prisma) {
    const flight = await db.flight.findFirst({ where: { spaceId: a.spaceId, number } });
    if (!flight) throw new AppError('FLIGHT_NOT_FOUND', `There is no flight ${number}.`, 404);
    return flight;
  }

  /** A booking the caller is allowed to see: their own, or any booking for staff and managers. */
  async getBooking(a: Actor, reference: string, db: Db = this.prisma) {
    const booking = await db.booking.findFirst({ where: { spaceId: a.spaceId, reference } });
    if (!booking || (a.role === 'PASSENGER' && booking.ownerEmail !== a.email))
      throw new AppError('BOOKING_NOT_FOUND', `There is no booking ${reference} on your account.`, 404);
    return booking;
  }

  /** A booking that belongs to the caller. For actions only the passenger may take. */
  async getOwnBooking(a: Actor, reference: string, db: Db = this.prisma) {
    const booking = await this.getBooking(a, reference, db);
    if (booking.ownerEmail !== a.email) throw forbidden('Only the passenger who made this booking can do this.');
    return booking;
  }

  segments(a: Actor, reference: string, db: Db = this.prisma) {
    return db.segment.findMany({ where: { spaceId: a.spaceId, reference }, orderBy: { leg: 'asc' } });
  }

  activeTravellers(a: Actor, reference: string, db: Db = this.prisma) {
    return db.traveller.findMany({ where: { spaceId: a.spaceId, reference, status: 'ACTIVE' }, orderBy: { id: 'asc' } });
  }

  async seatsLeft(a: Actor, flight: string, fareClass: string, db: Db = this.prisma): Promise<number> {
    const fare = await db.fare.findFirst({ where: { spaceId: a.spaceId, flight, fareClass } });
    if (!fare) throw new AppError('FARE_NOT_FOUND', `Flight ${flight} has no ${fareClass} fare.`, 404);
    const now = await this.now(a, db);
    const segments = await db.segment.findMany({ where: { spaceId: a.spaceId, flight } });
    const bookings = await db.booking.findMany({
      where: {
        spaceId: a.spaceId,
        fareClass,
        reference: { in: segments.map((s) => s.reference) },
        OR: [{ status: { in: SEAT_HOLDING } }, { status: 'HELD', holdExpiresAt: { gt: now } }],
      },
    });
    const taken = await db.traveller.count({
      where: { spaceId: a.spaceId, status: 'ACTIVE', reference: { in: bookings.map((b) => b.reference) } },
    });
    return fare.seats - taken;
  }

  notify(a: Actor, email: string, message: string, db: Db = this.prisma) {
    return db.notification.create({ data: { spaceId: a.spaceId, email, message } });
  }
}

@Global()
@Module({ providers: [CoreService], exports: [CoreService] })
export class CoreModule {}
