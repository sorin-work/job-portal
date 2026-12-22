import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import CompanyLlmConnection from '#models/company_llm_connection'
import type { LlmPurpose } from '#domain/llm'
import { OWN_MODEL_PURPOSES } from '#domain/llm_usage'
import { decryptKey } from '#services/llm/keys'
import type { LlmContext, LlmTarget } from '#services/llm/types'

/** What the usage pages and transcripts call it. Its address is not shown there. */
export const OWN_MODEL_NAME = 'Own model'

export function toOwnTarget(connection: CompanyLlmConnection): LlmTarget {
  return {
    id: 'own',
    name: OWN_MODEL_NAME,
    kind: connection.kind,
    baseUrl: connection.baseUrl,
    model: connection.model,
    apiKey: decryptKey(connection),
    timeoutSeconds: connection.timeoutSeconds,
    thinkingTokens: connection.thinkingTokens,
    inputPrice: connection.inputPrice,
    outputPrice: connection.outputPrice,
    own: true,
  }
}

/** The company's own model, when it has one and it may be used for this. */
export async function ownTarget(
  purpose: LlmPurpose,
  { companyId, ownModel = true }: LlmContext
): Promise<LlmTarget | null> {
  if (!companyId || !ownModel || !OWN_MODEL_PURPOSES.includes(purpose)) return null
  const connection = await CompanyLlmConnection.find(companyId)
  return connection ? toOwnTarget(connection) : null
}

/**
 * For a company whose last member leaves: nobody is there any more who could
 * take the key back.
 */
export async function forgetOwnConnection(companyId: number, trx?: TransactionClientContract) {
  await CompanyLlmConnection.query(trx ? { client: trx } : undefined)
    .where('company_id', companyId)
    .delete()
}
