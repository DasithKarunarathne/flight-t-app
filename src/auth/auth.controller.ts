import { Body, Controller, Get, HttpCode, Post, UseGuards } from '@nestjs/common';
import { Actor } from '../common/actor';
import { AuthService } from './auth.service';
import { LoginDto } from './dto/login.dto';
import { RefreshTokenDto } from './dto/refresh-token.dto';
import { CurrentActor, SessionId, UserGuard } from './guards';

@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Post('login')
  @HttpCode(200)
  login(@Body() dto: LoginDto) {
    return this.auth.login(dto.email, dto.password);
  }

  @Post('refresh')
  @HttpCode(200)
  refresh(@Body() dto: RefreshTokenDto) {
    return this.auth.refresh(dto.refreshToken);
  }

  @Post('logout')
  @HttpCode(200)
  @UseGuards(UserGuard)
  logout(@SessionId() id: string) {
    return this.auth.logout(id);
  }

  @Get('me')
  @UseGuards(UserGuard)
  me(@CurrentActor() actor: Actor) {
    return { email: actor.email, role: actor.role };
  }
}
