import type { Knex } from 'knex'
import { BaseSchema } from '@adonisjs/lucid/schema'

export default class extends BaseSchema {
  async up() {
    this.schema.createTable('candidate_skills', (table) => {
      table.increments('id')
      this.owner(table)
      // No cascade: a tag that somebody's profile uses cannot be deleted.
      table.integer('tag_id').unsigned().notNullable().references('tags.id')
      // The candidate's own spelling. The tag's name is shown on adverts and
      // belongs to employers, so neither side writes into the other's text.
      table.string('name', 40).notNullable()
      table.smallint('level').nullable()
      table.smallint('years').nullable()
      this.footer(table)

      table.unique(['user_id', 'tag_id'])
      // Candidates with a skill, by years: the question a search asks.
      table.index(['tag_id', 'years'])
      table.check('level between 1 and 4', undefined, 'candidate_skills_level_check')
      table.check('years between 0 and 60', undefined, 'candidate_skills_years_check')
    })

    this.schema.createTable('candidate_experiences', (table) => {
      table.increments('id')
      this.owner(table)
      table.string('title', 120).notNullable()
      table.string('company', 120).notNullable()
      table.string('location', 120).nullable()
      // The first of the month; null as the end means "still there".
      table.date('start_month').notNullable()
      table.date('end_month').nullable()
      table.text('description').nullable()
      this.footer(table)

      table.index(['user_id', 'start_month'])
      table.check(
        'extract(day from start_month) = 1 and extract(day from end_month) = 1 and end_month >= start_month',
        undefined,
        'candidate_experiences_months_check'
      )
    })

    this.schema.createTable('candidate_educations', (table) => {
      table.increments('id')
      this.owner(table)
      table.string('school', 160).notNullable()
      table.string('degree', 120).nullable()
      table.string('field', 120).nullable()
      table.smallint('start_year').nullable()
      table.smallint('end_year').nullable()
      this.footer(table)

      table.index(['user_id'])
      table.check('end_year >= start_year', undefined, 'candidate_educations_years_check')
    })

    for (const name of ['candidate_skills', 'candidate_experiences', 'candidate_educations']) {
      this.schema.raw(
        `ALTER TABLE ${name} ADD CONSTRAINT ${name}_source_check CHECK (source IN ('manual', 'cv'))`
      )
    }
  }

  async down() {
    this.schema.dropTable('candidate_educations')
    this.schema.dropTable('candidate_experiences')
    this.schema.dropTable('candidate_skills')
  }

  private owner(table: Knex.CreateTableBuilder) {
    table.integer('user_id').unsigned().notNullable().references('users.id').onDelete('CASCADE')
  }

  private footer(table: Knex.CreateTableBuilder) {
    table.string('source', 8).notNullable().defaultTo('manual')
    table.timestamp('created_at', { useTz: true }).notNullable()
    table.timestamp('updated_at', { useTz: true }).nullable()
  }
}
