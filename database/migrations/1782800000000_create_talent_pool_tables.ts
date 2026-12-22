import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * The talent pool. No row in talent_profiles means off, so nobody who had an
 * account before is found without saying so.
 */
export default class extends BaseSchema {
  async up() {
    this.schema.createTable('talent_profiles', (table) => {
      table.integer('user_id').unsigned().primary().references('users.id').onDelete('CASCADE')
      // What companies see in addresses instead of the user id.
      table.uuid('public_id').notNullable().unique()
      // Null means off.
      table.timestamp('visible_since', { useTz: true }).nullable()
      table.string('country', 2).nullable()
      table.boolean('show_employers').notNullable().defaultTo(false)
      // The rest is worked out from the profile whenever it changes, by
      // refreshTalentProfile. Empty while the switch is off.
      table.specificType('hidden_keys', 'text[]').notNullable().defaultTo('{}')
      table.specificType('withheld_tag_ids', 'integer[]').notNullable().defaultTo('{}')
      table.text('search_text').notNullable().defaultTo('')
      table.timestamp('created_at', { useTz: true }).notNullable()
      table.timestamp('updated_at', { useTz: true }).nullable()
    })
    this.schema.raw(
      "ALTER TABLE talent_profiles ADD COLUMN search_vector tsvector GENERATED ALWAYS AS (to_tsvector('english', search_text)) STORED"
    )
    // Only people who are switched on are ever searched. Skills use the
    // index on candidate_skills (tag_id, years).
    this.schema.raw(
      'CREATE INDEX talent_profiles_visible_idx ON talent_profiles (visible_since DESC, user_id DESC) WHERE visible_since IS NOT NULL'
    )
    this.schema.raw(
      'CREATE INDEX talent_profiles_search_idx ON talent_profiles USING GIN (search_vector) WHERE visible_since IS NOT NULL'
    )

    // What the candidate changed about the default, which is to hide from
    // the companies in their experience: hidden = true adds a company,
    // hidden = false lets one from the experience see them.
    this.schema.createTable('talent_company_choices', (table) => {
      table.increments('id')
      table.integer('user_id').unsigned().notNullable().references('users.id').onDelete('CASCADE')
      table.string('name', 120).notNullable()
      table.text('key').notNullable()
      table.boolean('hidden').notNullable()
      table.timestamp('created_at', { useTz: true }).notNullable()
      table.unique(['user_id', 'key'])
    })

    this.schema.createTable('contact_requests', (table) => {
      table.increments('id')
      table
        .integer('candidate_id')
        .unsigned()
        .notNullable()
        .references('users.id')
        .onDelete('CASCADE')
      table
        .integer('company_id')
        .unsigned()
        .notNullable()
        .references('companies.id')
        .onDelete('CASCADE')
      table.integer('job_id').unsigned().notNullable().references('jobs.id').onDelete('CASCADE')
      table
        .integer('requested_by_id')
        .unsigned()
        .nullable()
        .references('users.id')
        .onDelete('SET NULL')
      table.text('message').notNullable()
      table.string('status', 16).notNullable().defaultTo('pending')
      table.timestamp('expires_at', { useTz: true }).notNullable()
      table.timestamp('answered_at', { useTz: true }).nullable()
      // Copies of what the candidate shared with their yes.
      table.string('shared_name', 120).nullable()
      table.string('shared_email', 254).nullable()
      table.string('shared_phone', 40).nullable()
      table.string('shared_cv_path', 200).nullable()
      table.string('shared_cv_name', 200).nullable()
      table.timestamp('created_at', { useTz: true }).notNullable()
      table.timestamp('updated_at', { useTz: true }).nullable()

      // One request per person and advert, whatever became of it.
      table.unique(['candidate_id', 'job_id'])
      table.index(['company_id', 'created_at'])
      table.index(['job_id'])
    })
    this.schema.raw(
      "CREATE INDEX contact_requests_pending_idx ON contact_requests (expires_at) WHERE status = 'pending'"
    )
    this.schema.raw(
      "ALTER TABLE contact_requests ADD CONSTRAINT contact_requests_status_check CHECK (status IN ('pending', 'accepted', 'declined', 'ended'))"
    )
    this.schema.raw(
      "ALTER TABLE contact_requests ADD CONSTRAINT contact_requests_shared_check CHECK (status = 'accepted' OR num_nonnulls(shared_name, shared_email, shared_phone, shared_cv_path, shared_cv_name) = 0)"
    )
  }

  async down() {
    this.schema.dropTable('contact_requests')
    this.schema.dropTable('talent_company_choices')
    this.schema.dropTable('talent_profiles')
  }
}
