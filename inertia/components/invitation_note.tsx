import { Card } from '~/components/ui'
import type { RequestKind } from '@domain/contact_requests'

export type Invitation = { kind: RequestKind; invitedAt: string }

/** On an application whose candidate said yes to an invitation. */
export default function InvitationNote({ invitation }: { invitation: Invitation | null }) {
  if (!invitation) return null
  return (
    <Card>
      <h2 className="mb-2 font-semibold">From the talent pool</h2>
      <p className="text-sm text-slate-700">
        Said yes to your invitation of {new Date(invitation.invitedAt).toLocaleDateString()}
        {invitation.kind === 'interview' ? ', which included the written interview' : ''}.
      </p>
    </Card>
  )
}
