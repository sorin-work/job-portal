import { Link } from '@inertiajs/react'

export default function Pagination(props: {
  currentPage: number
  lastPage: number
  href: (page: number) => string
}) {
  if (props.lastPage <= 1) return null
  const { currentPage, lastPage } = props
  return (
    <nav className="mt-6 flex items-center justify-between text-sm" aria-label="Pages">
      {currentPage > 1 ? (
        <Link
          href={props.href(currentPage - 1)}
          className="text-brand-700 hover:underline"
          rel="prev"
        >
          Previous
        </Link>
      ) : (
        <span />
      )}
      <span className="text-slate-600">
        Page {currentPage} of {lastPage}
      </span>
      {currentPage < lastPage ? (
        <Link
          href={props.href(currentPage + 1)}
          className="text-brand-700 hover:underline"
          rel="next"
        >
          Next
        </Link>
      ) : (
        <span />
      )}
    </nav>
  )
}
