import { Link, router } from '@inertiajs/react'
import { CONFIRMED_MEANS, OutsideLink } from '~/components/profile_links'
import { Card } from '~/components/ui'
import type { ReviewLink, SkillEvidence } from '@domain/cv_import'
import { formatMonth, type ProfileLink } from '@domain/profile'

type Status = 'reading' | 'asking' | 'ready' | 'failed' | null
export type Sources = {
  github: { available: boolean; status: Status }
  linkedin: { status: Status }
}

/** On the profile: where else it can be filled in from, and the links it has. */
export default function ProfileSourcesCard(props: { sources: Sources; links: ProfileLink[] }) {
  const { github, linkedin } = props.sources
  const label = (status: Status, name: string, usual: string) =>
    status === 'ready'
      ? `Look at the suggestions from ${name}`
      : status === 'reading'
        ? `${name} is being read`
        : usual
  return (
    <Card className="mt-6">
      <h2 className="mb-2 text-lg font-semibold">GitHub and LinkedIn</h2>
      <p className="mb-3 text-sm text-slate-600">
        {github.available
          ? 'Your repositories and your LinkedIn profile can suggest what to put here.'
          : 'Your LinkedIn profile can suggest what to put here.'}{' '}
        Nothing is saved before you have chosen.
      </p>
      <ul className="space-y-1 text-sm">
        {github.available || github.status === 'ready' ? (
          <li>
            <Link href="/profile/github" className="font-medium text-brand-700 underline">
              {label(github.status, 'GitHub', 'Get suggestions from GitHub')}
            </Link>
          </li>
        ) : null}
        <li>
          <Link href="/profile/linkedin" className="font-medium text-brand-700 underline">
            {label(linkedin.status, 'LinkedIn', 'Get suggestions from a LinkedIn file')}
          </Link>
        </li>
      </ul>
      {props.links.length > 0 ? (
        <div className="mt-5">
          <h3 className="mb-2 text-sm font-semibold text-slate-700">Links</h3>
          <ul className="divide-y divide-slate-100 text-sm">
            {props.links.map(({ id, url, confirmed }) => (
              <li key={id} className="flex items-start justify-between gap-4 py-2">
                <span className="min-w-0">
                  <OutsideLink url={url} />
                  <span className="text-slate-600">
                    {confirmed ? ` (confirmed in ${formatMonth(confirmed)})` : ' (not checked)'}
                  </span>
                </span>
                <button
                  type="button"
                  className="shrink-0 text-red-700 hover:underline"
                  aria-label={`Remove ${url}`}
                  onClick={() => {
                    if (confirm(`Remove ${url} from your profile?`))
                      router.delete(`/profile/links/${id}`, { preserveScroll: true })
                  }}
                >
                  Remove
                </button>
              </li>
            ))}
          </ul>
          <p className="mt-2 text-xs text-slate-500">
            Companies see these links on your applications, and never in the talent pool.
          </p>
        </div>
      ) : null}
    </Card>
  )
}

const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`

/** What a skill from GitHub is based on. */
export function EvidenceText({ evidence }: { evidence: SkillEvidence }) {
  const { main, part, repositories, from, until } = evidence
  const more = main + part - repositories.length
  const where = [
    main ? `main language of ${plural(main, 'repository', 'repositories')}` : '',
    part
      ? `part of ${plural(part, main ? 'other' : 'repository', main ? 'others' : 'repositories')}`
      : '',
  ].filter(Boolean)
  const sentence = where.join(', ')
  return (
    <div className="pl-7 text-sm text-slate-600">
      <p>
        {sentence.charAt(0).toUpperCase() + sentence.slice(1)}.{' '}
        {main + part === 1 ? 'Created' : 'The first was created'} in {formatMonth(from)}, last
        change in {formatMonth(until)}.
      </p>
      <p>
        {repositories.map(({ name, url, share }, index) => (
          <span key={name}>
            {index ? ', ' : ''}
            <OutsideLink url={url}>{name}</OutsideLink> ({share}%)
          </span>
        ))}
        {more > 0 ? ` and ${more} more` : ''}
      </p>
    </div>
  )
}

/** Links to tick. They start without a tick, because they say who somebody is. */
export function LinksToTake(props: {
  links: Array<ReviewLink & { elsewhere?: boolean }>
  ticked: string[]
  error?: string
  onChange: (ticked: string[]) => void
}) {
  const { links, ticked } = props
  return (
    <Card className="space-y-4">
      <div>
        <h2 className="text-lg font-semibold">Links</h2>
        <p className="text-sm text-slate-600">
          If you tick a link, the companies you apply to from then on see it with your name. It is
          not shown in the talent pool.
        </p>
      </div>
      {links.map(({ key, url, confirmed, current, elsewhere }) => (
        <div key={key} className="space-y-1 text-sm">
          <label className="flex items-start gap-3">
            <input
              type="checkbox"
              className="mt-0.5 h-4 w-4 shrink-0"
              checked={ticked.includes(key)}
              onChange={(e) =>
                props.onChange(
                  e.target.checked ? [...ticked, key] : ticked.filter((other) => other !== key)
                )
              }
            />
            <span className="min-w-0 font-medium break-all text-slate-900">{url}</span>
          </label>
          <p className="pl-7 text-slate-600">
            {confirmed
              ? `${current ? 'On your profile already; this makes it' : 'Shown as'} "confirmed in ${formatMonth(confirmed)}". ${CONFIRMED_MEANS}`
              : 'The website named on your GitHub profile. Shown as "not checked".'}
          </p>
          {elsewhere ? (
            <p className="pl-7 text-amber-800">
              This GitHub account is confirmed on another profile on this site. If you tick it, it
              is confirmed here and no longer there.
            </p>
          ) : null}
        </div>
      ))}
      {props.error ? <p className="text-sm text-red-700">{props.error}</p> : null}
    </Card>
  )
}
