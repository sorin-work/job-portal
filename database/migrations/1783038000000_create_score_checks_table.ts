import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * One run of the invented interviews through the scoring model. Nothing in it
 * is about a real person.
 */
export default class extends BaseSchema {
  protected tableName = 'score_checks'

  async up() {
    this.schema.createTable(this.tableName, (table) => {
      table.increments('id')
      // Two runs can be compared when these four are the same.
      table.smallint('set_version').notNullable()
      table.string('prompt_hash', 64).notNullable()
      table.string('connection_name', 80).notNullable()
      table.string('model', 200).notNullable()
      // False: names were left in, to see what taking them out is good for.
      table.boolean('redacted').notNullable()
      table.smallint('transcripts').notNullable()
      // How many results a finished run has.
      table.integer('questions').notNullable()
      // Why it is not finished, in words for the admin.
      table.string('problem', 255).nullable()
      table.timestamp('finished_at', { useTz: true }).nullable()
      table.timestamp('created_at', { useTz: true }).notNullable()
      table.timestamp('updated_at', { useTz: true }).nullable()
    })
  }

  async down() {
    this.schema.dropTable(this.tableName)
  }
}
