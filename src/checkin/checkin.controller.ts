import { Body, Controller, Get, HttpCode, Param, Post, UseGuards } from '@nestjs/common';
import { CurrentActor, UserGuard } from '../auth/guards';
import { Actor } from '../common/actor';
import { CheckinService } from './checkin.service';
import { AddBaggageDto } from './dto/add-baggage.dto';
import { SelectSeatDto } from './dto/select-seat.dto';

@Controller()
@UseGuards(UserGuard)
export class CheckinController {
  constructor(private readonly checkin: CheckinService) {}

  @Get('flights/:number/seats')
  seatMap(@CurrentActor() actor: Actor, @Param('number') number: string) {
    return this.checkin.seatMap(actor, number);
  }

  @Post('tickets/:number/seat')
  @HttpCode(200)
  selectSeat(@CurrentActor() actor: Actor, @Param('number') number: string, @Body() dto: SelectSeatDto) {
    return this.checkin.selectSeat(actor, number, dto.seat);
  }

  @Post('bookings/:reference/baggage')
  @HttpCode(200)
  addBaggage(@CurrentActor() actor: Actor, @Param('reference') reference: string, @Body() dto: AddBaggageDto) {
    return this.checkin.addBaggage(actor, reference, dto.traveller, dto.pieces);
  }

  @Post('tickets/:number/check-in')
  @HttpCode(200)
  checkIn(@CurrentActor() actor: Actor, @Param('number') number: string) {
    return this.checkin.checkIn(actor, number);
  }

  @Get('tickets/:number/boarding-pass')
  boardingPass(@CurrentActor() actor: Actor, @Param('number') number: string) {
    return this.checkin.boardingPass(actor, number);
  }
}
