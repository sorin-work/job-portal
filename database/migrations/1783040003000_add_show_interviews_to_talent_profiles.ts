import { BaseSchema } from '@adonisjs/lucid/schema'

/** Off for everybody who is in the talent pool already. */
export default class extends BaseSchema {
  async up() {
    this.schema.alterTable('talent_profiles', (table) => {
      table.boolean('show_interviews').notNullable().defaultTo(false)
    })
  }

  async down() {
    this.schema.alterTable('talent_profiles', (table) => {
      table.dropColumn('show_interviews')
    })
  }
}
