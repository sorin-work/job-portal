import { router } from '@inertiajs/react'
import { useState } from 'react'
import { Button, Card } from '~/components/ui'
import {
  IDENTITY_REASONS,
  badgeMonth,
  type IdentityBadge,
  type IdentityReason,
  type IdentityStatus,
  type NameMatch,
} from '@domain/identity'

export type Identity = {
  provider: string
  badge: IdentityBadge | null
  check: {
    status: IdentityStatus
    reason: IdentityReason | null
    nameMatch: NameMatch | null
  } | null
}

const START_LABELS: Record<IdentityStatus, string> = {
  pending: 'Continue the check',
  processing: '',
  verified: 'Start a new check',
  failed: 'Try again',
  expired: 'Start again',
  cancelled: 'Start again',
}

/**
 * Where the check stands, in words that say what to do next.
 */
function state({ check, badge, provider }: Identity): string | null {
  if (badge?.name === 'matches') return null
  switch (check?.status) {
    case undefined:
      return null
    case 'pending':
      return 'You started a check and have not finished it.'
    case 'processing':
      return `Your documents are with ${provider}. This usually takes a few minutes.`
    case 'failed':
      return IDENTITY_REASONS[check.reason ?? 'other']
    case 'expired':
    case 'cancelled':
      return 'The last check was not completed.'
    case 'verified':
      break
  }
  switch (check.nameMatch) {
    case 'differs':
      return (
        'Your document was accepted, but the name on it is not the same as your profile name. ' +
        'If your profile has a nickname or another spelling, change it to the name on the ' +
        'document and compare again; that costs nothing and needs no new photos. If the names ' +
        'differ for another reason, such as a marriage, you can leave it: employers see that the ' +
        'names differ, without any judgement.'
      )
    case 'outdated':
      return 'You changed your name since the check, so employers do not see it any more. Compare the new name with the document again.'
    case 'unknown':
      return `${provider} did not give us a name to compare, so employers do not see this check.`
    default:
      return 'Your document was accepted. The name is still being compared.'
  }
}

export default function IdentityCard({ identity }: { identity: Identity | null }) {
  const [busy, setBusy] = useState(false)
  if (!identity) return null
  const { check, badge, provider } = identity

  const post = (path: string) =>
    router.post(path, {}, { onStart: () => setBusy(true), onFinish: () => setBusy(false) })

  const done = badge?.name === 'matches'
  const text = state(identity)
  const canStart = !done && check?.status !== 'processing'
  const canCompare = check?.status === 'verified' && !done
  return (
    <Card className="mt-6">
      <h2 id="identity" className="mb-2 text-lg font-semibold">
        Identity
      </h2>
      {done ? (
        <p className="text-sm text-slate-700">
          <span className="font-medium text-green-800">Identity verified</span> in{' '}
          {badgeMonth(badge)}. Companies you apply to see this. It goes away if you change your
          name.
        </p>
      ) : (
        <>
          {text ? <p className="mb-3 text-sm text-slate-800">{text}</p> : null}
          <div className="mb-4 space-y-2 text-sm text-slate-600">
            <p>
              You can have {provider} check a passport, identity card or driving licence and a photo
              of your face. Companies you apply to then see “Identity verified” and the month. It is
              optional: you can apply without it, and nobody is told if a check fails.
            </p>
            <p>
              The photos and what is on the document stay with {provider}. We keep only the result,
              the date and whether the name is the same as on your profile.
            </p>
          </div>
          <div className="flex flex-wrap gap-3">
            {canCompare ? (
              <Button
                type="button"
                disabled={busy}
                onClick={() => post('/profile/identity/refresh')}
              >
                Compare the name again
              </Button>
            ) : null}
            {check?.status === 'processing' ? (
              <Button
                type="button"
                variant="secondary"
                disabled={busy}
                onClick={() => post('/profile/identity/refresh')}
              >
                Check now
              </Button>
            ) : null}
            {canStart ? (
              <Button
                type="button"
                variant="secondary"
                disabled={busy}
                onClick={() => post('/profile/identity')}
              >
                {check ? START_LABELS[check.status] : 'Verify my identity'}
              </Button>
            ) : null}
          </div>
        </>
      )}
    </Card>
  )
}
