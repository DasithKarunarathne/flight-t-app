import { Controller, Get, Param, Query, UseGuards } from '@nestjs/common';
import { CurrentActor, UserGuard } from '../auth/guards';
import { Actor } from '../common/actor';
import { loadPolicy } from '../core/policy';
import { FlightsService } from './flights.service';

@Controller()
@UseGuards(UserGuard)
export class FlightsController {
  constructor(private readonly flights: FlightsService) {}

  @Get('policy')
  policy() {
    return loadPolicy();
  }

  @Get('flights')
  search(@CurrentActor() actor: Actor, @Query('origin') origin = '', @Query('destination') destination = '') {
    return this.flights.search(actor, origin, destination);
  }

  @Get('connections')
  connections(@CurrentActor() actor: Actor, @Query('origin') origin = '', @Query('destination') destination = '') {
    return this.flights.connections(actor, origin, destination);
  }

  @Get('flights/:number')
  get(@CurrentActor() actor: Actor, @Param('number') number: string) {
    return this.flights.get(actor, number);
  }

  @Get('flights/:number/status')
  status(@CurrentActor() actor: Actor, @Param('number') number: string) {
    return this.flights.status(actor, number);
  }

  @Get('flights/:number/availability/:fareClass')
  availability(@CurrentActor() actor: Actor, @Param('number') number: string, @Param('fareClass') fareClass: string) {
    return this.flights.availability(actor, number, fareClass);
  }

  @Get('fare-rules/:fareClass')
  fareRules(@CurrentActor() actor: Actor, @Param('fareClass') fareClass: string) {
    return this.flights.fareRules(actor, fareClass);
  }
}
