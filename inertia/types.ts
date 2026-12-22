import type { SharedProps } from '@adonisjs/inertia/types'

/** `errors` is only sent after a failed form; forms read `form.errors` instead. */
export type PageProps<T = Record<string, never>> = SharedProps &
  T & { errors?: Record<string, string> }

export type CurrentUser = NonNullable<SharedProps['user']>
