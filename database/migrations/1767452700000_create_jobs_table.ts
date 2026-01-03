import { BaseSchema } from '@adonisjs/lucid/schema'

export default class extends BaseSchema {
  async up() {
    this.schema.createTable('jobs', (table) => {
      table.increments('id')
      table
        .integer('company_id')
        .unsigned()
        .notNullable()
        .references('companies.id')
        .onDelete('CASCADE')
      table
        .integer('created_by_id')
        .unsigned()
        .nullable()
        .references('users.id')
        .onDelete('SET NULL')
      table.string('title', 140).notNullable()
      table.string('slug', 160).notNullable()
      table.text('description').notNullable()
      table.text('description_html').notNullable()
      table.string('location', 120).nullable()
      table.string('remote_policy', 16).notNullable().defaultTo('onsite')
      table.string('employment_type', 16).notNullable().defaultTo('full_time')
      table.string('seniority', 16).notNullable().defaultTo('mid')
      table.integer('salary_min').nullable()
      table.integer('salary_max').nullable()
      table.string('salary_currency', 3).nullable()
      table.string('salary_period', 8).nullable()
      table.string('status', 16).notNullable().defaultTo('draft')
      table.integer('advert_days').notNullable().defaultTo(30)
      table.timestamp('published_at', { useTz: true }).nullable()
      table.timestamp('expires_at', { useTz: true }).nullable()
      table.timestamp('closed_at', { useTz: true }).nullable()
      table.timestamp('created_at', { useTz: true }).notNullable()
      table.timestamp('updated_at', { useTz: true }).nullable()

      table.index(['company_id', 'status'])
      table.index(['status', 'published_at'])
    })

    this.schema.raw(
      "ALTER TABLE jobs ADD CONSTRAINT jobs_status_check CHECK (status IN ('draft', 'published', 'closed', 'expired'))"
    )
    this.schema.raw(
      'ALTER TABLE jobs ADD CONSTRAINT jobs_salary_check CHECK (salary_min IS NULL OR salary_max IS NULL OR salary_min <= salary_max)'
    )

    this.schema.createTable('tags', (table) => {
      table.increments('id')
      table.string('name', 40).notNullable()
      table.string('slug', 40).notNullable().unique()
    })

    this.schema.createTable('job_tags', (table) => {
      table.integer('job_id').unsigned().notNullable().references('jobs.id').onDelete('CASCADE')
      table.integer('tag_id').unsigned().notNullable().references('tags.id').onDelete('CASCADE')
      table.primary(['job_id', 'tag_id'])
      table.index(['tag_id'])
    })
  }

  async down() {
    this.schema.dropTable('job_tags')
    this.schema.dropTable('tags')
    this.schema.dropTable('jobs')
  }
}
