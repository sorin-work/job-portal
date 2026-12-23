import { router, useForm } from '@inertiajs/react'
import type { FormEvent } from 'react'
import AppLayout from '~/layouts/app_layout'
import { AdminsAreOwners } from '~/components/house'
import { EmbeddedJobsLink } from '~/components/embedded_jobs'
import { PlanLink } from '~/components/plan'
import { OfferTemplatesLink } from '~/components/offer'
import { Button, Card, Field, Select, TextArea, TextInput } from '~/components/ui'

type Props = {
  company: {
    id: number
    name: string
    slug: string
    website: string | null
    location: string | null
    about: string | null
    isHouse: boolean
  }
  canManage: boolean
  hasPlans: boolean
  members: Array<{ id: number; role: string; fullName: string; email: string; isYou: boolean }>
  invitations: Array<{ id: number; email: string; role: string; expiresAt: string }>
}

export default function CompanyPage(props: Props) {
  const profile = useForm({
    name: props.company.name,
    website: props.company.website ?? '',
    location: props.company.location ?? '',
    about: props.company.about ?? '',
  })
  const invite = useForm({ email: '', role: 'member' })

  function saveProfile(event: FormEvent) {
    event.preventDefault()
    profile.transform((data) => ({
      name: data.name,
      website: data.website || undefined,
      location: data.location || undefined,
      about: data.about || undefined,
    }))
    profile.put('/employer/company', { preserveScroll: true })
  }

  function sendInvite(event: FormEvent) {
    event.preventDefault()
    invite.post('/employer/company/invitations', {
      preserveScroll: true,
      onSuccess: () => invite.reset('email'),
    })
  }

  return (
    <AppLayout title="Company">
      <div className="mb-6 flex flex-wrap items-baseline justify-between gap-x-6 gap-y-2">
        <h1 className="text-2xl font-semibold">Company</h1>
        <span className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-brand-700">
          {props.canManage ? (
            <>
              {props.hasPlans ? <PlanLink /> : null}
              <a href="/employer/usage" className="hover:underline">
                AI usage
              </a>
              <a href="/employer/api" className="hover:underline">
                API and webhooks
              </a>
            </>
          ) : null}
          <OfferTemplatesLink />
          <EmbeddedJobsLink />
          <a href={`/companies/${props.company.slug}`} className="hover:underline">
            See the public page
          </a>
        </span>
      </div>

      <div className="grid gap-6 md:grid-cols-2">
        <Card>
          <h2 className="mb-4 text-lg font-semibold">Profile</h2>
          <form onSubmit={saveProfile} className="space-y-4">
            <fieldset disabled={!props.canManage} className="space-y-4">
              <Field label="Name" name="name" error={profile.errors.name}>
                <TextInput
                  name="name"
                  value={profile.data.name}
                  onChange={(e) => profile.setData('name', e.target.value)}
                />
              </Field>
              <Field label="Website" name="website" error={profile.errors.website}>
                <TextInput
                  name="website"
                  type="url"
                  placeholder="https://"
                  value={profile.data.website}
                  onChange={(e) => profile.setData('website', e.target.value)}
                />
              </Field>
              <Field label="Location" name="location" error={profile.errors.location}>
                <TextInput
                  name="location"
                  value={profile.data.location}
                  onChange={(e) => profile.setData('location', e.target.value)}
                />
              </Field>
              <Field label="About" name="about" error={profile.errors.about}>
                <TextArea
                  name="about"
                  rows={5}
                  value={profile.data.about}
                  onChange={(e) => profile.setData('about', e.target.value)}
                />
              </Field>
            </fieldset>
            {props.canManage ? <Button disabled={profile.processing}>Save profile</Button> : null}
          </form>
        </Card>

        <Card>
          <h2 className="mb-4 text-lg font-semibold">Team</h2>
          {props.company.isHouse ? <AdminsAreOwners /> : null}
          <ul className="divide-y divide-slate-100 text-sm">
            {props.members.map((member) => (
              <li key={member.id} className="flex items-center justify-between py-2">
                <span>
                  <span className="font-medium">{member.fullName}</span>
                  {member.isYou ? <span className="text-slate-500"> (you)</span> : null}
                  <span className="block text-slate-500">
                    {member.email} · {member.role}
                  </span>
                </span>
                {props.canManage && !member.isYou ? (
                  <span className="flex gap-3">
                    <Button
                      type="button"
                      variant="link"
                      onClick={() =>
                        router.put(
                          `/employer/company/members/${member.id}/role`,
                          { role: member.role === 'owner' ? 'member' : 'owner' },
                          { preserveScroll: true }
                        )
                      }
                    >
                      {member.role === 'owner' ? 'Make member' : 'Make owner'}
                    </Button>
                    <Button
                      type="button"
                      variant="link"
                      onClick={() => {
                        if (
                          confirm(
                            `Remove ${member.fullName} from the team? API tokens they made stop working.`
                          )
                        ) {
                          router.delete(`/employer/company/members/${member.id}`, {
                            preserveScroll: true,
                          })
                        }
                      }}
                    >
                      Remove
                    </Button>
                  </span>
                ) : member.isYou ? (
                  <Button
                    type="button"
                    variant="link"
                    onClick={() => {
                      if (
                        confirm('Leave the company? You lose access to its adverts and applicants.')
                      ) {
                        router.post('/employer/company/leave')
                      }
                    }}
                  >
                    Leave
                  </Button>
                ) : null}
              </li>
            ))}
          </ul>

          {props.invitations.length > 0 ? (
            <>
              <h3 className="mt-6 mb-2 text-sm font-semibold text-slate-700">Open invitations</h3>
              <ul className="divide-y divide-slate-100 text-sm">
                {props.invitations.map((invitation) => (
                  <li key={invitation.id} className="flex items-center justify-between py-2">
                    <span>
                      {invitation.email}
                      <span className="block text-slate-500">
                        {invitation.role} · until{' '}
                        {new Date(invitation.expiresAt).toLocaleDateString()}
                      </span>
                    </span>
                    {props.canManage ? (
                      <span className="flex gap-3">
                        <Button
                          type="button"
                          variant="link"
                          onClick={() =>
                            router.post(
                              `/employer/company/invitations/${invitation.id}/resend`,
                              {},
                              { preserveScroll: true }
                            )
                          }
                        >
                          Send again
                        </Button>
                        <Button
                          type="button"
                          variant="link"
                          onClick={() =>
                            router.delete(`/employer/company/invitations/${invitation.id}`, {
                              preserveScroll: true,
                            })
                          }
                        >
                          Withdraw
                        </Button>
                      </span>
                    ) : null}
                  </li>
                ))}
              </ul>
            </>
          ) : null}

          {props.canManage ? (
            <form onSubmit={sendInvite} className="mt-6 space-y-3 border-t border-slate-100 pt-4">
              <h3 className="text-sm font-semibold text-slate-700">Invite a colleague</h3>
              <Field label="Email" name="inviteEmail" error={invite.errors.email}>
                <TextInput
                  name="inviteEmail"
                  type="email"
                  value={invite.data.email}
                  onChange={(e) => invite.setData('email', e.target.value)}
                  required
                />
              </Field>
              <Field label="Role" name="inviteRole" error={invite.errors.role}>
                <Select
                  name="inviteRole"
                  value={invite.data.role}
                  onChange={(e) => invite.setData('role', e.target.value)}
                >
                  <option value="member">Member: adverts and applicants</option>
                  <option value="owner">Owner: also the team and the profile</option>
                </Select>
              </Field>
              <Button disabled={invite.processing}>Send invitation</Button>
            </form>
          ) : null}
        </Card>
      </div>
    </AppLayout>
  )
}
