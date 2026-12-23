import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * Checking the work of a project: what is asked for, the pieces that came in,
 * the reviews of those that were drawn, and what the author said to them.
 */
export default class extends BaseSchema {
  async up() {
    this.schema.createTable('work_checks', (table) => {
      table.increments('id')
      table
        .integer('project_id')
        .unsigned()
        .notNullable()
        .unique()
        .references('projects.id')
        .onDelete('CASCADE')
      // A list of {name, text}, as it is asked now.
      table.jsonb('criteria').notNullable()
      // Goes up with every change of the criteria.
      table.integer('revision').notNullable().defaultTo(1)
      // In percent: the pieces that are drawn, and those of them that two look at.
      table.smallint('share').notNullable()
      table.smallint('second_share').notNullable()
      // What the lots are made of. Never shown, or they could be worked out.
      table.string('seed', 64).notNullable()
      table.timestamp('created_at', { useTz: true }).notNullable()
      table.timestamp('updated_at', { useTz: true }).nullable()
      table.check('share between 1 and 100', undefined, 'work_checks_share_check')
      table.check('second_share between 0 and 100', undefined, 'work_checks_second_check')
    })

    // Who looks at the work of others: people with a place, or colleagues.
    this.schema.createTable('work_reviewers', (table) => {
      table.increments('id')
      table
        .integer('project_id')
        .unsigned()
        .notNullable()
        .references('projects.id')
        .onDelete('CASCADE')
      table
        .integer('person_id')
        .unsigned()
        .nullable()
        .references('project_people.id')
        .onDelete('CASCADE')
      table.integer('user_id').unsigned().nullable().references('users.id').onDelete('CASCADE')
      table.unique(['project_id', 'person_id'])
      table.unique(['project_id', 'user_id'])
      table.index(['person_id'])
      table.index(['user_id'])
      table.check('num_nonnulls(person_id, user_id) = 1', undefined, 'work_reviewers_one_check')
    })

    this.schema.createTable('work_pieces', (table) => {
      table.increments('id')
      table
        .integer('project_id')
        .unsigned()
        .notNullable()
        .references('projects.id')
        .onDelete('CASCADE')
      // Whose work it is. Everything about it goes with their place.
      table
        .integer('person_id')
        .unsigned()
        .notNullable()
        .references('project_people.id')
        .onDelete('CASCADE')
      // What the company calls it. The same one twice is one piece.
      table.string('external_id', 100).notNullable()
      table.string('title', 200).notNullable()
      table.text('text').nullable()
      table.string('url', 1000).nullable()
      // Of all that came in, to tell the same piece from another with its name.
      table.string('fingerprint', 64).notNullable()
      table.string('source', 8).notNullable()
      // Drawn once, see app/domain/work_checks.ts.
      table.integer('lot').notNullable()
      table.boolean('drawn').notNullable()
      table.boolean('second').notNullable()
      // When the text and the link were deleted.
      table.timestamp('cleared_at', { useTz: true }).nullable()
      table.timestamp('created_at', { useTz: true }).notNullable()
      table.unique(['project_id', 'external_id'])
      table.index(['person_id'])
      table.index(['project_id', 'created_at'])
      table.check("source in ('api', 'file')", undefined, 'work_pieces_source_check')
    })
    this.schema.raw(
      'CREATE INDEX work_pieces_kept_idx ON work_pieces (project_id) WHERE cleared_at IS NULL'
    )

    this.schema.createTable('work_reviews', (table) => {
      table.increments('id')
      table
        .integer('piece_id')
        .unsigned()
        .notNullable()
        .references('work_pieces.id')
        .onDelete('CASCADE')
      // 1 counts for the numbers, 2 is there to see whether two agree.
      table.smallint('slot').notNullable()
      // Who has it: one of the two, or nobody yet. A review that was sent
      // outlives the account of whoever wrote it, without a name.
      table
        .integer('reviewer_person_id')
        .unsigned()
        .nullable()
        .references('project_people.id')
        .onDelete('SET NULL')
      table
        .integer('reviewer_user_id')
        .unsigned()
        .nullable()
        .references('users.id')
        .onDelete('SET NULL')
      // When an email said that it waits.
      table.timestamp('announced_at', { useTz: true }).nullable()
      table.timestamp('sent_at', { useTz: true }).nullable()
      table.integer('revision').nullable()
      // Null as well when no criterion applied.
      table.boolean('in_order').nullable()
      // When an email told the author.
      table.timestamp('told_at', { useTz: true }).nullable()
      // What the author says to it, once.
      table.text('reply').nullable()
      table.timestamp('replied_at', { useTz: true }).nullable()
      table.timestamp('created_at', { useTz: true }).notNullable()
      table.unique(['piece_id', 'slot'])
      table.index(['reviewer_person_id'])
      table.index(['reviewer_user_id'])
      table.check('slot in (1, 2)', undefined, 'work_reviews_slot_check')
      table.check(
        'num_nonnulls(reviewer_person_id, reviewer_user_id) <= 1',
        undefined,
        'work_reviews_reviewer_check'
      )
      table.check(
        'reply is null or (sent_at is not null and replied_at is not null)',
        undefined,
        'work_reviews_reply_check'
      )
    })
    this.schema.raw(
      'CREATE INDEX work_reviews_open_idx ON work_reviews (piece_id) WHERE sent_at IS NULL'
    )

    // With the words of the criterion as they were when it was answered.
    this.schema.createTable('work_review_answers', (table) => {
      table.increments('id')
      table
        .integer('review_id')
        .unsigned()
        .notNullable()
        .references('work_reviews.id')
        .onDelete('CASCADE')
      table.smallint('position').notNullable()
      table.string('name', 80).notNullable()
      table.string('text', 300).notNullable()
      table.string('answer', 16).notNullable()
      table.text('remark').nullable()
      table.unique(['review_id', 'position'])
      table.check(
        "answer in ('met', 'not_met', 'not_applicable')",
        undefined,
        'work_review_answers_answer_check'
      )
      table.check(
        "answer <> 'not_met' or remark is not null",
        undefined,
        'work_review_answers_remark_check'
      )
    })
  }

  async down() {
    this.schema.dropTable('work_review_answers')
    this.schema.dropTable('work_reviews')
    this.schema.dropTable('work_pieces')
    this.schema.dropTable('work_reviewers')
    this.schema.dropTable('work_checks')
  }
}
