import { Injectable } from '@nestjs/common';
import { AuditService } from '../audit/audit.service';
import { Actor } from '../common/actor';
import { AppError } from '../common/errors';
import { addMinutes } from '../common/time';
import { CoreService, Db } from '../core/core.module';
import { PrismaService } from '../prisma/prisma.module';
import { TicketsService } from '../tickets/tickets.service';

const LIVE = ['HELD', 'PAID', 'PARTIALLY_TICKETED', 'TICKETED'];

@Injectable()
export class DisruptionsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly core: CoreService,
    private readonly audit: AuditService,
    private readonly tickets: TicketsService,
  ) {}

  delay(a: Actor, flight: string, minutes: number, reason: string) {
    return this.audit.track(a, 'delay_flight', { flight, minutes }, () =>
      this.prisma.$transaction(async (tx) => {
        this.core.requireRole(a, 'STAFF');
        if (!Number.isInteger(minutes) || minutes < 1) throw new AppError('INVALID_DELAY', 'The delay must be 1 minute or more.', 400);
        const f = await this.core.getFlight(a, flight, tx);
        if (f.status === 'CANCELLED') throw new AppError('FLIGHT_CANCELLED', `Flight ${flight} is cancelled.`);
        const departsAt = addMinutes(f.departsAt, minutes);
        await tx.flight.update({ where: { id: f.id }, data: { status: 'DELAYED', departsAt, arrivesAt: addMinutes(f.arrivesAt, minutes) } });
        await this.record(a, flight, 'DELAY', minutes, reason, tx);
        const told = await this.tellOwners(a, flight, `Flight ${flight} is delayed by ${minutes} minutes: ${reason}`, tx);
        return { flight, status: 'DELAYED', departsAt, passengersNotified: told };
      }),
    );
  }

  cancelFlight(a: Actor, flight: string, reason: string) {
    return this.audit.track(a, 'cancel_flight', { flight }, () =>
      this.prisma.$transaction(async (tx) => {
        this.core.requireRole(a, 'STAFF');
        const f = await this.core.getFlight(a, flight, tx);
        if (f.status === 'CANCELLED') throw new AppError('ALREADY_CANCELLED', `Flight ${flight} is already cancelled.`);
        await tx.flight.update({ where: { id: f.id }, data: { status: 'CANCELLED' } });
        await this.record(a, flight, 'CANCELLATION', 0, reason, tx);
        const affected = await this.liveBookings(a, flight, tx);
        // passengers whose flight the airline cancelled pay no cancellation fee
        await tx.booking.updateMany({ where: { id: { in: affected.map((b) => b.id) } }, data: { airlineCancelled: true } });
        const told = await this.tellOwners(a, flight, `Flight ${flight} is cancelled: ${reason}`, tx);
        return { flight, status: 'CANCELLED', bookingsAffected: affected.length, passengersNotified: told };
      }),
    );
  }

  async affected(a: Actor, flight: string) {
    this.core.requireRole(a, 'STAFF', 'MANAGER');
    await this.core.getFlight(a, flight);
    const rows = await this.liveBookings(a, flight, this.prisma);
    return rows.map(({ reference, ownerEmail, status, fareClass }) => ({ reference, ownerEmail, status, fareClass }));
  }

  rebook(a: Actor, reference: string, from: string, to: string) {
    return this.audit.track(a, 'rebook_booking', { reference, from, to }, () =>
      this.core.withSeatLock(a, async (tx) => {
        this.core.requireRole(a, 'STAFF');
        await this.tickets.move(a, reference, from, to, tx);
        const b = await this.core.getBooking(a, reference, tx);
        await this.core.notify(a, b.ownerEmail, `Booking ${reference} was moved from ${from} to ${to}.`, tx);
        return { reference, from, to, charged: 0 };
      }),
    );
  }

  notifyPassengers(a: Actor, flight: string, message: string) {
    return this.audit.track(a, 'notify_passengers', { flight }, async () => {
      this.core.requireRole(a, 'STAFF');
      await this.core.getFlight(a, flight);
      return { flight, passengersNotified: await this.tellOwners(a, flight, message, this.prisma) };
    });
  }

  private async liveBookings(a: Actor, flight: string, db: Db) {
    const segments = await db.segment.findMany({ where: { spaceId: a.spaceId, flight } });
    return db.booking.findMany({
      where: { spaceId: a.spaceId, status: { in: LIVE }, reference: { in: segments.map((s) => s.reference) } },
      orderBy: { id: 'asc' },
    });
  }

  private async tellOwners(a: Actor, flight: string, message: string, db: Db) {
    const owners = [...new Set((await this.liveBookings(a, flight, db)).map((b) => b.ownerEmail))];
    await db.notification.createMany({ data: owners.map((email) => ({ spaceId: a.spaceId, email, message })) });
    return owners.length;
  }

  private record(a: Actor, flight: string, kind: string, minutes: number, reason: string, tx: Db) {
    return this.core.now(a, tx).then((at) => tx.flightEvent.create({ data: { spaceId: a.spaceId, flight, kind, minutes, reason, by: a.email, at } }));
  }
}
