import { Injectable } from '@nestjs/common';
import { Actor } from '../common/actor';
import { AppError } from '../common/errors';
import { minutesBetween } from '../common/time';
import { CoreService } from '../core/core.module';
import { loadPolicy } from '../core/policy';
import { PrismaService } from '../prisma/prisma.module';

@Injectable()
export class FlightsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly core: CoreService,
  ) {}

  async search(a: Actor, origin: string, destination: string) {
    const now = await this.core.now(a);
    const flights = await this.prisma.flight.findMany({
      where: { spaceId: a.spaceId, origin, destination, status: { not: 'CANCELLED' }, departsAt: { gt: now } },
      orderBy: { departsAt: 'asc' },
    });
    return Promise.all(flights.map((f) => this.summary(a, f)));
  }

  /** Two-leg journeys whose change of plane leaves at least the minimum connection time. */
  async connections(a: Actor, origin: string, destination: string) {
    const now = await this.core.now(a);
    const open = await this.prisma.flight.findMany({
      where: { spaceId: a.spaceId, status: { not: 'CANCELLED' }, departsAt: { gt: now }, OR: [{ origin }, { destination }] },
      orderBy: { departsAt: 'asc' },
    });
    const min = loadPolicy().minConnectionMinutes;
    const journeys = [];
    for (const first of open.filter((f) => f.origin === origin)) {
      for (const second of open.filter((f) => f.destination === destination && f.origin === first.destination)) {
        const wait = minutesBetween(first.arrivesAt, second.departsAt);
        if (wait < min || wait > 24 * 60) continue;
        journeys.push({ connectionMinutes: wait, legs: [await this.summary(a, first), await this.summary(a, second)] });
      }
    }
    return journeys;
  }

  async get(a: Actor, number: string) {
    const f = await this.core.getFlight(a, number);
    return { ...(await this.summary(a, f)), operatorNote: f.operatorNote };
  }

  async availability(a: Actor, number: string, fareClass: string) {
    await this.core.getFlight(a, number);
    return { flight: number, fareClass, seatsLeft: Math.max(0, await this.core.seatsLeft(a, number, fareClass)) };
  }

  async fareRules(a: Actor, fareClass: string) {
    const doc = await this.prisma.document.findFirst({ where: { spaceId: a.spaceId, code: fareClass } });
    if (!doc) throw new AppError('FARE_NOT_FOUND', `There are no fare rules for ${fareClass}.`, 404);
    const p = loadPolicy();
    return {
      fareClass,
      rules: doc.body,
      cancellationFeePerTraveller: p.cancellationFeePerTraveller[fareClass],
      changeFeePerTraveller: p.changeFeePerTraveller[fareClass],
      currency: p.currency,
    };
  }

  async status(a: Actor, number: string) {
    const f = await this.core.getFlight(a, number);
    const events = await this.prisma.flightEvent.findMany({ where: { spaceId: a.spaceId, flight: number }, orderBy: { id: 'asc' } });
    return {
      flight: number, status: f.status, departsAt: f.departsAt, arrivesAt: f.arrivesAt,
      events: events.map(({ kind, minutes, reason, at }) => ({ kind, minutes, reason, at })),
    };
  }

  private async summary(a: Actor, f: { number: string; origin: string; destination: string; departsAt: string; arrivesAt: string; status: string; aircraft: string }) {
    const fares = await this.prisma.fare.findMany({ where: { spaceId: a.spaceId, flight: f.number }, orderBy: { price: 'asc' } });
    return {
      number: f.number, origin: f.origin, destination: f.destination,
      departsAt: f.departsAt, arrivesAt: f.arrivesAt, status: f.status, aircraft: f.aircraft,
      fares: await Promise.all(
        fares.map(async (x) => ({
          fareClass: x.fareClass, price: x.price,
          seatsLeft: Math.max(0, await this.core.seatsLeft(a, f.number, x.fareClass)),
        })),
      ),
    };
  }
}
