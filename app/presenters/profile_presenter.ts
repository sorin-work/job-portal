import type Application from '#models/application'
import { readSnapshot, totalExperienceMonths } from '#domain/profile'

/**
 * The profile copy on an application, for the employer and the candidate.
 * Ids and where an entry came from stay out. A job that went on is counted
 * up to the day of applying, so the total does not grow with the copy.
 */
export function serializeProfileCopy(application: Application) {
  const copy = readSnapshot(application.profileSnapshot)
  if (!copy) return null
  return {
    experienceMonths: totalExperienceMonths(copy.experiences, application.createdAt.toJSDate()),
    skills: copy.skills.map(({ name, level, years, testPassed }) => ({
      name,
      level,
      years,
      ...(testPassed ? { testPassed } : {}),
    })),
    experiences: copy.experiences.map(
      ({ title, company, location, startMonth, endMonth, description }) => ({
        title,
        company,
        location,
        startMonth,
        endMonth,
        description,
      })
    ),
    educations: copy.educations.map(({ school, degree, field, startYear, endYear }) => ({
      school,
      degree,
      field,
      startYear,
      endYear,
    })),
    links: (copy.links ?? []).map(({ url, confirmed }) => ({ url, confirmed: confirmed ?? null })),
  }
}
