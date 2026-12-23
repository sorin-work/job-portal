import type { HttpContext } from '@adonisjs/core/http'
import { errors as vineErrors } from '@vinejs/vine'
import LlmAssignment from '#models/llm_assignment'
import LlmConnection from '#models/llm_connection'
import {
  LLM_KINDS,
  LLM_PURPOSES,
  LLM_PURPOSE_KEYS,
  isAudioPurpose,
  kindServes,
  needsOwnModel,
  type LlmPurpose,
} from '#domain/llm'
import { pricesInDollars, pricesFrom } from '#domain/llm_usage'
import { audit } from '#services/audit'
import { testAudio } from '#services/llm/audio'
import { testEmbedding } from '#services/llm/embeddings'
import { llmAvailable, testConnection } from '#services/llm/index'
import { encryptKey, envConnection, toTarget } from '#services/llm/connections'
import type { LlmTarget } from '#services/llm/types'
import { vectorsOverview } from '#services/meaning/overview'
import { serializeConnection, serializeEnvConnection } from '#presenters/llm_presenter'
import { llmAssignmentsValidator, llmConnectionValidator } from '#validators/llm'

type Fields = Awaited<ReturnType<typeof llmConnectionValidator.validate>>

export default class AdminLlmController {
  async index({ inertia }: HttpContext) {
    const connections = await LlmConnection.query().orderBy('name')
    const assignments = await LlmAssignment.all()
    const fromEnv = envConnection()
    const available: Partial<Record<LlmPurpose, boolean>> = {}
    for (const purpose of LLM_PURPOSE_KEYS) available[purpose] = await llmAvailable(purpose)

    return inertia.render('admin/llm', {
      connections: connections.map(serializeConnection),
      environment: fromEnv ? serializeEnvConnection(fromEnv) : null,
      assignments: Object.fromEntries(
        assignments.map((row) => [
          row.purpose,
          row.connectionId === null ? 'env' : String(row.connectionId),
        ])
      ),
      available,
      vectors: await vectorsOverview(),
    })
  }

  async store(ctx: HttpContext) {
    const { response, session } = ctx
    const fields = await this.#validate(ctx, null)
    if (!fields) return
    const connection = await LlmConnection.create({
      ...this.#columns(fields),
      apiKey: fields.apiKey ? encryptKey(fields.apiKey) : null,
    })
    await audit(ctx, 'admin.llm_create', this.#entry(connection))

    // The first model is almost always meant for everything.
    const isFirst =
      connection.enabled && !envConnection() && !(await LlmAssignment.findBy('purpose', 'default'))
    if (isFirst) {
      await LlmAssignment.create({ purpose: 'default', connectionId: connection.id })
      await audit(ctx, 'admin.llm_assign', { meta: { default: connection.name } })
    }
    session.flash(
      'success',
      isFirst
        ? `${connection.name} is added and does everything but speech and matching by meaning for now. Try "Say hello" next.`
        : `${connection.name} is added. Choose below what it is used for.`
    )
    return response.redirect().toPath('/admin/llm')
  }

  async update(ctx: HttpContext) {
    const { params, response, session } = ctx
    const connection = await LlmConnection.findOrFail(params.id)
    const fields = await this.#validate(ctx, connection)
    if (!fields) return
    connection.merge(this.#columns(fields))
    if (fields.apiKey) connection.apiKey = encryptKey(fields.apiKey)
    else if (fields.removeKey) connection.apiKey = null
    await connection.save()
    await audit(ctx, 'admin.llm_update', this.#entry(connection))
    session.flash('success', `${connection.name} is saved.`)
    return response.redirect().toPath('/admin/llm')
  }

  async destroy(ctx: HttpContext) {
    const { params, response, session } = ctx
    const connection = await LlmConnection.findOrFail(params.id)
    const uses = await LlmAssignment.query().where('connection_id', connection.id)
    if (uses.length > 0) {
      const names = uses.map((row) => LLM_PURPOSES[row.purpose]).join(', ')
      session.flash('error', `${connection.name} is still used for: ${names}. Change that first.`)
      return response.redirect().toPath('/admin/llm')
    }
    await connection.delete()
    await audit(ctx, 'admin.llm_delete', this.#entry(connection))
    session.flash('success', `${connection.name} is removed.`)
    return response.redirect().toPath('/admin/llm')
  }

  async test(ctx: HttpContext) {
    const { params, response, session } = ctx
    if (params.id === 'env') {
      const fromEnv = envConnection()
      if (!fromEnv) return response.notFound()
      if (fromEnv.problem) session.flash('error', fromEnv.problem)
      else await this.#sayHello(ctx, fromEnv.target)
    } else {
      const connection = await LlmConnection.findOrFail(params.id)
      if (connection.apiKey && toTarget(connection).apiKey === null) {
        session.flash('error', 'The saved key cannot be read, APP_KEY has changed. Enter it again.')
      } else await this.#sayHello(ctx, toTarget(connection))
    }
    return response.redirect().toPath('/admin/llm')
  }

  async assign(ctx: HttpContext) {
    const { request, response, session } = ctx
    const choices = await request.validateUsing(llmAssignmentsValidator)
    const connections = await LlmConnection.all()
    const names = new Map(connections.map((row) => [String(row.id), row.name]))
    const kinds = new Map<string, LlmTarget['kind']>(
      connections.map((row) => [String(row.id), row.kind])
    )
    const fromEnv = envConnection()
    if (fromEnv) names.set('env', 'Environment')

    const chosen: Partial<Record<LlmPurpose, string>> = {}
    for (const purpose of LLM_PURPOSE_KEYS) {
      const choice = choices[purpose]
      if (!choice) continue
      if (!names.has(choice)) {
        session.flashErrors({ [purpose]: 'This model does not exist any more.' })
        return response.redirect().toPath('/admin/llm')
      }
      const kind = choice === 'env' ? fromEnv!.target.kind : kinds.get(choice)!
      // The LLM_* variables name one model, and that one is for chat.
      const chatOnly = choice === 'env' && kind !== 'fake' && needsOwnModel(purpose)
      if (chatOnly || !kindServes(kind, purpose)) {
        session.flashErrors({ [purpose]: `${names.get(choice)} cannot do this. Choose another.` })
        return response.redirect().toPath('/admin/llm')
      }
      chosen[purpose] = choice
    }

    await LlmAssignment.transaction(async (trx) => {
      await LlmAssignment.query({ client: trx }).delete()
      await LlmAssignment.createMany(
        Object.entries(chosen).map(([purpose, choice]) => ({
          purpose: purpose as LlmPurpose,
          connectionId: choice === 'env' ? null : Number(choice),
        })),
        { client: trx }
      )
    })
    await audit(ctx, 'admin.llm_assign', {
      meta: Object.fromEntries(
        Object.entries(chosen).map(([purpose, choice]) => [purpose, names.get(choice)])
      ),
    })
    session.flash('success', 'Saved.')
    return response.redirect().toPath('/admin/llm')
  }

  /** A model that only listens, speaks or measures texts is asked for that instead. */
  async #sayHello(ctx: HttpContext, target: LlmTarget) {
    const uses =
      target.id === 'env' ? [] : await LlmAssignment.query().where('connection_id', target.id)
    const special = uses.map((row) => row.purpose).filter(needsOwnModel)
    const { ok, text, durationMs } = await testConnection(
      target,
      {},
      special.length > 0 && special.length === uses.length
        ? async () => {
            const said = []
            for (const purpose of special) {
              said.push(
                isAudioPurpose(purpose)
                  ? await testAudio(target, purpose)
                  : await testEmbedding(target)
              )
            }
            return said.join(' ')
          }
        : undefined
    )
    await audit(ctx, 'admin.llm_test', {
      subject:
        typeof target.id === 'number' ? { type: 'llm_connection', id: target.id } : undefined,
      meta: { name: target.name, ok },
    })
    if (ok) {
      const seconds = (durationMs / 1000).toFixed(1)
      ctx.session.flash('success', `${target.name} answered in ${seconds} s: ${text}`)
    } else {
      ctx.session.flash('error', `${target.name} did not answer. ${text}`)
    }
  }

  /**
   * The checked form, or null after sending the admin back to it. Done by
   * hand because the default puts the whole form into the session, and with
   * it the key.
   */
  async #validate(ctx: HttpContext, current: LlmConnection | null): Promise<Fields | null> {
    try {
      const fields = await ctx.request.validateUsing(llmConnectionValidator)
      const problem = await this.#conflict(fields, current)
      if (problem) throw new vineErrors.E_VALIDATION_ERROR([problem])
      return fields
    } catch (error) {
      if (!(error instanceof vineErrors.E_VALIDATION_ERROR)) throw error
      ctx.session.flashValidationErrors(error)
      ctx.session.flashExcept(['_csrf', 'apiKey'])
      ctx.response.redirect().toPath('/admin/llm')
      return null
    }
  }

  async #conflict(fields: Fields, current: LlmConnection | null) {
    const twin = await LlmConnection.query()
      .whereILike('name', fields.name.replace(/[\\%_]/g, '\\$&'))
      .if(current, (query) => query.whereNot('id', current!.id))
      .first()
    if (twin) return { field: 'name', rule: 'unique', message: 'This name is taken.' }

    const uses = current ? await LlmAssignment.query().where('connection_id', current.id) : []
    const lost = uses.find((row) => !kindServes(fields.kind, row.purpose))
    if (lost) {
      return {
        field: 'kind',
        rule: 'in_use',
        message: `This one is used for "${LLM_PURPOSES[lost.purpose]}", which the format ${LLM_KINDS[fields.kind]} cannot do.`,
      }
    }

    // Otherwise a changed address is a way to have the saved key sent there.
    const moved =
      current?.apiKey && new URL(current.baseUrl).origin !== new URL(fields.baseUrl).origin
    if (moved && !fields.apiKey && !fields.removeKey) {
      return {
        field: 'apiKey',
        rule: 'moved',
        message: 'The address leads to another server. Enter its key, or remove the saved one.',
      }
    }
    return null
  }

  #columns(fields: Fields) {
    const { apiKey, removeKey, enabled, inputPrice, outputPrice, ...columns } = fields
    return {
      ...columns,
      ...pricesFrom(fields),
      voice: columns.voice ?? null,
      enabled: enabled ?? false,
    }
  }

  #entry(connection: LlmConnection) {
    return {
      subject: { type: 'llm_connection', id: connection.id },
      meta: {
        name: connection.name,
        server: new URL(connection.baseUrl).host,
        model: connection.model,
        enabled: connection.enabled,
        ...pricesInDollars(connection),
      },
    }
  }
}
