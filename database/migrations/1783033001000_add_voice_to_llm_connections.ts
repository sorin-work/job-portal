import { BaseSchema } from '@adonisjs/lucid/schema'

/** Who reads the questions aloud. Null for the usual voice, and for chat models. */
export default class extends BaseSchema {
  protected tableName = 'llm_connections'

  async up() {
    this.schema.alterTable(this.tableName, (table) => {
      table.string('voice', 100).nullable()
    })
  }

  async down() {
    // The version before does not know what these two are for.
    this.defer(async (db) => {
      await db.from('llm_assignments').whereIn('purpose', ['transcription', 'speech']).delete()
    })
    this.schema.alterTable(this.tableName, (table) => {
      table.dropColumn('voice')
    })
  }
}
