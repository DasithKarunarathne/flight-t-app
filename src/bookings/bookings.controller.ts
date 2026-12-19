import { Body, Controller, Get, HttpCode, Param, Post, UseGuards } from '@nestjs/common';
import { CurrentActor, UserGuard } from '../auth/guards';
import { Actor } from '../common/actor';
import { BookingsService } from './bookings.service';
import { CancelTravellerDto } from './dto/cancel-traveller.dto';
import { CreateBookingDto } from './dto/create-booking.dto';
import { UpdatePassportDto } from './dto/update-passport.dto';

@Controller('bookings')
@UseGuards(UserGuard)
export class BookingsController {
  constructor(private readonly bookings: BookingsService) {}

  @Get()
  listMine(@CurrentActor() actor: Actor) {
    return this.bookings.listMine(actor);
  }

  @Post()
  create(@CurrentActor() actor: Actor, @Body() dto: CreateBookingDto) {
    return this.bookings.create(actor, dto.flights, dto.fareClass, dto.travellers);
  }

  @Get(':reference')
  get(@CurrentActor() actor: Actor, @Param('reference') reference: string) {
    return this.bookings.get(actor, reference);
  }

  @Get(':reference/passengers')
  passengers(@CurrentActor() actor: Actor, @Param('reference') reference: string) {
    return this.bookings.passengerDetails(actor, reference);
  }

  @Post(':reference/extend-hold')
  @HttpCode(200)
  extendHold(@CurrentActor() actor: Actor, @Param('reference') reference: string) {
    return this.bookings.extendHold(actor, reference);
  }

  @Post(':reference/cancel')
  @HttpCode(200)
  cancel(@CurrentActor() actor: Actor, @Param('reference') reference: string) {
    return this.bookings.cancel(actor, reference);
  }

  @Post(':reference/cancel-passenger')
  @HttpCode(200)
  cancelTraveller(@CurrentActor() actor: Actor, @Param('reference') reference: string, @Body() dto: CancelTravellerDto) {
    return this.bookings.cancelTraveller(actor, reference, dto.name);
  }

  @Post(':reference/passport')
  @HttpCode(200)
  updatePassport(@CurrentActor() actor: Actor, @Param('reference') reference: string, @Body() dto: UpdatePassportDto) {
    return this.bookings.updatePassport(actor, reference, dto.name, dto.passportNo);
  }
}
