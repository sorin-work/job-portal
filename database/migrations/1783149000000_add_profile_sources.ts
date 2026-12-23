import { BaseSchema } from '@adonisjs/lucid/schema'

const ENTRIES = ['candidate_skills', 'candidate_experiences', 'candidate_educations']
const ALL = "('manual', 'cv', 'github', 'linkedin')"

/**
 * Suggestions from GitHub and LinkedIn wait in `cv_imports` like those from a
 * CV, one row per person and source, and an entry says where it came from.
 */
export default class extends BaseSchema {
  async up() {
    this.schema.alterTable('cv_imports', (table) => {
      table.string('source', 8).notNullable().defaultTo('cv')
      table.dropUnique(['user_id'])
      table.unique(['user_id', 'source'])
      table.check("source in ('cv', 'github', 'linkedin')", undefined, 'cv_imports_source_check')
    })
    this.allow(ALL)
  }

  async down() {
    this.schema.raw(`DELETE FROM cv_imports WHERE source <> 'cv'`)
    this.schema.alterTable('cv_imports', (table) => {
      table.dropUnique(['user_id', 'source'])
      table.dropChecks('cv_imports_source_check')
      table.dropColumn('source')
      table.unique(['user_id'])
    })
    for (const name of ENTRIES) {
      this.schema.raw(`UPDATE ${name} SET source = 'manual' WHERE source IN ('github', 'linkedin')`)
    }
    this.allow("('manual', 'cv')")
  }

  private allow(sources: string) {
    for (const name of ENTRIES) {
      this.schema.raw(
        `ALTER TABLE ${name}
           DROP CONSTRAINT ${name}_source_check,
           ADD CONSTRAINT ${name}_source_check CHECK (source IN ${sources})`
      )
    }
  }
}
