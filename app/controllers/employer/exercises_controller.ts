import type { HttpContext } from '@adonisjs/core/http'
import Job from '#models/job'
import CodingExercise from '#models/coding_exercise'
import { findApplication } from '#controllers/employer/applicants_controller'
import { exerciseReport } from '#presenters/exercise_presenter'
import { audit } from '#services/audit'
import { codeRunner } from '#services/code_runner/registry'
import { RunnerUnavailable } from '#services/code_runner/runner'
import { ExerciseRefused, invite, runTests } from '#services/exercise_service'
import {
  CODE_MAX,
  DEFAULT_EXERCISE,
  EXERCISE_TEXT_MAX,
  TEST_TEXT_MAX,
  cleanText,
} from '#domain/coding'
import { renderMarkdown } from '#domain/markdown'
import { codingExerciseValidator, submittedCodeValidator } from '#validators/coding'

type TestInput = { name?: string | null; input?: string | null; expected?: string | null }

/**
 * The employer's side of the coding exercises: the exercise of an advert, a
 * trial of it, sending it to an applicant and reading what came back.
 */
export default class ExercisesController {
  async edit({ inertia, params, company }: HttpContext) {
    const job = await this.#findJob(company.id, params.id)
    const exercise = await CodingExercise.findBy('jobId', job.id)
    return inertia.render('employer/jobs/exercise', {
      job: { id: job.id, title: job.title },
      saved: exercise !== null,
      available: codeRunner() !== null,
      exercise: { ...(exercise?.copy() ?? DEFAULT_EXERCISE), enabled: exercise?.enabled ?? false },
    })
  }

  async update(ctx: HttpContext) {
    const { request, response, params, company, session } = ctx
    const job = await this.#findJob(company.id, params.id)
    // Checked by hand: the default puts the whole form into the session,
    // which is a cookie and too small for it. The page keeps what was typed.
    const [error, data] = await codingExerciseValidator.tryValidate(request.all())
    if (error) {
      session.flashErrors(
        Object.fromEntries(
          (error.messages as Array<{ field: string; message: string }>).map((m) => [
            m.field,
            m.message,
          ])
        )
      )
      return response.redirect().toPath(`/employer/jobs/${job.id}/exercise`)
    }

    const clean = (tests: TestInput[]) =>
      tests.map(({ name, input, expected }) => ({
        name: name ? cleanText(name, TEST_TEXT_MAX) : null,
        input: cleanText(input ?? '', TEST_TEXT_MAX),
        expected: cleanText(expected ?? '', TEST_TEXT_MAX),
      }))
    const exercise = await CodingExercise.updateOrCreate(
      { jobId: job.id },
      {
        enabled: data.enabled ?? false,
        text: cleanText(data.text, EXERCISE_TEXT_MAX),
        languages: data.languages,
        starters: Object.fromEntries(
          data.languages.map((language) => [
            language,
            cleanText(data.starters?.[language] ?? '', CODE_MAX),
          ])
        ),
        visibleTests: clean(data.visibleTests),
        hiddenTests: clean(data.hiddenTests ?? []),
        minutes: data.minutes,
      }
    )
    await audit(ctx, 'exercise.update', {
      companyId: company.id,
      subject: { type: 'job', id: job.id },
      meta: { title: job.title, enabled: exercise.enabled },
    })
    session.flash(
      'success',
      exercise.enabled
        ? 'Exercise saved. Whoever has started keeps the one they started with.'
        : 'Exercise saved. It is switched off, so it cannot be sent to anyone.'
    )
    return response.redirect().toPath(`/employer/jobs/${job.id}/exercise`)
  }

  async trial({ inertia, params, company, response, session }: HttpContext) {
    const job = await this.#findJob(company.id, params.id)
    const exercise = await CodingExercise.findBy('jobId', job.id)
    if (!exercise || !codeRunner()) {
      session.flash(
        'error',
        exercise ? 'A trial needs a code runner, and none is set up.' : 'Save the exercise first.'
      )
      return response.redirect().toPath(`/employer/jobs/${job.id}/exercise`)
    }
    return inertia.render('employer/jobs/exercise_trial', {
      job: { id: job.id, title: job.title },
      exercise: {
        html: renderMarkdown(exercise.text),
        languages: exercise.languages,
        starters: exercise.starters,
        visibleTests: exercise.visibleTests,
        hiddenTests: exercise.hiddenTests,
      },
    })
  }

  /** All tests with the team's own code. Nothing of it is stored. */
  async trialRun({ request, params, company, response }: HttpContext) {
    const job = await this.#findJob(company.id, params.id)
    const exercise = await CodingExercise.findByOrFail('jobId', job.id)
    const { language, code } = await request.validateUsing(submittedCodeValidator)
    try {
      return await runTests(
        exercise.copy(),
        { language, code: cleanText(code ?? '', CODE_MAX) },
        { hidden: true }
      )
    } catch (error) {
      if (!(error instanceof RunnerUnavailable)) throw error
      return response
        .status(503)
        .send({ error: 'The code runner does not answer. Try again in a moment.' })
    }
  }

  async invite(ctx: HttpContext) {
    const { params, response, company, auth, session } = ctx
    const application = await findApplication(company.id, params.id)
    try {
      const { again } = await invite(application, auth.user!)
      await audit(ctx, again ? 'exercise.invite_again' : 'exercise.invite', {
        companyId: company.id,
        subject: { type: 'application', id: application.id },
        meta: { job: application.jobId },
      })
      session.flash('success', `${application.candidateName} gets the exercise by email.`)
    } catch (error) {
      if (!(error instanceof ExerciseRefused)) throw error
      session.flash('error', error.message)
    }
    return response.redirect().toPath(`/employer/applications/${application.id}`)
  }

  async show({ inertia, params, request, company }: HttpContext) {
    const application = await findApplication(company.id, params.id)
    return inertia.render('employer/applicants/exercise', {
      application: { id: application.id, name: application.candidateName },
      job: { id: application.job.id, title: application.job.title },
      exercise: await exerciseReport(application, Number(request.input('run')) || null),
    })
  }

  async #findJob(companyId: number, id: unknown) {
    return Job.query()
      .where('company_id', companyId)
      .where('id', Number(id) || 0)
      .firstOrFail()
  }
}
