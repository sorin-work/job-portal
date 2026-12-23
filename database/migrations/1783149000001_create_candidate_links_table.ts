import { BaseSchema } from '@adonisjs/lucid/schema'

export default class extends BaseSchema {
  protected tableName = 'candidate_links'

  async up() {
    this.schema.createTable(this.tableName, (table) => {
      table.increments('id')
      table.integer('user_id').unsigned().notNullable().references('users.id').onDelete('CASCADE')
      table.string('url', 255).notNullable()
      // Only for a GitHub account that the candidate signed in to: its number,
      // which stays when the name changes, and when that was. One account
      // speaks for one profile.
      table.bigInteger('github_id').nullable().unique()
      table.timestamp('confirmed_at', { useTz: true }).nullable()
      table.timestamp('created_at', { useTz: true }).notNullable()
      table.timestamp('updated_at', { useTz: true }).nullable()

      table.unique(['user_id', 'url'])
      table.check(
        '(github_id is null) = (confirmed_at is null)',
        undefined,
        'candidate_links_confirmed_check'
      )
    })
  }

  async down() {
    this.schema.dropTable(this.tableName)
  }
}
