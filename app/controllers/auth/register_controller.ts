import type { HttpContext } from '@adonisjs/core/http'
import db from '@adonisjs/lucid/services/db'
import User from '#models/user'
import Company from '#models/company'
import CompanyMember from '#models/company_member'
import mail from '@adonisjs/mail/services/main'
import { registerValidator } from '#validators/auth'
import VerifyEmailNotification from '#mails/verify_email_notification'

export default class RegisterController {
  async show({ inertia, request }: HttpContext) {
    const accountType = request.input('as') === 'employer' ? 'employer' : 'candidate'
    return inertia.render('auth/register', { accountType })
  }

  async store({ request, response, auth, session }: HttpContext) {
    const data = await request.validateUsing(registerValidator)

    const user = await db.transaction(async (trx) => {
      const created = await User.create(
        {
          fullName: data.fullName,
          email: data.email,
          password: data.password,
          role: data.accountType,
        },
        { client: trx }
      )

      if (data.accountType === 'employer' && data.companyName) {
        const company = await Company.create(
          { name: data.companyName, slug: await Company.uniqueSlug(data.companyName) },
          { client: trx }
        )
        await CompanyMember.create(
          { companyId: company.id, userId: created.id, role: 'owner' },
          { client: trx }
        )
      }

      await mail.sendLater(new VerifyEmailNotification(created), { client: trx })
      return created
    })

    await auth.use('web').login(user)
    session.flash(
      'success',
      `Your account is ready. We sent a link to ${user.email} to confirm the address.`
    )
    return response.redirect(user.isEmployer ? '/employer' : '/')
  }
}
