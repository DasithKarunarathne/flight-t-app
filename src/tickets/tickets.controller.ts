import { Body, Controller, Get, HttpCode, Param, Post, Query, UseGuards } from '@nestjs/common';
import { CurrentActor, UserGuard } from '../auth/guards';
import { Actor } from '../common/actor';
import { ChangeFlightDto } from './dto/change-flight.dto';
import { TicketsService } from './tickets.service';

@Controller()
@UseGuards(UserGuard)
export class TicketsController {
  constructor(private readonly tickets: TicketsService) {}

  @Get('bookings/:reference/tickets')
  list(@CurrentActor() actor: Actor, @Param('reference') reference: string) {
    return this.tickets.list(actor, reference);
  }

  @Post('bookings/:reference/tickets')
  @HttpCode(200)
  issue(@CurrentActor() actor: Actor, @Param('reference') reference: string) {
    return this.tickets.issue(actor, reference);
  }

  @Post('tickets/:number/cancel')
  @HttpCode(200)
  cancel(@CurrentActor() actor: Actor, @Param('number') number: string) {
    return this.tickets.cancelTicket(actor, number);
  }

  @Get('bookings/:reference/change-quote')
  quote(@CurrentActor() actor: Actor, @Param('reference') reference: string, @Query('from') from = '', @Query('to') to = '') {
    return this.tickets.changeQuote(actor, reference, from, to);
  }

  @Post('bookings/:reference/change')
  @HttpCode(200)
  change(@CurrentActor() actor: Actor, @Param('reference') reference: string, @Body() dto: ChangeFlightDto) {
    return this.tickets.change(actor, reference, dto.from, dto.to);
  }
}
