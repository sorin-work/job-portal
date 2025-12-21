import AppLayout from '~/layouts/app_layout'

export default function Dashboard(props: { company: { id: number; name: string; slug: string } }) {
  return (
    <AppLayout title="Employer dashboard">
      <h1 className="text-2xl font-semibold">{props.company.name}</h1>
      <p className="mt-2 text-slate-600">Your adverts and applicants will show up here.</p>
    </AppLayout>
  )
}
