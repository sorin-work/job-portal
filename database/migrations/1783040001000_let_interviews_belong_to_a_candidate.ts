import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * An interview belongs to one application, or as a general one to a candidate
 * and a field. Never to both and never to neither. Messages and scorecards
 * hang on the interview as before and do not notice the difference.
 */
export default class extends BaseSchema {
  async up() {
    this.schema.alterTable('interviews', (table) => {
      table.setNullable('application_id')
      table.integer('candidate_id').unsigned().nullable().references('users.id').onDelete('CASCADE')
      table.string('field', 24).nullable()
      // Of the general guide it was held with; the text is in `guide`.
      table.smallint('guide_version').nullable()
      table.index(['candidate_id', 'field'])
    })
    this.schema.raw(
      'ALTER TABLE interviews ADD CONSTRAINT interviews_owner_check CHECK (num_nonnulls(application_id, candidate_id) = 1 AND (candidate_id IS NULL) = (field IS NULL))'
    )
    // The last guard against two attempts in two tabs.
    this.schema.raw(
      "CREATE UNIQUE INDEX interviews_open_general_idx ON interviews (candidate_id, field) WHERE status IN ('invited', 'active')"
    )
  }

  /** General interviews have no place in the old table, so they go. */
  async down() {
    this.schema.raw('DELETE FROM interviews WHERE application_id IS NULL')
    this.schema.raw('DROP INDEX interviews_open_general_idx')
    this.schema.raw('ALTER TABLE interviews DROP CONSTRAINT interviews_owner_check')
    this.schema.alterTable('interviews', (table) => {
      table.dropNullable('application_id')
      table.dropIndex(['candidate_id', 'field'])
      table.dropColumns('candidate_id', 'field', 'guide_version')
    })
  }
}
