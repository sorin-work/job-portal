import type { HttpContext } from '@adonisjs/core/http'
import Job from '#models/job'
import Company from '#models/company'
import { absoluteUrl } from '#services/links'

function escapeXml(value: string) {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

/**
 * One sitemap with every open advert and every company that has one. Fine
 * up to the 50,000 addresses a sitemap may hold; past that it would need an
 * index file.
 */
export default class SitemapController {
  async sitemap({ response }: HttpContext) {
    const jobs = await Job.query()
      .withScopes((scopes) => scopes.listed())
      .select('id', 'slug', 'updated_at', 'published_at', 'company_id')
      .orderBy('published_at', 'desc')
      .limit(45_000)
    const companyIds = [...new Set(jobs.map((job) => job.companyId))]
    const companies = companyIds.length
      ? await Company.query().whereIn('id', companyIds).select('slug', 'updated_at')
      : []

    const urls = [
      `<url><loc>${escapeXml(absoluteUrl('/jobs'))}</loc><changefreq>hourly</changefreq></url>`,
      ...jobs.map((job) => {
        const lastmod = (job.updatedAt ?? job.publishedAt)?.toISODate()
        return `<url><loc>${escapeXml(absoluteUrl(job.path))}</loc>${lastmod ? `<lastmod>${lastmod}</lastmod>` : ''}</url>`
      }),
      ...companies.map(
        (company) => `<url><loc>${escapeXml(absoluteUrl(`/companies/${company.slug}`))}</loc></url>`
      ),
    ]

    response.header('content-type', 'application/xml; charset=utf-8')
    response.header('cache-control', 'public, max-age=900')
    return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join('\n')}\n</urlset>\n`
  }

  async robots({ response }: HttpContext) {
    response.header('content-type', 'text/plain; charset=utf-8')
    return [
      'User-agent: *',
      'Disallow: /employer',
      'Disallow: /admin',
      'Disallow: /account',
      'Disallow: /invitations',
      `Sitemap: ${absoluteUrl('/sitemap.xml')}`,
      '',
    ].join('\n')
  }
}
