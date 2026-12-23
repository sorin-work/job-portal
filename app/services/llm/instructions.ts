import { createHash } from 'node:crypto'
import db from '@adonisjs/lucid/services/db'
import logger from '@adonisjs/core/services/logger'
import type { LlmPurpose } from '#domain/llm'

/**
 * Which instructions a model had. The fingerprint is made from the text that is
 * really sent, so nobody can change a prompt and forget to say so, and it is
 * the same on every copy of the app. It covers the instructions and not the
 * words around what people wrote in the messages.
 */
export function fingerprintOf(instructions: string) {
  return createHash('sha256').update(instructions).digest('hex').slice(0, 12)
}

/**
 * Keeps the text the first time it is used, so that a suggestion of last year
 * can still be read next to what the model was told. Instructions hold no text
 * of people, see LlmCall in index.ts. A failure is logged and not thrown, as
 * for counting a call: somebody waits for the answer.
 */
export async function rememberInstructions(purpose: LlmPurpose, text: string): Promise<string> {
  const fingerprint = fingerprintOf(text)
  try {
    await db.rawQuery(
      `INSERT INTO llm_instructions (purpose, fingerprint, text, first_used_at)
       VALUES (?, ?, ?, ?) ON CONFLICT DO NOTHING`,
      [purpose, fingerprint, text, new Date()]
    )
  } catch (error) {
    logger.error({ err: error, purpose }, 'could not keep the instructions of an llm call')
  }
  return fingerprint
}
