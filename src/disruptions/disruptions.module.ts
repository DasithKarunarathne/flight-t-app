import { Module } from '@nestjs/common';
import { TicketsModule } from '../tickets/tickets.module';
import { DisruptionsController } from './disruptions.controller';
import { DisruptionsService } from './disruptions.service';

@Module({
  imports: [TicketsModule],
  controllers: [DisruptionsController],
  providers: [DisruptionsService],
  exports: [DisruptionsService],
})
export class DisruptionsModule {}
