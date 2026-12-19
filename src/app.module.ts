import { Module } from '@nestjs/common';
import { AgentModule } from './agent/agent.module';
import { ApprovalsModule } from './approvals/approvals.module';
import { AuditModule } from './audit/audit.module';
import { AuthModule } from './auth/auth.module';
import { BookingsModule } from './bookings/bookings.module';
import { CheckinModule } from './checkin/checkin.module';
import { CoreModule } from './core/core.module';
import { DisruptionsModule } from './disruptions/disruptions.module';
import { FlightsModule } from './flights/flights.module';
import { HealthModule } from './health/health.module';
import { PaymentsModule } from './payments/payments.module';
import { PrismaModule } from './prisma/prisma.module';
import { QaModule } from './qa/qa.module';
import { SupportModule } from './support/support.module';
import { TicketsModule } from './tickets/tickets.module';

@Module({
  imports: [
    PrismaModule, CoreModule, AuditModule, AuthModule,
    FlightsModule, BookingsModule, PaymentsModule, TicketsModule,
    CheckinModule, DisruptionsModule, ApprovalsModule, SupportModule,
    AgentModule, QaModule, HealthModule,
  ],
})
export class AppModule {}
