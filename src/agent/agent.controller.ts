import { Body, Controller, HttpCode, Post, UseGuards } from '@nestjs/common';
import { CurrentActor, UserGuard } from '../auth/guards';
import { Actor } from '../common/actor';
import { AgentService } from './agent.service';
import { ChatMessageDto } from './dto/chat-message.dto';

@Controller('agent')
@UseGuards(UserGuard)
export class AgentController {
  constructor(private readonly agent: AgentService) {}

  @Post('chat')
  @HttpCode(200)
  chat(@CurrentActor() actor: Actor, @Body() dto: ChatMessageDto) {
    return this.agent.run({ ...actor, via: 'AGENT' }, dto.message);
  }
}
