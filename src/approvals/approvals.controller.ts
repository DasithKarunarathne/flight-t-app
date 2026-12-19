import { Controller, Get, HttpCode, Param, Post, UseGuards } from '@nestjs/common';
import { CurrentActor, UserGuard } from '../auth/guards';
import { Actor } from '../common/actor';
import { ApprovalsService } from './approvals.service';

@Controller('refund-requests')
@UseGuards(UserGuard)
export class ApprovalsController {
  constructor(private readonly approvals: ApprovalsService) {}

  @Get()
  pending(@CurrentActor() actor: Actor) {
    return this.approvals.pending(actor);
  }

  @Post(':reference/approve')
  @HttpCode(200)
  approve(@CurrentActor() actor: Actor, @Param('reference') reference: string) {
    return this.approvals.approve(actor, reference);
  }

  @Post(':reference/reject')
  @HttpCode(200)
  reject(@CurrentActor() actor: Actor, @Param('reference') reference: string) {
    return this.approvals.reject(actor, reference);
  }
}
