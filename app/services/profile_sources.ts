import type { CvImportStatus } from '#models/cv_import'
import { currentCvImport } from '#services/cv_import_service'
import { githubClient } from '#services/github/registry'

export type ProfileSources = {
  github: { available: boolean; status: CvImportStatus | null }
  linkedin: { status: CvImportStatus | null }
}

/** For the profile page: where else a profile can come from, and what waits there. */
export async function profileSources(userId: number): Promise<ProfileSources> {
  const github = await currentCvImport(userId, 'github')
  const linkedin = await currentCvImport(userId, 'linkedin')
  return {
    github: { available: githubClient() !== null, status: github?.status ?? null },
    linkedin: { status: linkedin?.status ?? null },
  }
}
