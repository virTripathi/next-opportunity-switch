import { z } from 'zod';
import * as dotenv from 'dotenv';
import * as path from 'path';

// Load .env automatically
dotenv.config();

/**
 * Validated schema for the Next Opportunity Switch agent application.
 * All defaults are centralized here (Laravel-style).
 */
export const ConfigSchema = z.object({
  app: z.object({
    port: z.coerce.number().int().min(1).max(65535).default(3010),
    host: z.string().default('127.0.0.1'),
    env: z.enum(['development', 'production', 'test']).default('development'),
    logFilePath: z.string().default('logs/app.log.json'),
    switchApiKey: z.string().default(''),
    corsOrigins: z
      .string()
      .default('http://localhost:3000,http://127.0.0.1:3000,http://localhost:5173,http://127.0.0.1:5173')
      .transform((val) =>
        val
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
      ),
  }),
  database: z.object({
    url: z.string().default('file:./switch.db'),
  }),
  targetRepo: z.object({
    path: z
      .string()
      .default(
        path.resolve(process.cwd(), '../next-opportunity'),
      ),
    apiBaseUrl: z.string().default('http://localhost:3000'),
    apiSwitchKey: z.string().default(''),
  }),
  slack: z.object({
    appToken: z.string().default(''),
    botToken: z.string().default(''),
    signingSecret: z.string().default(''),
    webhookUrl: z.string().default(''),
    opsChannel: z.string().default('#next-opp-ops'),
  }),
  ai: z.object({
    geminiApiKey: z.string().default(''),
    anthropicApiKey: z.string().default(''),
    openaiApiKey: z.string().default(''),
  }),
});

export type AppConfig = z.infer<typeof ConfigSchema>;

function parseEnvToRaw(env: NodeJS.ProcessEnv) {
  return {
    app: {
      port: env.PORT,
      host: env.HOST,
      env: env.NODE_ENV,
      logFilePath: env.LOG_FILE_PATH,
      switchApiKey: env.SWITCH_API_KEY,
      corsOrigins: env.CORS_ORIGINS,
    },
    database: {
      url: env.DATABASE_URL,
    },
    targetRepo: {
      path: env.NEXT_OPPORTUNITY_REPO_PATH,
      apiBaseUrl: env.NEXT_OPPORTUNITY_API_URL,
      apiSwitchKey: env.NEXT_OPPORTUNITY_SWITCH_KEY ?? env.SWITCH_API_KEY,
    },
    slack: {
      appToken: env.SLACK_APP_TOKEN,
      botToken: env.SLACK_BOT_TOKEN,
      signingSecret: env.SLACK_SIGNING_SECRET,
      webhookUrl: env.SLACK_WEBHOOK_URL,
      opsChannel: env.SLACK_OPS_CHANNEL,
    },
    ai: {
      geminiApiKey: env.GEMINI_API_KEY,
      anthropicApiKey: env.ANTHROPIC_API_KEY,
      openaiApiKey: env.OPENAI_API_KEY,
    },
  };
}

let cachedConfig: AppConfig | null = null;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  if (cachedConfig) {
    return cachedConfig;
  }

  const raw = parseEnvToRaw(env);
  const result = ConfigSchema.safeParse(raw);

  if (!result.success) {
    const errorDetails = result.error.issues
      .map((i) => `  [${i.path.join('.')}] ${i.message}`)
      .join('\n');
    throw new Error(`[SwitchConfig] Configuration validation failed:\n${errorDetails}`);
  }

  cachedConfig = result.data;
  return cachedConfig;
}

export const APP_CONFIG = Symbol('APP_CONFIG');

