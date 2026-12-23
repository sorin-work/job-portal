import env from '#start/env'
import { GithubClient } from '#services/github/client'

const address = (value: string | undefined, usual: string) => (value || usual).replace(/\/+$/, '')

/** Null when this site is not registered at GitHub; then nothing about it shows. */
export function githubClient(): GithubClient | null {
  const clientId = env.get('GITHUB_CLIENT_ID')
  const clientSecret = env.get('GITHUB_CLIENT_SECRET')
  if (!clientId || !clientSecret) return null
  return new GithubClient({
    clientId,
    clientSecret,
    webUrl: address(env.get('GITHUB_URL'), 'https://github.com'),
    apiUrl: address(env.get('GITHUB_API_URL'), 'https://api.github.com'),
  })
}
