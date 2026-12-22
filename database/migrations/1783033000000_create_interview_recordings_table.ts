import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * Spoken answers while they turn into written ones. A row lives until its
 * question is answered; after that only those stay whose sound the candidate
 * agreed to keep. The sound is a file under STORAGE_PATH, `file_key` is null
 * once it is deleted.
 */
export default class extends BaseSchema {
  protected tableName = 'interview_recordings'

  async up() {
    this.schema.createTable(this.tableName, (table) => {
      table.increments('id')
      table
        .integer('interview_id')
        .unsigned()
        .notNullable()
        .references('interviews.id')
        .onDelete('CASCADE')
      // Of the question in interview_messages.
      table.integer('position').notNullable()

      table.string('file_key', 80).nullable().unique()
      table.string('container', 8).notNullable()
      table.integer('size').notNullable()
      table.integer('seconds').notNullable()
      // The candidate agreed that the sound stays and the team may hear it.
      table.boolean('keep').notNullable().defaultTo(false)

      // For the candidate only, and only until the answer is sent. The team
      // must not be able to see what was corrected.
      table.text('transcript').nullable()
      table.timestamp('transcribed_at', { useTz: true }).nullable()
      table.smallint('tries').notNullable().defaultTo(0)
      table.string('problem', 255).nullable()
      // Who is asking the model right now; see turn_token on interviews.
      table.uuid('run_token').nullable()
      table.timestamp('run_alive_at', { useTz: true }).nullable()

      table.timestamp('created_at', { useTz: true }).notNullable()
      table.timestamp('updated_at', { useTz: true }).nullable()

      table.index(['interview_id', 'position'])
    })
  }

  async down() {
    this.schema.dropTable(this.tableName)
  }
}
