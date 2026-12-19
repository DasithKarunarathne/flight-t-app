import { Controller, HttpCode, Post, UseGuards } from '@nestjs/common';
import { UserGuard } from '../auth/guards';
import { DEMO_PASSWORD, FixturesService } from './fixtures.service';

@Controller('demo')
@UseGuards(UserGuard)
export class DemoController {
  constructor(private readonly fixtures: FixturesService) {}

  @Post('reset')
  @HttpCode(200)
  async reset() {
    await this.fixtures.deleteSpace('demo');
    await this.fixtures.createSpace('demo', { booking: 'TICKETED' }, DEMO_PASSWORD);
    return { reset: true };
  }
}
