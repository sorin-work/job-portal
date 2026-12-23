import { defineConfig } from '@adonisjs/inertia'
import type { InferSharedProps } from '@adonisjs/inertia/types'

const inertiaConfig = defineConfig({
  /**
   * Path to the Edge view that will be used as the root view for Inertia responses
   */
  rootView: 'inertia_layout',

  /**
   * Data that should be shared with all rendered pages
   */
  sharedData: {
    user: (ctx) =>
      ctx.inertia.always(() => {
        const user = ctx.auth?.user
        if (!user) return null
        return {
          id: user.id,
          fullName: user.fullName,
          email: user.email,
          role: user.role,
          emailVerified: user.isVerified,
        }
      }),
    // Open reports, for the badge in the admin's navigation.
    openReports: (ctx) =>
      ctx.inertia.always(async () => {
        if (!ctx.auth?.user?.isAdmin) return 0
        const { default: db } = await import('@adonisjs/lucid/services/db')
        const row = await db.from('job_reports').where('status', 'open').count('* as total').first()
        return Number(row?.total ?? 0)
      }),
    // The number at the bell. Not `always`: a page that asks for a part of its
    // props every two seconds does not need it again.
    unread: async (ctx) => {
      const user = ctx.auth?.user
      if (!user) return 0
      const { unreadFor } = await import('#services/notification_bell')
      return unreadFor(user.id, ctx.request.url())
    },
    // Set by the employer middleware on employer pages only.
    companyNotice: (ctx) =>
      ctx.inertia.always(() =>
        ctx.company?.suspendedAt
          ? `${ctx.company.name} is suspended: ${ctx.company.suspendedReason ?? 'no reason given'}. Adverts are hidden and nothing can be published.`
          : null
      ),
    // For whom an admin works in the employer area; null everywhere else.
    workingFor: (ctx) =>
      ctx.inertia.always(() =>
        ctx.auth?.user?.isAdmin && ctx.company ? { name: ctx.company.name } : null
      ),
    flash: (ctx) =>
      ctx.inertia.always(() => ({
        success: (ctx.session?.flashMessages.get('success') as string | undefined) ?? null,
        error: (ctx.session?.flashMessages.get('error') as string | undefined) ?? null,
      })),
  },

  /**
   * Options for the server-side rendering
   */
  ssr: {
    enabled: false,
    entrypoint: 'inertia/app/ssr.tsx',
  },
})

export default inertiaConfig

declare module '@adonisjs/inertia/types' {
  export interface SharedProps extends InferSharedProps<typeof inertiaConfig> {}
}
