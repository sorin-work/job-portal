/**
 * Every action the audit log knows, with the words the activity pages show.
 * Recording an action that is not listed here is a type error, so the list
 * and the pages cannot drift apart.
 */
export const AUDIT_ACTIONS = {
  'job.create': 'created the advert',
  'job.update': 'edited the advert',
  'job.publish': 'published the advert',
  'job.close': 'closed the advert',
  'job.reopen': 'put the advert back up',
  'job.delete': 'deleted the draft',
  'job.duplicate': 'duplicated the advert',
  'job.draft_ai': 'asked AI for a draft of an advert',
  'job.check_ai': 'asked AI to check an advert',
  'job.managers': 'chose the hiring managers of the advert',
  'application.interviewers': 'chose the interviewers of an applicant',
  'application.move': 'moved an applicant',
  'application.rejection_ai': 'asked AI for a draft of what to tell a rejected applicant',
  'application.note': 'added a note',
  'application.note_delete': 'deleted a note',
  'application.rate': 'rated an applicant',
  'application.export': 'downloaded the applicants as CSV',
  'interview.guide': 'changed the interview of an advert',
  'interview.invite': 'invited an applicant to an interview',
  'interview.invite_again': 'let an applicant take an interview again or continue it',
  'exercise.update': 'changed the coding exercise of an advert',
  'exercise.invite': 'sent an applicant the coding exercise',
  'exercise.invite_again': 'let an applicant do the coding exercise again or continue it',
  'case.update': 'changed the case of an advert',
  'case.documents': 'changed the documents of the case of an advert',
  'case.invite': 'sent an applicant the case',
  'case.invite_again': 'sent an applicant the case again or let them continue it',
  'case.way_answer': 'answered an applicant who would rather do something else than the case',
  'case.suggest': 'asked AI to suggest scores for the case of an applicant',
  'case.level': 'gave a level to a point of the case of an applicant',
  'case.level_remove': 'removed a level from the case of an applicant',
  'video.questions': 'changed the video questions of an advert',
  'video.ask': 'asked an applicant to answer questions on video or in writing',
  'video.ask_again': 'asked an applicant again to answer questions on video or in writing',
  'offer.draft': 'wrote an offer for an applicant',
  'offer.draft_delete': 'deleted the draft of an offer',
  'offer.send': 'sent an applicant an offer',
  'offer.withdraw': 'withdrew an offer',
  'offer.call_off': 'called off an accepted offer',
  'offer.template_save': 'saved a template for offers',
  'offer.template_delete': 'deleted a template for offers',
  'talk.offer': 'offered an applicant times for a talk',
  'talk.times': 'offered an applicant other times for a talk',
  'talk.time_withdraw': 'withdrew a time for a talk',
  'talk.update': 'changed the place or the people of a talk',
  'talk.cancel': 'cancelled a talk',
  'talent.view': 'opened a profile in the talent pool',
  'talent.ask': 'asked someone from the talent pool to talk',
  'talent.invite': 'invited someone from the talent pool to apply',
  'project.create': 'created the project',
  'project.update': 'edited the project',
  'project.copy': 'copied the project',
  'project.close': 'closed the project',
  'project.reopen': 'opened the project again',
  'project.delete': 'deleted the project',
  'project.offer': 'offered places in the project',
  'project.offer_next': 'offered places to the next on the waiting list',
  'project.reorder': 'changed the order of the waiting list',
  'project.take_out': 'took people out of the project',
  'work.engagement_start': 'started an engagement with a contractor',
  'work.engagement_update': 'changed an engagement',
  'work.engagement_rate': 'changed the rate of an engagement',
  'work.engagement_remove': 'removed an engagement without any time in it',
  'work.week_approve': 'approved the hours of a week',
  'work.week_return': 'sent the hours of a week back',
  'work.correction_ask': 'asked for a correction of an approved week',
  'work.invoice_issue': 'issued an invoice',
  'work.invoice_credit': 'took back an invoice with a credit note',
  'work.invoice_pay': 'went to pay an invoice',
  'work.invoice_outside': 'marked an invoice as paid outside this site',
  'work.invoice_outside_undo': 'marked an invoice as not paid after all',
  'work.billing_details': "changed the company's details on invoices",
  'interview.person_answer': 'answered an applicant who would rather talk to a person',
  'interview.score': 'asked the AI model to score an interview',
  'interview.score_correct': 'corrected a score of an interview',
  'interview.score_restore': 'took back a corrected score',
  'interview.release': 'let a candidate read how their interview was judged',
  'interview.look_again': 'answered a request to look at an interview again',
  'interview.kit': 'changed the interview kit of an advert',
  'interview.form_send': 'sent a form about a conversation with an applicant',
  'interview.form_read': 'chose to read the forms about an applicant without writing one',
  'interview.form_read_undo': 'chose to write a form about an applicant after all',
  'interview.form_export': 'downloaded the forms about an applicant',
  'referral.offer': 'set the referral reward of an advert',
  'referral.offer_remove': 'removed the referral reward of an advert',
  'referral.stayed': 'confirmed that a referred person is still there',
  'referral.left': 'said that a referred person did not stay',
  'referral.paid': 'marked a referral reward as paid',
  'company.update': 'edited the company profile',
  'company.llm_save': "set up the company's own AI model",
  'company.llm_remove': "removed the company's own AI model",
  'company.llm_test': "tested the company's own AI model",
  'company.plan_choose': 'went to pay for a plan',
  'company.plan_manage': "opened the provider's page about the plan",
  'company.api_token_create': 'made an API token',
  'company.api_token_revoke': 'revoked an API token',
  'company.webhook_create': 'added a webhook',
  'company.webhook_update': 'changed a webhook',
  'company.webhook_delete': 'deleted a webhook',
  'company.webhook_secret': 'made a new secret for a webhook',
  'company.webhook_on': 'switched a webhook on',
  'company.webhook_off': 'switched a webhook off',
  'company.webhook_send': 'sent something to a webhook by hand',
  'company.chat_add': 'connected a chat',
  'company.chat_change': 'changed a connected chat',
  'company.chat_on': 'switched messages to a chat on',
  'company.chat_off': 'switched messages to a chat off',
  'company.chat_test': 'sent a test to a chat',
  'company.chat_delete': 'disconnected a chat',
  'member.invite': 'invited someone',
  'member.invite_withdraw': 'withdrew an invitation',
  'member.join': 'joined the company',
  'member.remove': 'removed a member',
  'member.role': 'changed a role',
  'member.leave': 'left the company',
  'member.delete_account': 'deleted their account',
  'admin.job_hide': 'hid an advert',
  'admin.job_unhide': 'showed an advert again',
  'admin.company_suspend': 'suspended the company',
  'admin.company_restore': 'lifted the suspension',
  'admin.reports_dismiss': 'dismissed reports',
  'admin.interview_guide': 'changed a general interview',
  'admin.house_create': 'set up our own company',
  'admin.house_mail': 'chose which mail about our own adverts to get',
  'admin.llm_create': 'added an AI model',
  'admin.llm_update': 'changed an AI model',
  'admin.llm_delete': 'removed an AI model',
  'admin.llm_test': 'tested an AI model',
  'admin.llm_assign': 'chose which AI model does what',
  'admin.vectors_start': 'had the vectors for matching by meaning computed',
  'admin.vectors_stop': 'stopped computing vectors',
  'admin.vectors_delete': 'deleted the vectors for matching by meaning',
  'admin.skill_test_create': 'added a skill test',
  'admin.skill_test_update': 'changed a skill test',
  'admin.skill_question_add': 'added a question to a skill test',
  'admin.skill_question_update': 'edited a question of a skill test',
  'admin.skill_question_retire': 'retired a question of a skill test',
  'admin.skill_question_restore': 'brought back a question of a skill test',
  'admin.skill_question_import': 'imported questions for a skill test',
  'admin.background_retry': 'had failed background work tried again',
  'admin.invoice_release': 'released the money for an invoice',
  'admin.payout_retry': 'sent a payout to a contractor again',
  'admin.llm_budget': 'changed an AI budget',
} as const

export type AuditAction = keyof typeof AUDIT_ACTIONS

export function describeAction(action: string) {
  return (AUDIT_ACTIONS as Record<string, string>)[action] ?? action
}

/**
 * An admin moderates the board and also hires for the house company. The
 * name of the action says which of the two it was: everything done as an
 * admin starts with "admin.". Null for people who are not admins.
 */
export type AdminHat = 'moderation' | 'hiring'

export function adminHat(action: string, actorRole: string | null): AdminHat | null {
  if (actorRole !== 'admin') return null
  return action.startsWith('admin.') ? 'moderation' : 'hiring'
}

export const ADMIN_HATS: Record<AdminHat, string> = {
  moderation: 'as admin',
  hiring: 'for our own company',
}

/**
 * Meta values are short labels and ids. Long strings are cut, so a careless
 * caller cannot copy a cover letter into the log.
 */
export function cleanMeta(meta: Record<string, unknown>) {
  const out: Record<string, string | number | boolean | null> = {}
  for (const [key, value] of Object.entries(meta)) {
    if (value === null || typeof value === 'number' || typeof value === 'boolean') {
      out[key] = value
    } else if (typeof value === 'string') {
      out[key] = value.length > 200 ? `${value.slice(0, 199)}…` : value
    }
  }
  return out
}
