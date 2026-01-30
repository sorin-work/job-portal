import type { HttpContext } from '@adonisjs/core/http'
import db from '@adonisjs/lucid/services/db'
import Job from '#models/job'
import { serializeJobCard } from '#presenters/job_presenter'
import { absoluteUrl } from '#services/links'

export default class HomeController {
  async show({ inertia }: HttpContext) {
    const latest = await Job.query()
      .withScopes((scopes) => scopes.listed())
      .preload('company')
      .preload('tags')
      .orderBy('published_at', 'desc')
      .limit(6)

    // The tags most used by open adverts, as shortcuts into the search.
    const tags = await db
      .from('tags')
      .join('job_tags', 'job_tags.tag_id', 'tags.id')
      .join('jobs', 'jobs.id', 'job_tags.job_id')
      .where('jobs.status', 'published')
      .where('jobs.expires_at', '>', new Date())
      .groupBy('tags.id', 'tags.name', 'tags.slug')
      .select('tags.name', 'tags.slug')
      .count('* as total')
      .orderBy('total', 'desc')
      .limit(12)

    const total = await Job.query()
      .withScopes((scopes) => scopes.listed())
      .count('* as total')
      .first()

    return inertia.render(
      'home',
      {
        latest: latest.map(serializeJobCard),
        tags: tags.map((tag) => ({ name: tag.name, slug: tag.slug })),
        openJobs: Number(total?.$extras.total ?? 0),
      },
      {
        meta: {
          title: 'Find a job',
          description: 'Search open job adverts by words, location, remote work and salary.',
          canonical: absoluteUrl('/'),
        },
      }
    )
  }
}
