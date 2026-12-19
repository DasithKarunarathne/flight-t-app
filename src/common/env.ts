try {
  process.loadEnvFile();
} catch {
  // variables may already be set in the environment
}

export const env = (name: string, fallback: string): string => process.env[name] || fallback;
