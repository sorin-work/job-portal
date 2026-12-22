import { formatMonth } from '@domain/profile'

/**
 * Next to a skill with a passed test. Nothing at all otherwise, for the
 * reader and for the page: a missing test has many reasons.
 */
export default function TestPassed({ when }: { when?: string | true }) {
  if (!when) return null
  return (
    <span className="ml-2 inline-block rounded-full bg-green-100 px-2 text-xs font-medium text-green-900">
      Test passed{when === true ? '' : ` ${formatMonth(when)}`}
    </span>
  )
}

/** What the badge is worth, below a list that has one. */
export function TestPassedNote(props: { skills: Array<{ testPassed?: string | true }> }) {
  if (!props.skills.some((skill) => skill.testPassed)) return null
  return (
    <p className="mt-2 text-xs text-slate-500">
      Test passed: a timed multiple-choice test on this site, taken without supervision.
    </p>
  )
}
