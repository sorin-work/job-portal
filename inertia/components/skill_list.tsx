import { hasMarkedSkills, type JobSkill } from '@domain/matching'

/**
 * The skills an advert asks for. Adverts whose tags were never marked show
 * them as plain tags.
 */
export default function SkillList({ skills }: { skills: JobSkill[] }) {
  if (!skills.length) return null
  if (!hasMarkedSkills(skills)) return <Skills skills={skills} />
  const required = skills.filter((skill) => skill.required)
  const nice = skills.filter((skill) => !skill.required)
  return (
    <>
      {required.length ? <Skills title="Required" skills={required} /> : null}
      {nice.length ? <Skills title="Nice to have" skills={nice} /> : null}
    </>
  )
}

function Skills({ title, skills }: { title?: string; skills: JobSkill[] }) {
  return (
    <section className="mt-6">
      {title ? <h2 className="mb-2 text-sm font-semibold text-slate-700">{title}</h2> : null}
      <ul className="flex flex-wrap gap-1.5">
        {skills.map((skill) => (
          <li
            key={skill.slug}
            className="rounded bg-slate-100 px-2 py-0.5 text-xs break-words text-slate-700"
          >
            {skill.name}
            {skill.minYears
              ? `, ${skill.minYears}+ ${skill.minYears === 1 ? 'year' : 'years'}`
              : ''}
          </li>
        ))}
      </ul>
    </section>
  )
}
