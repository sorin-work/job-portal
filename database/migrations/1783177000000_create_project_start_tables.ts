import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * What somebody with a place in a project does before the start: the steps
 * of a project, what each person has done, what they signed and what they
 * handed in. Whether somebody is ready is not stored anywhere: it is worked
 * out from these, so that it cannot disagree with them.
 */
export default class extends BaseSchema {
  async up() {
    this.schema.createTable('project_steps', (table) => {
      table.increments('id')
      table
        .integer('project_id')
        .unsigned()
        .notNullable()
        .references('projects.id')
        .onDelete('CASCADE')
      table.string('kind', 16).notNullable()
      table.string('title', 140).notNullable()
      // Markdown to read or sign; plain words about anything else.
      table.text('body').nullable()
      table.integer('skill_test_id').unsigned().nullable().references('skill_tests.id')
      // Who ticks a plain "to do": the person or the company.
      table.string('ticked_by', 8).nullable()
      table.smallint('position').notNullable()
      // Goes up with every change of the title or the text.
      table.integer('revision').notNullable().defaultTo(1)
      // The oldest revision that still counts for whoever read or signed it.
      table.integer('valid_from').notNullable().defaultTo(1)
      // Since when it is asked for: when it was added, or to be done again.
      table.timestamp('asked_at', { useTz: true }).notNullable()
      table
        .integer('created_by_id')
        .unsigned()
        .nullable()
        .references('users.id')
        .onDelete('SET NULL')
      table.timestamp('created_at', { useTz: true }).notNullable()
      table.timestamp('updated_at', { useTz: true }).nullable()
      table.index(['project_id', 'position'])
      table.check(
        "kind in ('read', 'sign', 'test', 'document', 'todo')",
        undefined,
        'project_steps_kind_check'
      )
      table.check(
        "(kind = 'test') = (skill_test_id is not null)",
        undefined,
        'project_steps_test_check'
      )
      table.check(
        "case when kind = 'todo' then ticked_by in ('person', 'company') and ticked_by is not null else ticked_by is null end",
        undefined,
        'project_steps_ticked_by_check'
      )
      table.check(
        "kind not in ('read', 'sign') or body is not null",
        undefined,
        'project_steps_text_check'
      )
      table.check('valid_from between 1 and revision', undefined, 'project_steps_revision_check')
    })

    this.schema.createTable('project_step_marks', (table) => {
      table.increments('id')
      table
        .integer('step_id')
        .unsigned()
        .notNullable()
        .references('project_steps.id')
        .onDelete('CASCADE')
      table
        .integer('person_id')
        .unsigned()
        .notNullable()
        .references('project_people.id')
        .onDelete('CASCADE')
      // read, ticked, or waived: not needed from this person.
      table.string('kind', 8).notNullable()
      // Of the text that was read.
      table.integer('revision').nullable()
      // The member of the team; null for what the person did.
      table.integer('by_id').unsigned().nullable().references('users.id').onDelete('SET NULL')
      table.timestamp('created_at', { useTz: true }).notNullable()
      table.unique(['person_id', 'step_id', 'kind'])
      table.index(['step_id'])
      table.check(
        "kind in ('read', 'ticked', 'waived')",
        undefined,
        'project_step_marks_kind_check'
      )
      table.check(
        "(kind = 'read') = (revision is not null)",
        undefined,
        'project_step_marks_revision_check'
      )
    })

    // A signed text is an agreement between two sides. It holds everything
    // itself, so it outlives the step, the place and the account.
    this.schema.createTable('project_agreements', (table) => {
      table.increments('id')
      table
        .integer('company_id')
        .unsigned()
        .notNullable()
        .references('companies.id')
        .onDelete('CASCADE')
      // Nothing on delete: a project for which something was signed stays.
      table.integer('project_id').unsigned().notNullable().references('projects.id')
      table
        .integer('step_id')
        .unsigned()
        .nullable()
        .references('project_steps.id')
        .onDelete('SET NULL')
      table
        .integer('person_id')
        .unsigned()
        .nullable()
        .references('project_people.id')
        .onDelete('SET NULL')
      table.integer('revision').notNullable()
      // To the letter what was on the page, and the SHA-256 of it. Text and
      // not jsonb, which would not give the same characters back.
      table.text('record').notNullable()
      table.string('record_hash', 64).notNullable()
      table.string('signed_name', 160).notNullable()
      table.timestamp('signed_at', { useTz: true }).notNullable()
      // From then on it is kept for the company for some years.
      table.timestamp('account_deleted_at', { useTz: true }).nullable()
      table.timestamp('created_at', { useTz: true }).notNullable()
      table.unique(['person_id', 'step_id', 'revision'])
      table.index(['project_id', 'id'])
      table.index(['step_id'])
    })
    this.schema.raw(
      `CREATE INDEX project_agreements_deleted_idx ON project_agreements (account_deleted_at)
       WHERE account_deleted_at IS NOT NULL`
    )

    this.schema.createTable('project_documents', (table) => {
      table.increments('id')
      table
        .integer('step_id')
        .unsigned()
        .notNullable()
        .references('project_steps.id')
        .onDelete('CASCADE')
      table
        .integer('person_id')
        .unsigned()
        .notNullable()
        .references('project_people.id')
        .onDelete('CASCADE')
      table.string('status', 16).notNullable()
      table.string('name', 140).notNullable()
      table.string('type', 4).notNullable()
      table.integer('size').notNullable()
      // Null once the file is deleted.
      table.string('file_key', 80).nullable().unique()
      table.text('reason').nullable()
      table
        .integer('checked_by_id')
        .unsigned()
        .nullable()
        .references('users.id')
        .onDelete('SET NULL')
      table.timestamp('checked_at', { useTz: true }).nullable()
      table.timestamp('created_at', { useTz: true }).notNullable()
      // Another file is another row in place of this one, with another id, so
      // that nobody accepts a file they have not seen.
      table.unique(['person_id', 'step_id'])
      table.index(['step_id'])
      table.check(
        "status in ('waiting', 'accepted', 'refused')",
        undefined,
        'project_documents_status_check'
      )
      table.check(
        "(status = 'waiting') = (checked_at is null)",
        undefined,
        'project_documents_checked_check'
      )
      table.check(
        "status <> 'waiting' or file_key is not null",
        undefined,
        'project_documents_file_check'
      )
      table.check(
        "(status = 'refused') = (reason is not null)",
        undefined,
        'project_documents_reason_check'
      )
    })

    // One row per person who was reminded, over all their projects.
    this.schema.createTable('project_start_reminders', (table) => {
      table.integer('user_id').unsigned().primary().references('users.id').onDelete('CASCADE')
      table.timestamp('sent_at', { useTz: true }).notNullable()
      // Reminders in a row after which they did nothing.
      table.smallint('unheard').notNullable()
    })
  }

  async down() {
    this.schema.dropTable('project_start_reminders')
    this.schema.dropTable('project_documents')
    this.schema.dropTable('project_agreements')
    this.schema.dropTable('project_step_marks')
    this.schema.dropTable('project_steps')
  }
}
