import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * Which instructions a model had, next to the name of the model. The text is
 * kept once per purpose; what was made with it has its fingerprint. Older
 * rows stay null, which reads "not recorded": nobody can know it any more.
 *
 * A question of an interview gets the model of its own, because the interview
 * only knows the last one that asked. A scorecard keeps the scores that a
 * later run replaced, without a word of the candidate.
 */
export default class extends BaseSchema {
  async up() {
    this.schema.createTable('llm_instructions', (table) => {
      table.string('purpose', 32).notNullable()
      table.string('fingerprint', 12).notNullable()
      table.text('text').notNullable()
      table.timestamp('first_used_at', { useTz: true }).notNullable()
      table.primary(['purpose', 'fingerprint'])
    })
    for (const name of ['llm_calls', 'interview_scorecards', 'score_checks']) {
      this.schema.alterTable(name, (table) => {
        table.string('instructions', 12).nullable()
      })
    }
    this.schema.alterTable('interview_messages', (table) => {
      table.string('connection_name', 80).nullable()
      table.string('model', 200).nullable()
      table.string('instructions', 12).nullable()
    })
    this.schema.alterTable('interview_scorecards', (table) => {
      table.jsonb('earlier').notNullable().defaultTo('[]')
    })
    this.schema.alterTable('application_rejections', (table) => {
      // Whether the text is the draft of a model to the letter.
      table.boolean('is_draft').nullable()
    })
  }

  async down() {
    this.schema.alterTable('application_rejections', (table) => {
      table.dropColumn('is_draft')
    })
    this.schema.alterTable('interview_scorecards', (table) => {
      table.dropColumn('earlier')
    })
    this.schema.alterTable('interview_messages', (table) => {
      table.dropColumns('connection_name', 'model', 'instructions')
    })
    for (const name of ['score_checks', 'interview_scorecards', 'llm_calls']) {
      this.schema.alterTable(name, (table) => {
        table.dropColumn('instructions')
      })
    }
    this.schema.dropTable('llm_instructions')
  }
}
