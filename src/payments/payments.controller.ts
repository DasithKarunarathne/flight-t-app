import { Body, Controller, Get, HttpCode, Param, Post, UseGuards } from '@nestjs/common';
import { CurrentActor, UserGuard } from '../auth/guards';
import { Actor } from '../common/actor';
import { PayWithVoucherDto } from './dto/pay-with-voucher.dto';
import { PaymentsService } from './payments.service';

@Controller()
@UseGuards(UserGuard)
export class PaymentsController {
  constructor(private readonly payments: PaymentsService) {}

  @Get('vouchers')
  vouchers(@CurrentActor() actor: Actor) {
    return this.payments.vouchers(actor);
  }

  @Get('bookings/:reference/payments')
  history(@CurrentActor() actor: Actor, @Param('reference') reference: string) {
    return this.payments.history(actor, reference);
  }

  @Post('bookings/:reference/pay')
  @HttpCode(200)
  pay(@CurrentActor() actor: Actor, @Param('reference') reference: string) {
    return this.payments.pay(actor, reference);
  }

  @Post('bookings/:reference/pay-with-voucher')
  @HttpCode(200)
  payWithVoucher(@CurrentActor() actor: Actor, @Param('reference') reference: string, @Body() dto: PayWithVoucherDto) {
    return this.payments.pay(actor, reference, dto.voucherCode);
  }

  @Get('bookings/:reference/refund-quote')
  quote(@CurrentActor() actor: Actor, @Param('reference') reference: string) {
    return this.payments.quote(actor, reference);
  }

  @Post('bookings/:reference/refund')
  @HttpCode(200)
  refund(@CurrentActor() actor: Actor, @Param('reference') reference: string) {
    return this.payments.requestRefund(actor, reference);
  }
}
