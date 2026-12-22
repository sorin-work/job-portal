import { router } from '@inertiajs/react'
import { useState } from 'react'
import { Button } from '~/components/ui'

/**
 * The button that has the CV read, and what happens to its text. The two
 * belong together: nobody should find out afterwards.
 */
export default function CvImportStart({ label }: { label: string }) {
  const [busy, setBusy] = useState(false)
  return (
    <div className="space-y-3 text-sm">
      <p>
        An AI model reads your CV and suggests skills, jobs and education. You check and change them
        before anything is saved.
      </p>
      <p>
        For this, the text of your CV is sent to the AI model this site is configured with. The file
        is not, and lines about your age, nationality or family are left out where they are
        recognised.{' '}
        <a href="/privacy" className="text-brand-700 underline">
          Privacy
        </a>
      </p>
      <Button
        type="button"
        disabled={busy}
        onClick={() =>
          router.post(
            '/profile/cv-import',
            {},
            { onStart: () => setBusy(true), onFinish: () => setBusy(false) }
          )
        }
      >
        {label}
      </Button>
    </div>
  )
}
