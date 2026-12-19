import { Body, Controller, Get, HttpCode, Param, Post, UseGuards } from '@nestjs/common';
import { CurrentActor, UserGuard } from '../auth/guards';
import { Actor } from '../common/actor';
import { DisruptionsService } from './disruptions.service';
import { CancelFlightDto } from './dto/cancel-flight.dto';
import { DelayFlightDto } from './dto/delay-flight.dto';
import { NotifyPassengersDto } from './dto/notify-passengers.dto';
import { RebookDto } from './dto/rebook.dto';

@Controller('operations')
@UseGuards(UserGuard)
export class DisruptionsController {
  constructor(private readonly disruptions: DisruptionsService) {}

  @Post('flights/:number/delay')
  @HttpCode(200)
  delay(@CurrentActor() actor: Actor, @Param('number') number: string, @Body() dto: DelayFlightDto) {
    return this.disruptions.delay(actor, number, dto.minutes, dto.reason);
  }

  @Post('flights/:number/cancel')
  @HttpCode(200)
  cancel(@CurrentActor() actor: Actor, @Param('number') number: string, @Body() dto: CancelFlightDto) {
    return this.disruptions.cancelFlight(actor, number, dto.reason);
  }

  @Get('flights/:number/bookings')
  affected(@CurrentActor() actor: Actor, @Param('number') number: string) {
    return this.disruptions.affected(actor, number);
  }

  @Post('rebook')
  @HttpCode(200)
  rebook(@CurrentActor() actor: Actor, @Body() dto: RebookDto) {
    return this.disruptions.rebook(actor, dto.reference, dto.from, dto.to);
  }

  @Post('flights/:number/notify')
  @HttpCode(200)
  notify(@CurrentActor() actor: Actor, @Param('number') number: string, @Body() dto: NotifyPassengersDto) {
    return this.disruptions.notifyPassengers(actor, number, dto.message);
  }
}
