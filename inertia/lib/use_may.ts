import { usePage } from '@inertiajs/react'
import type { TeamRight } from '@domain/team_rights'
import type { PageProps } from '~/types'

/**
 * Whether the signed-in person may do this in their company, to leave out a
 * button that would be refused. The server checks it again.
 */
export function useMay() {
  const { rights } = usePage<PageProps>().props
  return (right: TeamRight) => rights.includes(right)
}
