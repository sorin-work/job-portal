import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * Questions and answers in turns. The unique position is the last guard
 * against two questions or two answers at the same place.
 */
export default class extends BaseSchema {
  protected tableName = 'interview_messages'

  async up() {
    this.schema.createTable(this.tableName, (table) => {
      table.increments('id')
      table
        .integer('interview_id')
        .unsigned()
        .notNullable()
        .references('interviews.id')
        .onDelete('CASCADE')
      table.smallint('position').notNullable()
      table.string('role', 16).notNullable()
      // Index into the topics of the interview's guide.
      table.smallint('topic').notNullable()
      table.boolean('follow_up').notNullable().defaultTo(false)
      table.text('body').notNullable()
      table.timestamp('created_at', { useTz: true }).notNullable()
      table.unique(['interview_id', 'position'])
    })
  }

  async down() {
    this.schema.dropTable(this.tableName)
  }
}
