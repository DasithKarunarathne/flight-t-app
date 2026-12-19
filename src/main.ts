import './common/env';
import 'reflect-metadata';
import { ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { env } from './common/env';
import { AppErrorFilter } from './common/errors';
import { PrismaService } from './prisma/prisma.module';
import { DEMO_PASSWORD, FixturesService } from './qa/fixtures.service';

async function bootstrap() {
  const app = await NestFactory.create(AppModule, { abortOnError: false });
  app.setGlobalPrefix('api/v1');
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
  app.useGlobalFilters(new AppErrorFilter());
  app.enableShutdownHooks();
  if (!(await app.get(PrismaService).space.findUnique({ where: { id: 'demo' } })))
    await app.get(FixturesService).createSpace('demo', { booking: 'TICKETED' }, DEMO_PASSWORD);
  const port = Number(env('PORT', '3002'));
  await app.listen(port);
  console.log(`Flight booking backend is running:  http://localhost:${port}/api/v1`);
}

bootstrap().catch((err) => {
  console.error('Could not start. Is DATABASE_URL in .env correct, and did you run "npm run db:setup"?');
  console.error(err);
  process.exit(1);
});
