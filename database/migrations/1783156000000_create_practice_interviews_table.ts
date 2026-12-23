import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * That somebody practised, for the limit per month. There is no column for the
 * topic, a question, an answer or a remark, on purpose: nothing that is said
 * in a practice interview is stored.
 */
export default class extends BaseSchema {
  protected tableName = 'practice_interviews'

  async up() {
    this.schema.createTable(this.tableName, (table) => {
      table.increments('id')
      table.integer('user_id').unsigned().notNullable().references('users.id').onDelete('CASCADE')
      // False when a model failed in it and it was not finished afterwards.
      table.boolean('counts').notNullable()
      // How often it asked the models, so that no page can go on for ever.
      table.smallint('requests').notNullable()
      table.timestamp('created_at', { useTz: true }).notNullable()
      table.index(['user_id', 'created_at'])
    })
  }

  async down() {
    this.schema.dropTable(this.tableName)
  }
}
