import { Link } from '@inertiajs/react'
import { useState } from 'react'
import AppLayout from '~/layouts/app_layout'
import { Card } from '~/components/ui'
import { CopyCode, ListPreview } from '~/components/embedded_jobs'
import { THEMES, snippets, type Theme } from '@domain/embedded_jobs'

type Props = {
  origin: string
  /** "12-acme" */
  company: string
  applied: { total: number; fromSite: number }
}

const people = (count: number) => (count === 1 ? '1 person' : `${count} people`)

export default function EmbeddedJobs({ origin, company, applied }: Props) {
  const [theme, setTheme] = useState<Theme>('light')
  const code = snippets(origin, company, theme)

  return (
    <AppLayout title="Jobs on your own site">
      <Link href="/employer/company" className="text-sm text-brand-700 hover:underline">
        Company
      </Link>
      <h1 className="mb-2 text-2xl font-semibold">Jobs on your own site</h1>
      <p className="mb-6 text-slate-700">
        Show your open adverts on your website. The list is always the one from here: an advert that
        you publish appears, and one that ends or is closed goes, within a minute. People read the
        advert and apply here.
      </p>

      <div className="space-y-6">
        <Card>
          <fieldset>
            <legend className="mb-2 font-semibold">Look</legend>
            <div className="flex gap-6 text-sm">
              {(Object.keys(THEMES) as Theme[]).map((key) => (
                <label key={key} className="flex items-center gap-2">
                  <input
                    type="radio"
                    name="theme"
                    checked={theme === key}
                    onChange={() => setTheme(key)}
                  />
                  {THEMES[key]}
                </label>
              ))}
            </div>
          </fieldset>
          <h2 className="mt-5 mb-2 font-semibold">Preview</h2>
          <ListPreview path={code.preview} />
          <p className="mt-2 text-xs text-slate-500">
            This is what visitors get. The links work and open the advert.
          </p>
        </Card>

        <Card>
          <h2 className="mb-1 font-semibold">With a script</h2>
          <p className="mb-3 text-sm text-slate-700">
            Paste this where the list should be. It is always as high as the list needs. Where
            scripts are blocked, visitors see the link instead.
          </p>
          <CopyCode code={code.script} label="Code with a script" rows={5} />
        </Card>

        <Card>
          <h2 className="mb-1 font-semibold">Without a script</h2>
          <p className="mb-3 text-sm text-slate-700">
            For websites that do not let you add scripts. The height is fixed, so change the number
            if it does not fit; a longer list scrolls.
          </p>
          <CopyCode code={code.frame} label="Code without a script" rows={3} />
        </Card>

        <Card>
          <h2 className="mb-1 font-semibold">For developers</h2>
          <p className="mb-3 text-sm text-slate-700">
            The same list as JSON, to build a page of your own. It needs no token, and pages of any
            website can read it, because everything in it is public here.
          </p>
          <CopyCode code={code.json} label="Address of the list as JSON" rows={1} />
          <p className="mt-4 text-sm text-slate-700">
            If your website has a security policy (CSP), it has to allow {origin} in{' '}
            <code>script-src</code> and <code>frame-src</code> for the script, in{' '}
            <code>frame-src</code> for the code without one, and in <code>connect-src</code> for the
            JSON.
          </p>
        </Card>

        <Card>
          <h2 className="mb-1 font-semibold">Who came from there</h2>
          <p className="text-sm text-slate-700">
            {applied.total === 0
              ? 'Nobody has applied in the last six months.'
              : `${people(applied.total)} applied in the last six months, and ${
                  applied.fromSite === 0 ? 'none' : applied.fromSite
                } of them came from your own site.`}{' '}
            Applicants can leave that out, and we do not count who only looks.
          </p>
        </Card>
      </div>
    </AppLayout>
  )
}
