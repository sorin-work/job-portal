import { DateTime } from 'luxon'
import Engagement from '#models/engagement'
import type Project from '#models/project'
import ProjectAgreement from '#models/project_agreement'
import ProjectPerson from '#models/project_person'
import type ProjectStep from '#models/project_step'
import SkillTestAttempt from '#models/skill_test_attempt'
import type User from '#models/user'
import { formatCalendarDate } from '#domain/availability'
import { renderMarkdown } from '#domain/markdown'
import { DOCUMENT_TYPES, fits, formatSize, isText, type StartFilter } from '#domain/project_start'
import { nextStart } from '#domain/skill_tests'
import { agreementOf, readAgreement } from '#services/start_answers'
import {
  onHold,
  placedIn,
  progressFor,
  progressOf,
  stepsOf,
  type OneProgress,
} from '#services/start_progress'
import { attemptsOf, facts, offeredTests } from '#services/skill_test_service'

/** The list before the start of a project: for the team, and for each person. */

const ON_A_PAGE = 50

/** The test a company asks for, by name, and whether it can be taken at all. */
async function offeredAmong(steps: ProjectStep[]) {
  const ids = steps.flatMap((step) => step.skillTestId ?? [])
  if (!ids.length) return new Set<number>()
  const offered = await offeredTests().whereIn('id', ids)
  return new Set(offered.map((test) => test.id))
}

function stepLine(step: ProjectStep) {
  const { id, kind, title, tickedBy } = step
  return { id, kind, title, tickedBy, test: step.skillTest?.name ?? null }
}

function documentLine({ documents }: OneProgress, stepId: number) {
  const document = documents.get(stepId)
  if (!document) return null
  return {
    id: document.id,
    status: document.status,
    name: document.name,
    about: `${DOCUMENT_TYPES[document.type].label}, ${formatSize(document.size)}`,
    at: document.createdAt.toISO()!,
    checkedAt: document.checkedAt?.toISO() ?? null,
    reason: document.reason,
    /** Whether the file is still there. */
    file: document.fileKey !== null,
  }
}

/* ------------------------------------------------------------- for the team */

/** What the company got from them, as on the page of the project. */
const nameOf = (person: ProjectPerson) =>
  person.application?.candidateName ?? person.contactRequest?.sharedName ?? 'Somebody'

async function everybodyIn(project: Project) {
  const people = await placedIn([project.id]).preload('application').preload('contactRequest')
  const all = await progressOf(people)
  return people.map((person) => ({ person, one: all.get(person.id)! }))
}

/** The card on the page of the project. */
export async function startSummary(project: Project) {
  const steps = await stepsOf([project.id])
  const everybody = steps.length ? await everybodyIn(project) : []
  return {
    steps: steps.length,
    placed: everybody.length,
    ready: everybody.filter(({ one }) => one.ready).length,
    waiting: everybody.filter(({ one }) => one.waitsForCompany).length,
  }
}

/** How work starts for somebody: an engagement hangs on an application in the stage "hired". */
async function workOf(people: ProjectPerson[]) {
  const ids = people.flatMap((person) => person.applicationId ?? [])
  const today = DateTime.utc().toISODate()
  const running = await Engagement.query()
    .whereIn('application_id', ids)
    .where((q) => q.whereNull('ends_on').orWhere('ends_on', '>=', today))
    .orderBy('starts_on')
    .orderBy('id')
  const byApplication = new Map(running.map((engagement) => [engagement.applicationId, engagement]))
  return (person: ProjectPerson) => {
    const { application } = person
    const engagement = application && byApplication.get(application.id)
    if (engagement) {
      return { type: 'started' as const, id: engagement.id, startsOn: engagement.startsOn }
    }
    if (!application) return { type: 'no_application' as const }
    const { id } = application
    return {
      type: application.status === 'hired' ? ('start' as const) : ('not_hired' as const),
      id,
    }
  }
}

/** Everybody with a place and every step, and the list itself. */
export async function startPage(project: Project, filter: StartFilter, page: number) {
  const steps = await stepsOf([project.id])
  const everybody = await everybodyIn(project)
  const count = (one: StartFilter) =>
    everybody.filter(({ one: progress }) => fits(one, progress)).length
  const starts = (person: ProjectPerson) => person.startsOn ?? project.startsOn
  const found = everybody
    .filter(({ one }) => fits(filter, one))
    .sort((a, b) => starts(a.person).localeCompare(starts(b.person)) || a.person.id - b.person.id)
  const lastPage = Math.max(1, Math.ceil(found.length / ON_A_PAGE))
  const currentPage = Math.min(page, lastPage)
  const shown = found.slice((currentPage - 1) * ON_A_PAGE, currentPage * ON_A_PAGE)
  const work = await workOf(shown.map(({ person }) => person))
  const offered = await offeredAmong(steps)
  const signed = await ProjectAgreement.query().where('project_id', project.id).count('* as total')
  return {
    project: { id: project.id, title: project.title, state: project.state },
    steps: steps.map((step) => ({
      ...stepLine(step),
      /** Nobody can take it at the moment, so nobody can get through this list. */
      testGone: step.skillTestId !== null && !offered.has(step.skillTestId),
    })),
    filter,
    counts: {
      all: count('all'),
      waiting: count('waiting'),
      open: count('open'),
      ready: count('ready'),
    },
    people: shown.map(({ person, one }) => ({
      id: person.id,
      name: nameOf(person),
      startsOn: starts(person),
      states: one.states,
      ready: one.ready,
      work: work(person),
    })),
    signed: Number(signed[0].$extras.total),
    meta: { currentPage, lastPage },
  }
}

/** One person and everything on their list. */
export async function startOfPerson(project: Project, personId: unknown, viewer: User) {
  const person = await ProjectPerson.query()
    .where({ project_id: project.id, id: Number(personId) || 0, status: 'placed' })
    .preload('application')
    .preload('contactRequest')
    .firstOrFail()
  const one = await progressFor(person)
  const agreements = await ProjectAgreement.query().where('person_id', person.id).orderBy('id')
  const work = await workOf([person])
  return {
    project: { id: project.id, title: project.title, state: project.state },
    person: {
      id: person.id,
      name: nameOf(person),
      startsOn: person.startsOn ?? project.startsOn,
      application: person.application?.id ?? null,
      ready: one.ready,
      isMe: person.candidateId === viewer.id,
      work: work(person),
    },
    steps: one.steps.map((step, index) => ({
      ...stepLine(step),
      state: one.states[index],
      document: documentLine(one, step.id),
      agreements: agreements
        .filter((agreement) => agreement.stepId === step.id)
        .map((agreement) => agreementLine(agreement)),
    })),
  }
}

function agreementLine(agreement: ProjectAgreement) {
  const { title, version } = readAgreement(agreement)
  return { id: agreement.id, title, version, signedAt: agreement.signedAt.toISO()! }
}

/** Everything that was signed for a project, also by those who are gone. */
export async function agreementsPage(project: Project, page: number) {
  const result = await ProjectAgreement.query()
    .where('project_id', project.id)
    .preload('person')
    .orderBy('id', 'desc')
    .paginate(page, ON_A_PAGE)
  return {
    project: { id: project.id, title: project.title },
    agreements: result.all().map((agreement) => ({
      ...agreementLine(agreement),
      // As it stands in the text they signed.
      person: readAgreement(agreement).person,
      where: agreement.accountDeletedAt
        ? ('deleted' as const)
        : agreement.person?.status === 'placed'
          ? ('placed' as const)
          : ('gone' as const),
      onList: agreement.stepId !== null,
    })),
    meta: { currentPage: result.currentPage, lastPage: result.lastPage },
  }
}

/** On paper, the same page for both sides, from the record and not from today's names. */
export function printedAgreement(agreement: ProjectAgreement, back: string) {
  const { version, company, client, project, person, title, html, statement } =
    readAgreement(agreement)
  return {
    back,
    document: { version, company, client, project, person, title, html, statement },
    agreement: {
      id: agreement.id,
      signedName: agreement.signedName,
      signedAt: agreement.signedAt.toISO()!,
      hash: agreement.recordHash,
    },
  }
}

/** The form of a step: what it is now, and which tests there are to choose. */
export async function stepForm(project: Project, step: ProjectStep | null) {
  const steps = await stepsOf([project.id])
  const everybody = await everybodyIn(project)
  const index = steps.findIndex((other) => other.id === step?.id)
  const taken = new Set(steps.map((other) => other.skillTestId))
  const tests = step ? [] : await offeredTests().orderByRaw('lower(name)')
  return {
    project: { id: project.id, title: project.title },
    step: step && {
      ...stepLine(step),
      body: step.body ?? '',
      revision: step.revision,
      html: isText(step.kind) ? renderMarkdown(step.body!) : null,
    },
    /** Who is through with everything, or with this text. */
    ready: step ? 0 : everybody.filter(({ one }) => one.ready).length,
    through:
      step && isText(step.kind)
        ? everybody.filter(({ one }) => one.states[index] === 'done').length
        : 0,
    tests: tests
      .filter((test) => !taken.has(test.id))
      .map(({ id, name, minutes, questionCount }) => ({ id, name, minutes, questionCount })),
  }
}

/**
 * On the form that starts an engagement, for whoever may see projects: what is
 * open on the lists of this applicant. It warns and forbids nothing.
 */
export async function openBeforeStart(applicationId: number) {
  const people = await ProjectPerson.query()
    .where({ application_id: applicationId, status: 'placed' })
    .preload('project')
    .orderBy('id')
  const all = await progressOf(people)
  return people
    .map((person) => ({ person, one: all.get(person.id)! }))
    .filter(({ person, one }) => one.steps.length && !one.ready && person.project.state !== 'over')
    .map(({ person, one }) => ({
      projectId: person.projectId,
      personId: person.id,
      title: person.project.title,
      open: one.steps
        .filter((_, index) => !['done', 'waived'].includes(one.states[index]))
        .map((step) => step.title),
    }))
}

/* ----------------------------------------------------------- for the person */

/** How the tests of the list are for the person. Only they see this. */
async function testsOf(user: User, steps: ProjectStep[]) {
  const ids = steps.flatMap((step) => step.skillTestId ?? [])
  if (!ids.length) return () => null
  const offered = await offeredAmong(steps)
  const attempts: SkillTestAttempt[] = await attemptsOf(user.id)
  const now = new Date()
  return (id: number | null) => {
    if (id === null) return null
    const mine = attempts.filter((attempt) => attempt.skillTestId === id)
    return {
      id,
      offered: offered.has(id),
      running: mine.some(({ status }) => status === 'running'),
      passed: mine.some(({ validUntil }) => validUntil !== null && validUntil.toJSDate() > now),
      startFrom: nextStart(mine.map(facts), now)?.toISOString() ?? null,
    }
  }
}

/** On the page of their place. Null when there is neither a list nor anything signed. */
export async function startForPerson(person: ProjectPerson, user: User) {
  const agreements = await ProjectAgreement.query()
    .where('person_id', person.id)
    .orderBy('id', 'desc')
  const one = person.status === 'placed' ? await progressFor(person) : null
  if (!one?.steps.length && !agreements.length) return null
  const testOf = await testsOf(user, one?.steps ?? [])
  return {
    placeId: person.id,
    company: person.project.company.name,
    list: one?.steps.length
      ? {
          ready: one.ready,
          settled: one.settled,
          waitsForCompany: one.waitsForCompany && !one.withPerson.length,
          onHold: await onHold(person.project),
          steps: one.steps.map((step, index) => ({
            ...stepLine(step),
            state: one.states[index],
            // Texts have a page of their own.
            note: isText(step.kind) ? null : step.body,
            myTest: testOf(step.skillTestId),
          })),
        }
      : null,
    signed: agreements.map((agreement) => agreementLine(agreement)),
  }
}

/** The page of one step: a text to read or sign, or a document to hand in. */
export async function stepForPerson(person: ProjectPerson, stepId: number, user: User) {
  const one = await progressFor(person)
  const index = one.steps.findIndex((step) => step.id === stepId)
  const step = one.steps[index]
  if (person.status !== 'placed' || !step) return null
  const { project } = person
  const signed =
    step.kind === 'sign'
      ? await ProjectAgreement.query()
          .where({ person_id: person.id, step_id: step.id })
          .orderBy('id', 'desc')
          .first()
      : null
  const document = step.kind === 'sign' ? agreementOf(step, project, project.company, user) : null
  return {
    place: {
      id: person.id,
      title: project.title,
      company: project.company.name,
      endsOn: project.endsOn && formatCalendarDate(project.endsOn),
    },
    step: {
      ...stepLine(step),
      state: one.states[index],
      revision: step.revision,
      note: isText(step.kind) ? null : step.body,
      html: step.kind === 'read' ? renderMarkdown(step.body!) : null,
    },
    onHold: await onHold(project),
    /** What is signed, to the letter. */
    agreement: document && { ...document.record, hash: document.hash },
    signed: signed && agreementLine(signed),
    document: documentLine(one, step.id),
    emailConfirmed: user.isVerified,
  }
}
