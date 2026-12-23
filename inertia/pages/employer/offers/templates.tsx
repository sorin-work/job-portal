import { Link, router, useForm } from '@inertiajs/react'
import { useState, type FormEvent } from 'react'
import OfferTextField from '~/components/offer_text_field'
import AppLayout from '~/layouts/app_layout'
import { Button, Card, Field, TextInput } from '~/components/ui'
import { OFFER_EXAMPLES, OFFER_LIMITS } from '@domain/offer'

type Template = { id: number; name: string; body: string }

function TemplateForm(props: { template: Template | null; onDone: () => void }) {
  const { template, onDone } = props
  const form = useForm({ name: template?.name ?? '', body: template?.body ?? '' })

  function submit(event: FormEvent) {
    event.preventDefault()
    const options = { preserveScroll: true, onSuccess: onDone }
    if (template) form.put(`/employer/offer-templates/${template.id}`, options)
    else form.post('/employer/offer-templates', options)
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      <Field label="Name" name="name" error={form.errors.name} hint="Only your team sees it.">
        <TextInput
          name="name"
          maxLength={80}
          value={form.data.name}
          onChange={(event) => form.setData('name', event.target.value)}
          required
        />
      </Field>
      {!form.data.body ? (
        <p className="flex flex-wrap gap-4 text-sm">
          Start from our example for
          <button
            type="button"
            className="text-brand-700 underline"
            onClick={() => form.setData('body', OFFER_EXAMPLES.employee)}
          >
            employees
          </button>
          <button
            type="button"
            className="text-brand-700 underline"
            onClick={() => form.setData('body', OFFER_EXAMPLES.contractor)}
          >
            contractors
          </button>
        </p>
      ) : null}
      <OfferTextField
        value={form.data.body}
        onChange={(body) => form.setData('body', body)}
        error={form.errors.body}
      />
      <div className="flex gap-3">
        <Button disabled={form.processing}>Save</Button>
        <Button type="button" variant="secondary" onClick={onDone}>
          Cancel
        </Button>
      </div>
    </form>
  )
}

export default function OfferTemplates(props: { templates: Template[]; canManage: boolean }) {
  const { templates, canManage } = props
  const [editing, setEditing] = useState<number | 'new' | null>(null)
  const close = () => setEditing(null)

  return (
    <AppLayout title="Offer templates">
      <Link href="/employer/company" className="text-sm text-brand-700 hover:underline">
        Company
      </Link>
      <h1 className="mb-2 text-2xl font-semibold">Offer templates</h1>
      <p className="mb-6 text-sm text-slate-600">
        Texts your team starts an offer from. Pay, role and dates are filled in for each offer.
        Changing a template changes no offer that exists already.
        {canManage ? '' : ' Owners of the company can change them.'}
      </p>
      <div className="space-y-4">
        {templates.map((template) => (
          <Card key={template.id}>
            {editing === template.id ? (
              <TemplateForm template={template} onDone={close} />
            ) : (
              <>
                <div className="flex flex-wrap items-baseline justify-between gap-3">
                  <h2 className="font-semibold">{template.name}</h2>
                  {canManage ? (
                    <span className="flex gap-4 text-sm">
                      <button
                        type="button"
                        className="text-brand-700 hover:underline"
                        aria-label={`Edit ${template.name}`}
                        onClick={() => setEditing(template.id)}
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        className="text-red-700 hover:underline"
                        aria-label={`Delete ${template.name}`}
                        onClick={() => {
                          if (confirm(`Delete the template "${template.name}"?`)) {
                            router.delete(`/employer/offer-templates/${template.id}`, {
                              preserveScroll: true,
                            })
                          }
                        }}
                      >
                        Delete
                      </button>
                    </span>
                  ) : null}
                </div>
                <p className="mt-2 line-clamp-4 text-sm whitespace-pre-line text-slate-600">
                  {template.body}
                </p>
              </>
            )}
          </Card>
        ))}
        {templates.length === 0 && editing !== 'new' ? (
          <Card>
            <p className="text-sm text-slate-600">
              There is none yet. Without one an offer can start from our example.
            </p>
          </Card>
        ) : null}
        {editing === 'new' ? (
          <Card>
            <h2 className="mb-4 font-semibold">New template</h2>
            <TemplateForm template={null} onDone={close} />
          </Card>
        ) : canManage && templates.length < OFFER_LIMITS.templates ? (
          <Button type="button" variant="secondary" onClick={() => setEditing('new')}>
            Add a template
          </Button>
        ) : null}
      </div>
    </AppLayout>
  )
}
