import { Controller, Get, UseGuards } from '@nestjs/common';
import { CurrentActor, UserGuard } from '../auth/guards';
import { Actor } from '../common/actor';
import { AuditService } from './audit.service';

@Controller('audit-logs')
@UseGuards(UserGuard)
export class AuditController {
  constructor(private readonly audit: AuditService) {}

  @Get()
  list(@CurrentActor() actor: Actor) {
    return this.audit.list(actor);
  }
}
