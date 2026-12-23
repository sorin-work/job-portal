import { Link } from '@inertiajs/react'
import AppLayout from '~/layouts/app_layout'
import { UseCards, type ExplainedUse } from '~/components/what_ai_does'

type Props = { company: { name: string; slug: string }; uses: ExplainedUse[] }

export default function CompanyAi({ company, uses }: Props) {
  return (
    <AppLayout title={`What AI does at ${company.name}`}>
      <Link href={`/companies/${company.slug}`} className="text-sm text-brand-700 hover:underline">
        {company.name}
      </Link>
      <h1 className="text-2xl font-semibold">What AI does at {company.name}</h1>
      <div className="mt-2 mb-6 space-y-2 text-sm text-slate-700">
        <p>
          This page is made from the settings that are in use right now. What is not on it is not
          switched on for this company on this site. What the company does with other programs is
          not known here.
        </p>
        <p>
          If you want to know which model it is, or which part it had in a decision about you, ask
          the company.
        </p>
      </div>
      <UseCards uses={uses} />
      <p className="mt-6 text-sm text-slate-700">
        What is stored about you, and what you can switch on for yourself, is on the{' '}
        <Link href="/privacy" className="text-brand-700 hover:underline">
          privacy page
        </Link>
        .
      </p>
    </AppLayout>
  )
}
