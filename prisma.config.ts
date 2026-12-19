import { defineConfig } from 'prisma/config';

try {
  process.loadEnvFile();
} catch {
  // no .env yet (for example during npm install)
}

export default defineConfig({
  schema: 'prisma/schema.prisma',
  datasource: { url: process.env.DATABASE_URL ?? 'postgresql://localhost:5432/flights' },
});
