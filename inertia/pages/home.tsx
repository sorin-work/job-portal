import AppLayout from '~/layouts/app_layout'

export default function Home() {
  return (
    <AppLayout title="Jobs">
      <h1 className="text-3xl font-semibold">Find your next job</h1>
      <p className="mt-2 text-slate-600">Job adverts will be listed here.</p>
    </AppLayout>
  )
}
