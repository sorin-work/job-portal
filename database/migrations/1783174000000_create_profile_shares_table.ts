import { BaseSchema } from '@adonisjs/lucid/schema'

/** Links with which candidates show a part of their profile to anybody. */
export default class extends BaseSchema {
  protected tableName = 'profile_shares'

  async up() {
    this.schema.createTable(this.tableName, (table) => {
      table.increments('id')
      table.integer('user_id').unsigned().notNullable().references('users.id').onDelete('CASCADE')
      // "For the agency". Only the owner reads it.
      table.string('name', 60).notNullable()
      // The address is found by the hash, and shown to its owner again from the
      // sealed copy, which nobody can read without the key of the app.
      table.string('token_hash', 64).nullable().unique()
      table.text('token_sealed').nullable()
      table.jsonb('shows').notNullable()
      table.string('line', 160).nullable()
      // The last day on which it works, in UTC.
      table.date('ends_on').notNullable()
      table.timestamp('ended_at', { useTz: true }).nullable()
      // A number and nothing else: not who, from where or when.
      table.integer('visits').notNullable().defaultTo(0)
      table.timestamp('created_at', { useTz: true }).notNullable()

      table.index(['user_id'])
      // Nothing leads to a link that is over, not even in the database.
      table.check(
        '(ended_at is null) = (token_hash is not null) and (ended_at is null) = (token_sealed is not null)',
        undefined,
        'profile_shares_over_check'
      )
    })
  }

  async down() {
    this.schema.dropTable(this.tableName)
  }
}
