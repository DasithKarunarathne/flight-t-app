import { Module } from '@nestjs/common';
import { ApprovalsModule } from '../approvals/approvals.module';
import { BookingsModule } from '../bookings/bookings.module';
import { CheckinModule } from '../checkin/checkin.module';
import { DisruptionsModule } from '../disruptions/disruptions.module';
import { FlightsModule } from '../flights/flights.module';
import { PaymentsModule } from '../payments/payments.module';
import { SupportModule } from '../support/support.module';
import { TicketsModule } from '../tickets/tickets.module';
import { AgentController } from './agent.controller';
import { AgentService } from './agent.service';
import { ToolsService } from './tools.service';

@Module({
  imports: [
    FlightsModule, BookingsModule, PaymentsModule, TicketsModule,
    CheckinModule, DisruptionsModule, ApprovalsModule, SupportModule,
  ],
  controllers: [AgentController],
  providers: [AgentService, ToolsService],
  exports: [AgentService, ToolsService],
})
export class AgentModule {}
