import {
  formatDuration,
  formatPeriod,
  formatSkillDetail,
  formatStudyYears,
  type ProfileEducation,
  type ProfileExperience,
  type ProfileSkill,
} from '@domain/profile'
import ProfileLinks, { type ShownLink } from '~/components/profile_links'
import TestPassed, { TestPassedNote } from '~/components/skill_test_badge'

export type ProfileCopyData = {
  experienceMonths: number
  skills: Array<Pick<ProfileSkill, 'name' | 'level' | 'years' | 'testPassed'>>
  experiences: Array<Omit<ProfileExperience, 'id' | 'source'>>
  educations: Array<Omit<ProfileEducation, 'id' | 'source'>>
  links: ShownLink[]
}

type Job = ProfileCopyData['experiences'][number]
type Study = ProfileCopyData['educations'][number]

export function ExperienceText({ job }: { job: Job }) {
  return (
    <div className="min-w-0 text-sm">
      <p className="font-medium break-words text-slate-900">{job.title}</p>
      <p className="break-words text-slate-700">
        {[job.company, job.location].filter(Boolean).join(', ')}
      </p>
      <p className="text-slate-500">{formatPeriod(job)}</p>
      {job.description ? (
        <p className="mt-1 break-words whitespace-pre-line text-slate-800">{job.description}</p>
      ) : null}
    </div>
  )
}

export function EducationText({ study }: { study: Study }) {
  const years = formatStudyYears(study)
  return (
    <div className="min-w-0 text-sm">
      <p className="font-medium break-words text-slate-900">{study.school}</p>
      {study.degree || study.field ? (
        <p className="break-words text-slate-700">
          {[study.degree, study.field].filter(Boolean).join(', ')}
        </p>
      ) : null}
      {years ? <p className="text-slate-500">{years}</p> : null}
    </div>
  )
}

/**
 * The profile as it was sent with an application, for reading only.
 */
export default function ProfileCopy({ profile }: { profile: ProfileCopyData }) {
  return (
    <div className="space-y-5">
      {profile.skills.length > 0 ? (
        <section>
          <h3 className="mb-2 text-sm font-semibold text-slate-700">Skills</h3>
          <ul className="flex flex-wrap gap-2 text-sm">
            {profile.skills.map((skill) => {
              const detail = formatSkillDetail(skill)
              return (
                <li key={skill.name} className="rounded bg-slate-100 px-2 py-1 break-words">
                  {skill.name}
                  {detail ? <span className="text-slate-600"> ({detail})</span> : null}
                  <TestPassed when={skill.testPassed} />
                </li>
              )
            })}
          </ul>
          <TestPassedNote skills={profile.skills} />
        </section>
      ) : null}
      {profile.experiences.length > 0 ? (
        <section>
          <h3 className="mb-2 text-sm font-semibold text-slate-700">
            Experience{' '}
            <span className="font-normal text-slate-500">
              ({formatDuration(profile.experienceMonths)} in total)
            </span>
          </h3>
          <ul className="space-y-4">
            {profile.experiences.map((job, index) => (
              <li key={index}>
                <ExperienceText job={job} />
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {profile.educations.length > 0 ? (
        <section>
          <h3 className="mb-2 text-sm font-semibold text-slate-700">Education</h3>
          <ul className="space-y-3">
            {profile.educations.map((study, index) => (
              <li key={index}>
                <EducationText study={study} />
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      <ProfileLinks links={profile.links} />
    </div>
  )
}
