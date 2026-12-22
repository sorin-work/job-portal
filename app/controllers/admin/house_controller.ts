import type { HttpContext } from '@adonisjs/core/http'
import { audit } from '#services/audit'
import { houseCompany } from '#services/company_people'
import { createHouseCompany, houseMailOf, saveHouseMail } from '#services/house_service'
import { companyValidator } from '#validators/company'
import { houseMailValidator } from '#validators/house'

/**
 * The company whoever runs the board hires for. It is made here once;
 * afterwards the admins edit it in the employer area like any owner does.
 */
export default class HouseController {
  async show({ inertia, auth }: HttpContext) {
    const company = await houseCompany()
    return inertia.render('admin/house', {
      company: company && {
        name: company.name,
        slug: company.slug,
        website: company.website,
        location: company.location,
        about: company.about,
      },
      mail: await houseMailOf(auth.user!),
    })
  }

  async store(ctx: HttpContext) {
    const { request, response, session } = ctx
    const company = await createHouseCompany(await request.validateUsing(companyValidator))
    if (!company) {
      session.flash('error', 'The company is set up already. There can be only one.')
      return response.redirect().toPath('/admin/house')
    }
    await audit(ctx, 'admin.house_create', {
      companyId: company.id,
      meta: { name: company.name },
    })
    session.flash('success', `${company.name} is set up. You can write its first advert now.`)
    return response.redirect().toPath('/employer')
  }

  /** Each admin chooses for themselves. */
  async updateMail(ctx: HttpContext) {
    const { request, response, session, auth } = ctx
    const { topics } = await request.validateUsing(houseMailValidator)
    const company = await houseCompany()
    await saveHouseMail(auth.user!, topics ?? [])
    await audit(ctx, 'admin.house_mail', {
      companyId: company?.id,
      meta: { gets: topics?.join(', ') || 'none' },
    })
    session.flash('success', 'Saved.')
    return response.redirect().toPath('/admin/house')
  }
}
