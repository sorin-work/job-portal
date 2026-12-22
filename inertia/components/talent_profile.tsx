import { formatSkillDetail } from '@domain/profile'
import TestPassed, { TestPassedNote } from '~/components/skill_test_badge'
import {
  formatExperience,
  formatYears,
  type PublicCandidate,
  type TalentCard,
} from '@domain/talent'

/** "Netherlands · 6 years of experience" */
export function TalentFacts(props: {
  candidate: Pick<PublicCandidate, 'country' | 'experienceYears'>
}) {
  const { country, experienceYears } = props.candidate
  const facts = [country, formatExperience(experienceYears)].filter(Boolean)
  return facts.length ? <p className="text-sm text-slate-600">{facts.join(' · ')}</p> : null
}

export function TalentSkills(props: { skills: PublicCandidate['skills']; more?: number }) {
  if (!props.skills.length) return null
  return (
    <ul className="flex flex-wrap gap-2 text-sm">
      {props.skills.map((skill) => {
        const detail = formatSkillDetail(skill)
        return (
          <li key={skill.name} className="rounded bg-slate-100 px-2 py-1 break-words">
            {skill.name}
            {detail ? <span className="text-slate-600"> ({detail})</span> : null}
            <TestPassed when={skill.testPassed} />
          </li>
        )
      })}
      {props.more ? <li className="px-1 py-1 text-slate-600">and {props.more} more</li> : null}
    </ul>
  )
}

export function TalentJob(props: { job: TalentCard['experiences'][number] }) {
  const { job } = props
  return (
    <p className="text-sm break-words">
      <span className="font-medium text-slate-900">{job.title}</span>
      {job.company ? <span className="text-slate-700">, {job.company}</span> : null}
      <span className="text-slate-500"> ({formatYears(job)})</span>
    </p>
  )
}

/**
 * Everything a company sees before the candidate says yes. The candidate's
 * preview is this component with the same data.
 */
export default function TalentProfile({ candidate }: { candidate: PublicCandidate }) {
  return (
    <div className="space-y-5">
      <div>
        <p className="text-lg font-semibold break-words text-slate-900">
          {candidate.headline ?? 'No headline'}
        </p>
        <TalentFacts candidate={candidate} />
      </div>
      {candidate.summary ? (
        <p className="text-sm break-words whitespace-pre-line text-slate-800">
          {candidate.summary}
        </p>
      ) : null}
      {candidate.generalInterviews.length > 0 ? (
        <p className="text-sm text-slate-800">
          Has taken a general interview: {candidate.generalInterviews.join(', ')}. It can be
          attached to an application, and only then a company can read it.
        </p>
      ) : null}
      {candidate.skills.length > 0 ? (
        <section>
          <h3 className="mb-2 text-sm font-semibold text-slate-700">Skills</h3>
          <TalentSkills skills={candidate.skills} />
          <TestPassedNote skills={candidate.skills} />
        </section>
      ) : null}
      {candidate.experiences.length > 0 ? (
        <section>
          <h3 className="mb-2 text-sm font-semibold text-slate-700">Experience</h3>
          <ul className="space-y-4">
            {candidate.experiences.map((job, index) => (
              <li key={index}>
                <TalentJob job={job} />
                {job.description ? (
                  <p className="mt-1 text-sm break-words whitespace-pre-line text-slate-800">
                    {job.description}
                  </p>
                ) : null}
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  )
}
