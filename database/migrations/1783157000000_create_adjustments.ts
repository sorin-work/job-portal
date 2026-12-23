import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * More time, breaks and a person instead. That somebody asks for one of them
 * can point to a disability, so there is no reason, no history and no count.
 */
export default class extends BaseSchema {
  async up() {
    // Only for those who said "every time". No row is the usual time, and
    // there is no date: nobody needs to know since when.
    this.schema.createTable('time_choices', (table) => {
      table.integer('user_id').unsigned().primary().references('users.id').onDelete('CASCADE')
      table.string('more_time', 8).notNullable()
      table.check("more_time in ('half', 'double')", undefined, 'time_choices_more_time_check')
    })

    // The minutes of a running clock, fixed at the start for everybody and
    // forgotten at the end. Null: what the guide or the exercise says.
    this.schema.alterTable('interviews', (table) => {
      table.smallint('minutes_allowed').nullable()
      // What the company answered to somebody who would rather talk to a person.
      table.string('person_answer', 16).nullable()
      table.timestamp('person_answered_at', { useTz: true }).nullable()
      table.timestamp('person_reminded_at', { useTz: true }).nullable()
      table.check(
        "person_answer in ('contacted', 'interview') and (person_answer is null) = (person_answered_at is null)",
        undefined,
        'interviews_person_answer_check'
      )
    })

    // Breaks are for everybody. They are forgotten at the end as well.
    this.schema.alterTable('coding_attempts', (table) => {
      table.smallint('minutes_allowed').nullable()
      table.timestamp('break_until', { useTz: true }).nullable()
      table.integer('break_seconds_used').notNullable().defaultTo(0)
    })
    this.schema.alterTable('skill_test_attempts', (table) => {
      table.timestamp('break_until', { useTz: true }).nullable()
      table.integer('break_seconds_used').notNullable().defaultTo(0)
    })
  }

  async down() {
    this.schema.alterTable('skill_test_attempts', (table) => {
      table.dropColumns('break_until', 'break_seconds_used')
    })
    this.schema.alterTable('coding_attempts', (table) => {
      table.dropColumns('minutes_allowed', 'break_until', 'break_seconds_used')
    })
    this.schema.raw('ALTER TABLE interviews DROP CONSTRAINT interviews_person_answer_check')
    this.schema.alterTable('interviews', (table) => {
      table.dropColumns(
        'minutes_allowed',
        'person_answer',
        'person_answered_at',
        'person_reminded_at'
      )
    })
    this.schema.dropTable('time_choices')
  }
}
