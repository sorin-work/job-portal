import type { SharedProps } from '@adonisjs/inertia/types'

export type PageProps<T = Record<string, never>> = SharedProps &
  T & { errors: Record<string, string> }

export type CurrentUser = NonNullable<SharedProps['user']>
