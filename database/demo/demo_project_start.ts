import { randomUUID } from 'node:crypto'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { DateTime } from 'luxon'
import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import ProjectAgreement from '#models/project_agreement'
import ProjectDocument from '#models/project_document'
import ProjectPerson from '#models/project_person'
import ProjectStep from '#models/project_step'
import ProjectStepMark from '#models/project_step_mark'
import SkillTest from '#models/skill_test'
import type User from '#models/user'
import { demoCvPdf } from '#database/demo/demo_data'
import { storageRoot } from '#services/cv_storage'
import { agreementOf } from '#services/start_answers'

/**
 * The list before the start of the demo project. The one who has a place is
 * half way, with a document that waits for the company. Whoever says yes to
 * the offer, as candidate@example.com can, gets the same list.
 */
export async function seedDemoProjectStart(by: User, client: TransactionClientContract) {
  const person = await ProjectPerson.query({ client })
    .where('status', 'placed')
    .preload('candidate')
    .preload('project', (project) => project.preload('company'))
    .firstOrFail()
  const { project, candidate } = person
  const test = await SkillTest.query({ client }).where('slug', 'postgresql').firstOrFail()
  const asked = {
    projectId: project.id,
    revision: 1,
    validFrom: 1,
    askedAt: DateTime.now(),
    createdById: by.id,
  }
  const [read, sign, , document] = await ProjectStep.createMany(
    [
      {
        ...asked,
        position: 1,
        kind: 'read',
        title: 'How we work together',
        body: 'We meet on Monday at ten and on Thursday at three, for half an hour each.\n\n- Questions go into the channel of the project, not into private messages.\n- Every change is read by one other person before it goes out.\n- If you are ill, a short word before nine is enough.',
      },
      {
        ...asked,
        position: 2,
        kind: 'sign',
        title: 'Confidentiality',
        body: 'You will see arrival times and cargo data of companies that compete with each other.\n\n## What you agree to\n\n- You tell nobody outside the project what is in the data.\n- You keep no copy after the project.\n- This goes on for two years after the last day of the project.',
      },
      {
        ...asked,
        position: 3,
        kind: 'test',
        title: 'PostgreSQL',
        body: 'Most of the work is queries over large tables.',
        skillTestId: test.id,
      },
      {
        ...asked,
        position: 4,
        kind: 'document',
        title: 'Proof of liability insurance',
        body: 'The page with the name of the insurer and the dates is enough. Please black out what it costs.',
      },
      {
        ...asked,
        position: 5,
        kind: 'todo',
        title: 'Account for the data warehouse',
        body: 'We make it for you and send you an email.',
        tickedBy: 'company',
      },
    ],
    { client }
  )

  const now = DateTime.now()
  await ProjectStepMark.create(
    { personId: person.id, stepId: read.id, kind: 'read', revision: 1 },
    { client }
  )
  const { text, hash } = agreementOf(sign, project, project.company, candidate)
  await ProjectAgreement.create(
    {
      companyId: project.companyId,
      projectId: project.id,
      stepId: sign.id,
      personId: person.id,
      revision: 1,
      record: text,
      recordHash: hash,
      signedName: candidate.fullName,
      signedAt: now.minus({ hours: 20 }),
    },
    { client }
  )
  const file = demoCvPdf([
    'Harbour Mutual',
    'Liability insurance, valid until the end of next year',
  ])
  const fileKey = `project-documents/${randomUUID()}.pdf`
  await mkdir(join(storageRoot(), 'project-documents'), { recursive: true })
  await writeFile(join(storageRoot(), fileKey), file)
  await ProjectDocument.create(
    {
      personId: person.id,
      stepId: document.id,
      status: 'waiting',
      name: 'insurance.pdf',
      type: 'pdf',
      size: file.length,
      fileKey,
    },
    { client }
  )
}
