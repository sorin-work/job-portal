import { router } from '@inertiajs/react'
import { useState } from 'react'
import { Button, Card } from '~/components/ui'

export type MeaningChoiceData = { offered: boolean; agreed: boolean }

/**
 * Asks a candidate whether their profile may go to the model that compares
 * texts. Nothing is shown on a site without such a model, except to people who
 * said yes before: they can always take it back.
 */
export function MeaningChoice({ choice }: { choice: MeaningChoiceData }) {
  const [busy, setBusy] = useState(false)
  if (!choice.offered && !choice.agreed) return null

  const choose = (agreed: boolean) =>
    router.put(
      '/profile/meaning',
      { agreed },
      {
        preserveScroll: true,
        onStart: () => setBusy(true),
        onFinish: () => setBusy(false),
      }
    )

  return (
    <Card className="mt-6">
      <h2 className="text-lg font-semibold">
        {choice.agreed ? 'You are matched by meaning too' : 'Match by meaning as well?'}
      </h2>
      <div className="mt-1 space-y-2 text-sm text-slate-700">
        <p>
          "Built payment systems" and "fintech backend" share no word and mean nearly the same. An
          AI model can notice that, so you find adverts that use other words than you do. If you let
          companies find you, they can find you in the same way.
        </p>
        <p>
          {choice.agreed ? 'For that' : 'If you say yes,'} your headline, your skills and the titles
          and descriptions of your jobs are sent to the AI model this site is set up with, which may
          belong to another company, and again when you change them. We take out names, contact
          details, employers, and lines about age, nationality, gender or family as far as the
          software recognises them. Your text about yourself, places, dates and education are not
          sent. We keep a row of numbers that stands for the text.
        </p>
        {!choice.offered ? (
          <p>This site does not do that at the moment, so nothing is sent. You said yes before.</p>
        ) : null}
        <p>
          {choice.agreed
            ? 'When you switch it off, these numbers are deleted at once.'
            : 'Without it everything works as before. You can switch it off at any time, and the numbers are deleted then.'}
        </p>
      </div>
      <Button
        type="button"
        variant="secondary"
        className="mt-4"
        disabled={busy}
        onClick={() => choose(!choice.agreed)}
      >
        {choice.agreed ? 'Stop matching me by meaning' : 'Yes, match me by meaning'}
      </Button>
    </Card>
  )
}

/** Why an entry is in a list although nothing on it was asked for. */
export function ByMeaning({ children }: { children: string }) {
  return (
    <span className="block text-sm break-words text-slate-700">
      <span className="font-medium">Found by meaning:</span> {children}
    </span>
  )
}
