import { z } from "zod";

if (typeof window !== "undefined") {
  throw new Error("env.ts must only be imported on the server.");
}

const serverEnvSchema = z.object({
  PRUNE_API_KEY: z.string().trim().optional().default(""),
  PRUNE_BASE_URL: z
    .string()
    .trim()
    .url()
    .optional()
    .default("https://api.withprune.com/v1"),
  PRUNE_MODEL: z.string().trim().optional().default("gemini-3.5-flash-lite"),

  ADAPTION_API_KEY: z.string().trim().optional().default(""),
  ADAPTION_BASE_URL: z
    .string()
    .trim()
    .url()
    .optional()
    .default("https://api.prod.adaptionlabs.ai"),
  ADAPTION_STACK_SLUG: z.string().trim().optional().default(""),

  GNANI_API_KEY: z.string().trim().optional().default(""),
  GNANI_BASE_URL: z
    .string()
    .trim()
    .url()
    .optional()
    .default("https://api.vachana.ai"),

  GEMINI_API_KEY: z.string().trim().optional().default(""),
  DATABASE_URL: z.string().trim().optional().default(""),
});

export type ServerEnv = z.infer<typeof serverEnvSchema>;

export function getServerEnv(): ServerEnv {
  return serverEnvSchema.parse({
    PRUNE_API_KEY: process.env.PRUNE_API_KEY,
    PRUNE_BASE_URL: process.env.PRUNE_BASE_URL || undefined,
    PRUNE_MODEL: process.env.PRUNE_MODEL || undefined,
    ADAPTION_API_KEY: process.env.ADAPTION_API_KEY,
    ADAPTION_BASE_URL: process.env.ADAPTION_BASE_URL || undefined,
    ADAPTION_STACK_SLUG: process.env.ADAPTION_STACK_SLUG,
    GNANI_API_KEY: process.env.GNANI_API_KEY,
    GNANI_BASE_URL: process.env.GNANI_BASE_URL || undefined,
    GEMINI_API_KEY: process.env.GEMINI_API_KEY,
    DATABASE_URL: process.env.DATABASE_URL,
  });
}

export function getIntegrationStatus() {
  const env = getServerEnv();
  return {
    prune: Boolean(env.PRUNE_API_KEY),
    adaption: Boolean(env.ADAPTION_API_KEY),
    adaptionStack: Boolean(env.ADAPTION_STACK_SLUG),
    gnani: Boolean(env.GNANI_API_KEY),
    geminiFallback: Boolean(env.GEMINI_API_KEY),
    database: Boolean(env.DATABASE_URL),
  };
}
