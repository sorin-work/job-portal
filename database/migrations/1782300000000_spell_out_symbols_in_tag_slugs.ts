import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * "C++" and "C#" used to get the slug "c", so whichever came first stood for
 * all three. New tags spell the symbols out; this gives the tags that exist
 * the slug they would get today.
 */
export default class extends BaseSchema {
  async up() {
    this.defer(async (db) => {
      const tags = await db.from('tags').whereRaw("name ~ '[+#]'").select('id', 'name', 'slug')
      for (const tag of tags) {
        // A copy of tagSlug as it was when this was written.
        const slug = (tag.name as string)
          .replace(/\+/g, ' plus ')
          .replace(/#/g, ' sharp ')
          .normalize('NFKD')
          .replace(/[\u0300-\u036f]/g, '')
          .toLowerCase()
          .replace(/&/g, ' and ')
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/^-+|-+$/g, '')
          .slice(0, 40)
          .replace(/-+$/g, '')
        const taken = await db.from('tags').where('slug', slug).first()
        if (slug && !taken) await db.from('tags').where('id', tag.id).update({ slug })
      }
    })
  }

  // Slugs are opaque to the older version too, and giving "c" back could
  // clash with a tag made since.
  async down() {}
}
