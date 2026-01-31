import { BaseSchema } from '@adonisjs/lucid/schema'

export default class extends BaseSchema {
  protected tableName = 'candidate_profiles'

  async up() {
    this.schema.createTable(this.tableName, (table) => {
      table.integer('user_id').unsigned().primary().references('users.id').onDelete('CASCADE')
      table.string('headline', 140).nullable()
      table.string('location', 120).nullable()
      table.string('phone', 40).nullable()
      table.text('summary').nullable()
      // The file itself lives under STORAGE_PATH, never in public/.
      table.string('cv_path', 200).nullable()
      table.string('cv_name', 200).nullable()
      table.integer('cv_size').nullable()
      table.timestamp('cv_uploaded_at', { useTz: true }).nullable()
      table.timestamp('created_at', { useTz: true }).notNullable()
      table.timestamp('updated_at', { useTz: true }).nullable()
    })
  }

  async down() {
    this.schema.dropTable(this.tableName)
  }
}
