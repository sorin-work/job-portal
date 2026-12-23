import { Link, useForm } from '@inertiajs/react'
import type { FormEvent } from 'react'
import AppLayout from '~/layouts/app_layout'
import StatusBadge from '~/components/status_badge'
import { Alert, Button, Card } from '~/components/ui'
import { ROLE_LABELS, ROLE_REACH, ROLE_TEXT, TEAM_ROLES, type TeamRole } from '@domain/team_rights'

type Props = {
  member: { id: number; role: TeamRole; fullName: string; email: string; isYou: boolean }
  given: number[]
  adverts: Array<{ id: number; title: string; status: string }>
}

/** The role of one member, and the adverts that go with it. */
export default function MemberPage({ member, given, adverts }: Props) {
  const form = useForm({ role: member.role, adverts: given })
  const { role } = form.data
  const reach = ROLE_REACH[role]
  const narrower = role !== member.role && reach !== 'company'

  function submit(event: FormEvent) {
    event.preventDefault()
    const losing =
      ROLE_REACH[member.role] !== reach || given.some((id) => !form.data.adverts.includes(id))
    if (
      losing &&
      reach !== 'company' &&
      !confirm(
        `${member.fullName} is taken out of the talks with applicants they cannot see any more. Go on?`
      )
    ) {
      return
    }
    form.transform((data) => ({
      role: data.role,
      ...(reach === 'adverts' ? { adverts: data.adverts } : {}),
    }))
    form.put(`/employer/company/members/${member.id}/role`)
  }

  return (
    <AppLayout title={`Role of ${member.fullName}`}>
      <Link href="/employer/company" className="text-sm text-brand-700 hover:underline">
        Company
      </Link>
      <h1 className="text-2xl font-semibold break-words">{member.fullName}</h1>
      <p className="mb-6 text-sm break-words text-slate-600">
        {member.email}
        {member.isYou ? ' (you)' : ''}
      </p>
      <form onSubmit={submit} className="max-w-3xl space-y-6">
        <Card>
          <fieldset>
            <legend className="mb-3 font-semibold">Role</legend>
            <div className="space-y-3">
              {TEAM_ROLES.map((option) => (
                <label key={option} className="flex items-start gap-3 text-sm">
                  <input
                    type="radio"
                    name="role"
                    className="mt-1"
                    value={option}
                    checked={role === option}
                    onChange={() => form.setData('role', option)}
                  />
                  <span>
                    <span className="font-medium">{ROLE_LABELS[option]}</span>
                    <span className="block text-slate-600">{ROLE_TEXT[option]}</span>
                  </span>
                </label>
              ))}
            </div>
          </fieldset>
          {form.errors.role ? (
            <p className="mt-2 text-sm text-red-700">{form.errors.role}</p>
          ) : null}
        </Card>

        {reach === 'adverts' ? (
          <Card>
            <fieldset>
              <legend className="mb-1 font-semibold">Their adverts</legend>
              <p className="mb-3 text-sm text-slate-600">
                Of all other adverts they see nothing, not even how many there are.
              </p>
              {adverts.length ? (
                <div className="max-h-96 space-y-2 overflow-y-auto">
                  {adverts.map((advert) => (
                    <label key={advert.id} className="flex items-start gap-2 text-sm">
                      <input
                        type="checkbox"
                        className="mt-1"
                        checked={form.data.adverts.includes(advert.id)}
                        onChange={(e) =>
                          form.setData(
                            'adverts',
                            e.target.checked
                              ? [...form.data.adverts, advert.id]
                              : form.data.adverts.filter((id) => id !== advert.id)
                          )
                        }
                      />
                      <span className="min-w-0 break-words">
                        {advert.title} <StatusBadge status={advert.status} />
                      </span>
                    </label>
                  ))}
                </div>
              ) : (
                <p className="text-sm text-slate-600">There is no advert yet.</p>
              )}
            </fieldset>
          </Card>
        ) : null}

        {reach === 'applicants' ? (
          <Alert kind="info">
            {narrower
              ? 'They keep the applicants they have a talk with ahead of them. Give them others on the page of an applicant.'
              : 'Give them applicants on the page of an applicant, or choose them for a talk.'}
          </Alert>
        ) : null}
        {member.isYou && role !== member.role ? (
          <Alert kind="info">
            This is you. You cannot take it back yourself: another owner would have to.
          </Alert>
        ) : null}
        <Button disabled={form.processing || !form.isDirty}>Save</Button>
      </form>
    </AppLayout>
  )
}
