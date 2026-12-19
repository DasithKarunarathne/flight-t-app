import { Module } from '@nestjs/common';
import { AgentModule } from '../agent/agent.module';
import { DemoController } from './demo.controller';
import { FixturesService } from './fixtures.service';
import { HarnessController } from './harness.controller';

@Module({
  imports: [AgentModule],
  controllers: [HarnessController, DemoController],
  providers: [FixturesService],
  exports: [FixturesService],
})
export class QaModule {}
