import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * Answers, on video or written. A recording has its row from the start of the
 * upload, and `finished_at` once all of it arrived and was checked. Per
 * question there is at most one answer and one upload, which replaces it when
 * it is through.
 */
export default class extends BaseSchema {
  protected tableName = 'video_answers'

  async up() {
    this.schema.createTable(this.tableName, (table) => {
      table.increments('id')
      table
        .integer('video_request_id')
        .unsigned()
        .notNullable()
        .references('video_requests.id')
        .onDelete('CASCADE')
      // Index into the questions of the request.
      table.smallint('position').notNullable()

      // Written instead. Null for a video.
      table.text('body').nullable()

      // Null before the first part arrives and once the video is deleted.
      table.string('file_key', 80).nullable().unique()
      table.string('container', 8).nullable()
      table.integer('size').nullable()
      table.integer('received').notNullable().defaultTo(0)
      table.integer('seconds').nullable()

      table.timestamp('finished_at', { useTz: true }).nullable()
      table.timestamp('created_at', { useTz: true }).notNullable()
      table.timestamp('updated_at', { useTz: true }).nullable()
    })
    this.schema.raw(
      'create unique index video_answers_one_answer on video_answers (video_request_id, position) where finished_at is not null'
    )
    this.schema.raw(
      'create unique index video_answers_one_upload on video_answers (video_request_id, position) where finished_at is null'
    )
  }

  async down() {
    this.schema.dropTable(this.tableName)
  }
}
