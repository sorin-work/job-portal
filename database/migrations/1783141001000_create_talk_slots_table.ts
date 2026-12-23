import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * The times on offer for a talk. A time that was withdrawn has no row; one
 * that a colleague is booked at elsewhere keeps its row and is left out when
 * the times are shown.
 */
export default class extends BaseSchema {
  protected tableName = 'talk_slots'

  async up() {
    this.schema.createTable(this.tableName, (table) => {
      table.increments('id')
      table.integer('talk_id').unsigned().notNullable().references('talks.id').onDelete('CASCADE')
      table.timestamp('starts_at', { useTz: true }).notNullable()
      table.timestamp('ends_at', { useTz: true }).notNullable()
      table.unique(['talk_id', 'starts_at'])
      table.unique(['talk_id', 'id'])
      table.index('starts_at')
    })
    this.schema.raw(
      'ALTER TABLE talk_slots ADD CONSTRAINT talk_slots_order_check CHECK (ends_at > starts_at)'
    )
    // The booked time is one of this talk, and cannot be withdrawn while it is
    // booked.
    this.schema.raw('ALTER TABLE talks ADD COLUMN slot_id integer')
    this.schema.raw(
      `ALTER TABLE talks ADD CONSTRAINT talks_slot_foreign
         FOREIGN KEY (id, slot_id) REFERENCES talk_slots (talk_id, id)`
    )
    this.schema.raw(
      `ALTER TABLE talks ADD CONSTRAINT talks_booked_slot_check
         CHECK (status <> 'booked' OR slot_id IS NOT NULL)`
    )
  }

  async down() {
    this.schema.raw('ALTER TABLE talks DROP COLUMN slot_id CASCADE')
    this.schema.dropTable(this.tableName)
  }
}
