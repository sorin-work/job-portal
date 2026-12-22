import type { HttpContext } from '@adonisjs/core/http'
import { readFile } from 'node:fs/promises'
import SkillTest from '#models/skill_test'
import type { AuditAction } from '#domain/audit'
import { parseQuestionFile } from '#domain/skill_test_file'
import { serializeBankQuestion, serializeBankTest } from '#presenters/skill_test_presenter'
import { audit } from '#services/audit'
import {
  SkillBankRefused,
  addQuestions,
  createTest,
  setRetired,
  updateQuestion,
  updateTest,
} from '#services/skill_bank_service'
import { skillQuestionValidator, skillTestValidator } from '#validators/skill_test'

/** How many mistakes in a file are listed at once: they travel in a cookie. */
const PROBLEMS_SHOWN = 5

/** The question banks. Results of candidates are not here, not even counts. */
export default class SkillTestsController {
  async index({ inertia }: HttpContext) {
    const tests = await SkillTest.query().preload('questions').orderByRaw('lower(name)')
    return inertia.render('admin/skill_tests', { tests: tests.map(serializeBankTest) })
  }

  async show({ inertia, params }: HttpContext) {
    const test = await SkillTest.query().where('id', params.id).preload('questions').firstOrFail()
    return inertia.render('admin/skill_test', {
      test: serializeBankTest(test),
      questions: test.questions.map(serializeBankQuestion),
    })
  }

  async store(ctx: HttpContext) {
    const { enabled, ...data } = await ctx.request.validateUsing(skillTestValidator)
    let path = '/admin/skill-tests'
    await refusable(ctx, async () => {
      const test = await createTest({ ...data, enabled: enabled ?? false })
      path = `/admin/skill-tests/${test.id}`
      await record(ctx, 'admin.skill_test_create', test)
      ctx.session.flash('success', `The test for ${test.name} is added. Now it needs questions.`)
    })
    return ctx.response.redirect().toPath(path)
  }

  async update(ctx: HttpContext) {
    const { enabled, ...data } = await ctx.request.validateUsing(skillTestValidator)
    return this.#change(ctx, 'admin.skill_test_update', 'Saved.', (test) =>
      updateTest(test, { ...data, enabled: enabled ?? false })
    )
  }

  async addQuestion(ctx: HttpContext) {
    return this.#change(ctx, 'admin.skill_question_add', 'Question added.', async (test) => {
      const added = await addQuestions(test.id, [await readQuestion(ctx)])
      if (!added) throw new SkillBankRefused('prompt', 'The test has this question already.')
    })
  }

  async updateQuestion(ctx: HttpContext) {
    return this.#change(ctx, 'admin.skill_question_update', 'Question saved.', async (test) =>
      updateQuestion(test.id, Number(ctx.params.questionId), await readQuestion(ctx))
    )
  }

  async retire(ctx: HttpContext) {
    return this.#change(
      ctx,
      'admin.skill_question_retire',
      'Retired. Nobody gets this question any more.',
      (test) => setRetired(test.id, Number(ctx.params.questionId), true)
    )
  }

  async restore(ctx: HttpContext) {
    return this.#change(
      ctx,
      'admin.skill_question_restore',
      'The question is back in the test.',
      (test) => setRetired(test.id, Number(ctx.params.questionId), false)
    )
  }

  /** All of a file or nothing, with the lines that need a look. */
  async import(ctx: HttpContext) {
    const { request, params, response, session } = ctx
    const test = await SkillTest.findOrFail(params.id)
    await refusable(ctx, async () => {
      const file = request.file('file', { size: '500kb', extnames: ['txt', 'md'] })
      if (!file) throw new SkillBankRefused('file', 'Choose a file.')
      if (!file.isValid) throw new SkillBankRefused('file', file.errors[0].message)
      const { questions, problems } = parseQuestionFile(await readFile(file.tmpPath!, 'utf8'))
      if (problems.length) {
        const more = problems.length - PROBLEMS_SHOWN
        const lines = problems
          .slice(0, PROBLEMS_SHOWN)
          .map(({ line, message }) => `Line ${line}: ${message}`)
        if (more > 0) lines.push(`And ${more} more.`)
        throw new SkillBankRefused('file', `Nothing was imported.\n${lines.join('\n')}`)
      }
      const added = await addQuestions(test.id, questions)
      const known = questions.length - added
      await record(ctx, 'admin.skill_question_import', test, { added })
      session.flash(
        'success',
        `${added} questions imported.${known ? ` ${known} were in the test already and stay as they are.` : ''}`
      )
    })
    return response.redirect().toPath(`/admin/skill-tests/${test.id}`)
  }

  async #change(
    ctx: HttpContext,
    action: AuditAction,
    message: string,
    work: (test: SkillTest) => Promise<unknown>
  ) {
    const { params, response, session } = ctx
    const test = await SkillTest.findOrFail(params.id)
    await refusable(ctx, async () => {
      await work(test)
      const { questionId } = params
      await record(ctx, action, test, questionId ? { question: Number(questionId) } : {})
      session.flash('success', message)
    })
    return response.redirect().toPath(`/admin/skill-tests/${test.id}`)
  }
}

/**
 * Checked by hand: the default puts the whole form into the session, which is
 * a cookie and too small for it. The page keeps what was typed.
 */
async function readQuestion({ request }: HttpContext) {
  const [error, data] = await skillQuestionValidator.tryValidate(request.all())
  if (error) throw new SkillBankRefused('prompt', error.messages[0].message)
  return data
}

async function refusable({ session }: HttpContext, work: () => Promise<unknown>) {
  try {
    await work()
  } catch (error) {
    if (!(error instanceof SkillBankRefused)) throw error
    session.flashErrors({ [error.field]: error.message })
  }
}

function record(
  ctx: HttpContext,
  action: AuditAction,
  test: SkillTest,
  meta: Record<string, unknown> = {}
) {
  return audit(ctx, action, {
    subject: { type: 'skill_test', id: test.id },
    meta: { name: test.name, enabled: test.enabled, ...meta },
  })
}
