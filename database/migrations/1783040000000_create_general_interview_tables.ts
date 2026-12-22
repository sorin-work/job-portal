import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * General interviews: the guides, when somebody tried last, and which
 * applications show one. The interviews themselves are in `interviews`.
 */
export default class extends BaseSchema {
  async up() {
    // Every change of the content is a new version; the newest one is used.
    this.schema.createTable('general_interview_guides', (table) => {
      table.increments('id')
      // One of GENERAL_FIELDS in app/domain/general_interview.ts.
      table.string('field', 24).notNullable()
      table.smallint('version').notNullable()
      // Only the one of the newest version means anything.
      table.boolean('enabled').notNullable()
      table.text('introduction').nullable()
      table.jsonb('topics').notNullable()
      table.smallint('minutes').notNullable()
      table.smallint('max_questions').notNullable()
      table
        .integer('created_by_id')
        .unsigned()
        .nullable()
        .references('users.id')
        .onDelete('SET NULL')
      table.timestamp('created_at', { useTz: true }).notNullable()
      table.unique(['field', 'version'])
    })

    // Outlives the interview, so that deleting one is no way around the wait.
    this.schema.createTable('general_interview_attempts', (table) => {
      table.integer('user_id').unsigned().notNullable().references('users.id').onDelete('CASCADE')
      table.string('field', 24).notNullable()
      table.timestamp('last_started_at', { useTz: true }).notNullable()
      table.primary(['user_id', 'field'])
    })

    // Names the field and not the interview: the team reads the latest one,
    // and there is nothing here that points to an earlier one.
    this.schema.createTable('application_general_interviews', (table) => {
      table
        .integer('application_id')
        .unsigned()
        .notNullable()
        .references('applications.id')
        .onDelete('CASCADE')
      table.string('field', 24).notNullable()
      table.timestamp('created_at', { useTz: true }).notNullable()
      table.primary(['application_id', 'field'])
    })
  }

  async down() {
    this.schema.dropTable('application_general_interviews')
    this.schema.dropTable('general_interview_attempts')
    this.schema.dropTable('general_interview_guides')
  }
}
