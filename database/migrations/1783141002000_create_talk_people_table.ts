import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * Who takes part in a talk for the company. `busy` is the booked time, and
 * null while the times are only on offer. Nobody is in two booked talks at
 * once: when two applicants pick the same hour at the same moment, this
 * constraint decides who gets it.
 */
export default class extends BaseSchema {
  protected tableName = 'talk_people'

  async up() {
    this.schema.createTable(this.tableName, (table) => {
      table.integer('talk_id').unsigned().notNullable().references('talks.id').onDelete('CASCADE')
      table.integer('user_id').unsigned().notNullable().references('users.id').onDelete('CASCADE')
      table.specificType('busy', 'tstzrange').nullable()
      table.primary(['talk_id', 'user_id'])
      table.index('user_id')
    })
    // A range of one number stands for "equal", which would need the
    // extension btree_gist otherwise.
    this.schema.raw(
      `ALTER TABLE talk_people ADD CONSTRAINT talk_people_one_talk_at_a_time
         EXCLUDE USING gist (int4range(user_id, user_id, '[]') WITH &&, busy WITH &&)`
    )
  }

  async down() {
    this.schema.dropTable(this.tableName)
  }
}
