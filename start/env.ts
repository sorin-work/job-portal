/*
|--------------------------------------------------------------------------
| Environment variables service
|--------------------------------------------------------------------------
|
| The `Env.create` method creates an instance of the Env service. The
| service validates the environment variables and also cast values
| to JavaScript data types.
|
*/

import { Env } from '@adonisjs/core/env'

export default await Env.create(new URL('../', import.meta.url), {
  NODE_ENV: Env.schema.enum(['development', 'production', 'test'] as const),
  PORT: Env.schema.number(),
  APP_KEY: Env.schema.string(),
  HOST: Env.schema.string({ format: 'host' }),
  LOG_LEVEL: Env.schema.string(),

  /*
  |----------------------------------------------------------
  | Variables for configuring session package
  |----------------------------------------------------------
  */
  SESSION_DRIVER: Env.schema.enum(['cookie', 'memory'] as const),
  COOKIE_SECURE: Env.schema.boolean.optional(),

  /*
  |----------------------------------------------------------
  | Variables for configuring database connection
  |----------------------------------------------------------
  */
  DB_HOST: Env.schema.string({ format: 'host' }),
  DB_PORT: Env.schema.number(),
  DB_USER: Env.schema.string(),
  DB_PASSWORD: Env.schema.string.optional(),
  DB_DATABASE: Env.schema.string(),

  /*
  |----------------------------------------------------------
  | Public address and outgoing mail
  |----------------------------------------------------------
  */
  APP_URL: Env.schema.string.optional({ format: 'url', tld: false }),
  SMTP_HOST: Env.schema.string.optional(),
  SMTP_PORT: Env.schema.number.optional(),
  SMTP_USERNAME: Env.schema.string.optional(),
  SMTP_PASSWORD: Env.schema.string.optional(),
  MAIL_FROM: Env.schema.string.optional(),

  /*
  |----------------------------------------------------------
  | Uploaded files (CVs), outside the public folder
  |----------------------------------------------------------
  */
  STORAGE_PATH: Env.schema.string.optional(),

  /*
  |----------------------------------------------------------
  | Rate limits: database in production, memory in tests
  |----------------------------------------------------------
  */
  LIMITER_STORE: Env.schema.enum.optional(['database', 'memory'] as const),

  /*
  |----------------------------------------------------------
  | A language model, instead of adding one on /admin/llm
  |----------------------------------------------------------
  */
  LLM_KIND: Env.schema.enum.optional(['openai_compatible', 'anthropic', 'fake'] as const),
  LLM_BASE_URL: Env.schema.string.optional(),
  LLM_MODEL: Env.schema.string.optional(),
  LLM_API_KEY: Env.schema.string.optional(),
  LLM_TIMEOUT: Env.schema.number.optional(),
  LLM_THINKING_TOKENS: Env.schema.number.optional(),
  // Dollars per million tokens, for the usage pages and the budgets.
  LLM_INPUT_PRICE: Env.schema.number.optional(),
  LLM_OUTPUT_PRICE: Env.schema.number.optional(),

  /*
  |----------------------------------------------------------
  | Background jobs: whether the web process works on them, and how
  | many may ask one connection of a language model at once
  |----------------------------------------------------------
  */
  WORKER_IN_WEB: Env.schema.boolean.optional(),
  LLM_PARALLEL: Env.schema.number.optional(),

  /*
  |----------------------------------------------------------
  | Practice interviews, which the site pays for: how many per
  | candidate and month, and dollars a month for all of them
  |----------------------------------------------------------
  */
  PRACTICE_PER_MONTH: Env.schema.number.optional(),
  PRACTICE_BUDGET: Env.schema.number.optional(),

  /*
  |----------------------------------------------------------
  | Identity checks: off without a provider. The names are in
  | app/services/identity/registry.ts
  |----------------------------------------------------------
  */
  // For offers: "mock" in development, or empty. See app/services/signing/registry.ts
  SIGNING_PROVIDER: Env.schema.string.optional(),
  IDENTITY_PROVIDER: Env.schema.string.optional(),
  IDENTITY_MOCK_IN_PRODUCTION: Env.schema.boolean.optional(),
  STRIPE_SECRET_KEY: Env.schema.string.optional(),
  STRIPE_IDENTITY_WEBHOOK_SECRET: Env.schema.string.optional(),
  PERSONA_API_KEY: Env.schema.string.optional(),
  PERSONA_TEMPLATE_ID: Env.schema.string.optional(),
  PERSONA_WEBHOOK_SECRET: Env.schema.string.optional(),
  PERSONA_COMPLETED_IS_VERIFIED: Env.schema.boolean.optional(),

  /*
  |----------------------------------------------------------
  | Coding exercises: off without a runner. The names are in
  | app/services/code_runner/registry.ts
  |----------------------------------------------------------
  */
  CODE_RUNNER: Env.schema.string.optional(),
  CODE_RUNNER_SOCKET: Env.schema.string.optional(),

  /*
  |----------------------------------------------------------
  | Suggestions for a profile from GitHub: off without the id and
  | the secret of an OAuth app. See docs/profile-sources.md
  |----------------------------------------------------------
  */
  GITHUB_CLIENT_ID: Env.schema.string.optional(),
  GITHUB_CLIENT_SECRET: Env.schema.string.optional(),
  // Only for a GitHub Enterprise Server, or a stand-in.
  GITHUB_URL: Env.schema.string.optional(),
  GITHUB_API_URL: Env.schema.string.optional(),

  /*
  |----------------------------------------------------------
  | Paying invoices of contractors: off without a provider.
  | See docs/payments.md and app/services/payments/registry.ts
  |----------------------------------------------------------
  */
  PAYMENTS_PROVIDER: Env.schema.string.optional(),
  PAYMENTS_MOCK_IN_PRODUCTION: Env.schema.boolean.optional(),
  STRIPE_PAYMENTS_SECRET_KEY: Env.schema.string.optional(),
  STRIPE_PAYMENTS_WEBHOOK_SECRET: Env.schema.string.optional(),
  STRIPE_ACCOUNTS_WEBHOOK_SECRET: Env.schema.string.optional(),
  PAYMENTS_CURRENCIES: Env.schema.string.optional(),
  PLATFORM_FEE_PERCENT: Env.schema.string.optional(),

  /*
  |----------------------------------------------------------
  | Plans of employers: none and no limits without a provider. The
  | plans are in config/plans.ts. See docs/plans.md
  |----------------------------------------------------------
  */
  BILLING_PROVIDER: Env.schema.string.optional(),
  BILLING_MOCK_IN_PRODUCTION: Env.schema.boolean.optional(),
  STRIPE_BILLING_SECRET_KEY: Env.schema.string.optional(),
  STRIPE_BILLING_WEBHOOK_SECRET: Env.schema.string.optional(),
  STRIPE_BILLING_PRICE_STANDARD: Env.schema.string.optional(),
  STRIPE_BILLING_PRICE_PLUS: Env.schema.string.optional(),
})
