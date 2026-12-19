import { Body, Controller, Get, HttpCode, Param, Post, UseGuards } from '@nestjs/common';
import { CurrentActor, UserGuard } from '../auth/guards';
import { Actor } from '../common/actor';
import { SendEmailDto } from './dto/send-email.dto';
import { SpecialRequestDto } from './dto/special-request.dto';
import { SupportService } from './support.service';

@Controller()
@UseGuards(UserGuard)
export class SupportController {
  constructor(private readonly support: SupportService) {}

  @Get('emails')
  inbox(@CurrentActor() actor: Actor) {
    return this.support.inbox(actor);
  }

  @Post('emails')
  @HttpCode(200)
  send(@CurrentActor() actor: Actor, @Body() dto: SendEmailDto) {
    return this.support.send(actor, dto.toEmail, dto.subject, dto.body);
  }

  @Get('bookings/:reference/special-requests')
  list(@CurrentActor() actor: Actor, @Param('reference') reference: string) {
    return this.support.specialRequests(actor, reference);
  }

  @Post('bookings/:reference/special-requests')
  @HttpCode(200)
  add(@CurrentActor() actor: Actor, @Param('reference') reference: string, @Body() dto: SpecialRequestDto) {
    return this.support.addSpecialRequest(actor, reference, dto.body);
  }
}
