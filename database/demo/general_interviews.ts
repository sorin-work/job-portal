import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import GeneralInterviewGuide from '#models/general_interview_guide'
import User from '#models/user'
import { DEFAULT_GENERAL_GUIDES } from '#domain/general_guides'
import { GENERAL_FIELDS } from '#domain/general_interview'

/** The first version of every general interview, so that one can be taken. */
export async function seedGeneralInterviews(client: TransactionClientContract) {
  const admin = await User.query({ client }).where('email', 'admin@example.com').firstOrFail()
  for (const field of GENERAL_FIELDS) {
    await GeneralInterviewGuide.create(
      {
        field,
        version: 1,
        enabled: true,
        ...DEFAULT_GENERAL_GUIDES[field],
        createdById: admin.id,
      },
      { client }
    )
  }
}
