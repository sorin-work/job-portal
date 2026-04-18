import AppLayout from '~/layouts/app_layout'

export default function ServerError() {
  return (
    <AppLayout title="Something went wrong">
      <div className="py-16 text-center">
        <h1 className="text-2xl font-semibold">Something went wrong</h1>
        <p className="mt-2 text-slate-600">
          That did not work on our side. Please try again in a moment.
        </p>
      </div>
    </AppLayout>
  )
}
