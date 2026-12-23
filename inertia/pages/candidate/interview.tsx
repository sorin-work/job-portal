import { Link, router, usePoll } from '@inertiajs/react'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import AppLayout from '~/layouts/app_layout'
import { Alert, Button, Card } from '~/components/ui'
import InterviewQuestion, { EarlierAnswers, drafts } from '~/components/interview_question'
import { forgetRecording } from '~/components/interview_signals'
import {
  GENERAL_READERS,
  StopGeneral,
  generalEnd,
  generalFacts,
  type GeneralInterview,
} from '~/components/general_interview'
import {
  PersonWish,
  TimeChoice,
  useTimeChoice,
  type ChosenTime,
  type OwnPerson,
} from '~/components/adjustments'
import KeptRecordings, { type KeptRecording } from '~/components/kept_recordings'
import PracticeLink from '~/components/practice_link'
import SpokenAnswer, { speakingFact, type Voice } from '~/components/spoken_answer'
import { AiBeforeInterview } from '~/components/what_ai_does'
import { PostFailed, postJson } from '~/lib/post_json'
import { companyWithClient } from '@domain/house'
import {
  INTERVIEW_BLOCKS,
  INTERVIEW_TERMS,
  type InterviewBlock,
  type InterviewEnd,
  type InterviewStatus,
} from '@domain/interview'
import type { MoreTime } from '@domain/adjustments'
import type { BrowserSignals } from '@domain/answer_recording'
import { signalsNotice, type AnswerSignals } from '@domain/interview_signals'

type InterviewProps = {
  id: number
  applicationId: number | null
  /** Set for a general interview, which has no application and no company. */
  general: GeneralInterview | null
  status: InterviewStatus
  endReason: InterviewEnd | null
  block: InterviewBlock | null
  expired: boolean
  expiresAt: string
  job: { title: string; company: string; client: string | null; path: string; ai: string | null }
  introduction: string | null
  topics: string[]
  minutes: number
  /** What is chosen at first, where a start and so a choice is possible. */
  timeChoice: MoreTime | null
  person: OwnPerson | null
  maxQuestions: number
  question: { position: number; number: number; body: string } | null
  voice: Voice | null
  recordings: KeptRecording[]
  paused: boolean
  waiting: boolean
  secondsLeft: number
  answered: Array<{ question: string; answer: string; signals?: AnswerSignals }>
  /** Whether the candidate agreed that it is noted how answers are written. */
  records: boolean
}

function PersonInstead({ interview }: { interview: InterviewProps }) {
  const started = interview.status === 'active'
  if (interview.general) return <StopGeneral general={interview.general} started={started} />
  return (
    <Card>
      <h2 className="mb-1 font-semibold">Would you rather talk to a person?</h2>
      <p className="mb-3 text-sm text-slate-600">
        That is fine and does not count against you. The team of {interview.job.company} is told and
        answers you, and your application stays as it is.
      </p>
      <Button
        type="button"
        variant="secondary"
        onClick={() => {
          const question = started
            ? 'Stop the interview and ask to talk to a person? The answers you sent stay with the team. You cannot go back to the interview.'
            : 'Ask to talk to a person instead? The team is told.'
          if (confirm(question)) router.post(`/interviews/${interview.id}/person`)
        }}
      >
        I would rather talk to a person
      </Button>
    </Card>
  )
}

function Introduction({
  interview,
  onStarted,
}: {
  interview: InterviewProps
  onStarted: () => void
}) {
  const [consent, setConsent] = useState(false)
  const [starting, setStarting] = useState(false)
  const [time, setTime] = useTimeChoice(interview.timeChoice)
  const { company } = interview.job
  const { general } = interview
  const readers = general ? GENERAL_READERS : `the team of ${company} reads them`
  // Whoever changes what happens to the answers raises INTERVIEW_TERMS. Some
  // are replaced by their name for a general interview, see generalFacts.
  const facts: Array<[string, string]> = [
    [
      'Who asks',
      'An AI model, a computer program and not a person. It gets the advert, the topics and your answers, but not your name, your CV or your profile.',
    ],
    [
      'How long it takes',
      `Up to ${interview.minutes} minutes and ${interview.maxQuestions} questions. The clock only runs while a question is waiting for your answer, so you can take a break between two questions. You can choose more time below. When the time is up, what you have typed is sent.`,
    ],
    [
      'What is stored',
      `The questions, your answers and when you gave them. To write the next question, and to suggest scores, your answers are sent to the AI models that ${general ? 'this site' : `this site or ${company}`} has set up, which may be run by another company.`,
    ],
    ['What is noted about how you write', signalsNotice(general ? null : company)],
    [
      'Who reads it',
      `The team of ${company}, once the interview is over, and you. A person decides about your application, not a program.`,
    ],
    [
      'What a program does with your answers',
      `When the interview is over, an AI model may suggest a score from 1 to 5 for each topic, with a reason and quotes from your answers. It is told to ignore spelling and grammar. The team of ${company} sees these suggestions next to your answers and can correct them. They move or reject nobody. Once ${company} has decided, or earlier if it lets you, you can read here in words how each topic was judged, and ask once that a person looks at it again. The numbers are not shown to you here, but you can ask the company for them and for an explanation.`,
    ],
    ...(general ? [] : [speakingFact(company)]),
    [
      'If something goes wrong',
      'Every answer is saved before the next question is asked for. You can reload the page or come back later and go on, but the clock of an open question goes on too.',
    ],
    [
      'What you do not have to say',
      'You never have to talk about your age, family, health, origin, religion or anything like it. You can leave out any question by saying so.',
    ],
  ]

  function submit(event: FormEvent) {
    event.preventDefault()
    router.post(
      `/interviews/${interview.id}/start`,
      { consent, terms: INTERVIEW_TERMS, ...time },
      {
        onStart: () => {
          setStarting(true)
          onStarted()
        },
        onFinish: () => setStarting(false),
      }
    )
  }

  return (
    <div className="space-y-6">
      {interview.introduction ? (
        <Card>
          <h2 className="mb-2 font-semibold">
            {general ? 'About this interview' : `From ${company}`}
          </h2>
          <p className="text-sm whitespace-pre-line text-slate-800">{interview.introduction}</p>
        </Card>
      ) : null}
      <Card>
        <h2 className="mb-3 font-semibold">Before you start</h2>
        <dl className="space-y-3 text-sm">
          {(general ? generalFacts(facts, general) : facts).map(([term, text]) => (
            <div key={term}>
              <dt className="font-medium text-slate-700">{term}</dt>
              <dd className="text-slate-800">{text}</dd>
            </div>
          ))}
          <div>
            <dt className="font-medium text-slate-700">What it is about</dt>
            <dd>
              <ul className="list-disc pl-5 text-slate-800">
                {interview.topics.map((topic) => (
                  <li key={topic}>{topic}</li>
                ))}
              </ul>
            </dd>
          </div>
        </dl>
        <AiBeforeInterview href={interview.job.ai} company={company} />
        {interview.block ? (
          <div className="mt-5">
            <Alert kind="info">{INTERVIEW_BLOCKS[interview.block]}</Alert>
          </div>
        ) : (
          <form onSubmit={submit} className="mt-5 space-y-4 border-t border-slate-200 pt-5">
            <TimeChoice minutes={interview.minutes} value={time} onChange={setTime} />
            <label className="flex items-start gap-2 text-sm">
              <input
                type="checkbox"
                className="mt-0.5"
                checked={consent}
                onChange={(e) => setConsent(e.target.checked)}
              />
              <span>
                I have read this. I agree that an AI model asks me questions and may suggest scores
                for my answers, that my answers are stored and sent to it, that it is noted how they
                were written, and that {readers}.
              </span>
            </label>
            <div className="flex flex-wrap items-center gap-3">
              <Button disabled={!consent || starting}>Start the interview</Button>
              {general ? null : (
                <span className="text-sm text-slate-500">
                  Possible until {new Date(interview.expiresAt).toLocaleDateString()}
                </span>
              )}
            </div>
          </form>
        )}
      </Card>
      <PersonInstead interview={interview} />
    </div>
  )
}

/**
 * A started interview. Sending an answer and asking for the next question are
 * two requests, and only the second waits for the model. It may take longer
 * than a proxy allows or run in another tab; then this looks every few
 * seconds whether the question is there.
 */
function Running({ interview, justStarted }: { interview: InterviewProps; justStarted: boolean }) {
  const { id, question, paused, waiting, answered } = interview
  // Set by what the candidate does here. Someone who opens the page has to
  // say that they are ready, because the clock starts with the question.
  const [ready, setReady] = useState(justStarted)
  const present = useRef(justStarted)
  const [asking, setAsking] = useState(false)
  const [sending, setSending] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const [time, setTime] = useTimeChoice(interview.timeChoice)
  const abort = useRef<AbortController | null>(null)
  const poll = usePoll(2000, { only: ['interview'] }, { autoStart: false })

  const needsQuestion = !question && !waiting

  async function askForQuestion() {
    present.current = true
    setReady(false)
    setAsking(true)
    setProblem(null)
    const request = new AbortController()
    abort.current = request
    try {
      const chosen: ChosenTime | object = interview.timeChoice ? time : {}
      await postJson(`/interviews/${id}/next`, chosen, request.signal)
    } catch (error) {
      if (request.signal.aborted) return
      setProblem(
        (error instanceof PostFailed && error.shown) ||
          'The next question did not arrive. Your answers are saved.'
      )
    }
    router.reload({ only: ['interview'], onFinish: () => setAsking(false) })
  }

  useEffect(() => {
    if (ready && needsQuestion && !asking) void askForQuestion()
    // The question came while this page was waiting, so nobody has to be asked.
    else if (present.current && paused && !waiting && !asking && !problem) void askForQuestion()
  }, [ready, needsQuestion, paused, waiting, asking])

  useEffect(() => {
    if (!waiting) return
    setProblem(null)
    present.current = true
    poll.start()
    return () => poll.stop()
  }, [waiting])

  // Leaving the page ends the wait. The question is still stored.
  useEffect(() => () => abort.current?.abort(), [])

  // An error page instead of an answer must not cover what was typed.
  useEffect(() => {
    const quiet = [
      router.on('invalid', (event) => event.preventDefault()),
      router.on('exception', (event) => event.preventDefault()),
    ]
    return () => quiet.forEach((off) => off())
  }, [])

  function send(
    position: number,
    body: string,
    signals: BrowserSignals | null,
    thenBreak: boolean
  ) {
    let arrived = false
    router.post(
      `/interviews/${id}/answers`,
      { question: position, body, signals },
      {
        preserveScroll: true,
        onStart: () => {
          setSending(true)
          setProblem(null)
        },
        onSuccess: (page) => {
          arrived = true
          const now = (page.props as unknown as { interview: InterviewProps }).interview
          if (now.question?.position === position || now.block) return
          drafts.write(`interview-${id}-${position}`, '')
          forgetRecording(`interview-${id}-${position}`)
          // The next question is not even written before they are back.
          if (thenBreak) present.current = false
          else setReady(true)
        },
        onFinish: () => {
          setSending(false)
          if (!arrived) {
            setProblem('Your answer could not be sent. It is still in the box, please try again.')
          }
        },
      }
    )
  }

  const busy = waiting || asking || (ready && needsQuestion)
  return (
    <div className="space-y-6">
      {problem ? <Alert kind="error">{problem}</Alert> : null}
      {interview.block ? (
        <Alert kind="info">{INTERVIEW_BLOCKS[interview.block]}</Alert>
      ) : question ? (
        <InterviewQuestion
          key={question.position}
          number={question.number}
          body={question.body}
          secondsLeft={interview.secondsLeft}
          draftKey={`interview-${id}-${question.position}`}
          sending={sending}
          records={interview.records}
          onSend={(body, signals, thenBreak) => send(question.position, body, signals, !!thenBreak)}
          canPause
          tools={(box) =>
            interview.voice ? (
              <SpokenAnswer
                interviewId={id}
                company={interview.job.company}
                question={question}
                voice={interview.voice}
                box={box}
              />
            ) : null
          }
        />
      ) : busy ? (
        <Card>
          <p role="status" className="text-slate-700">
            {answered.length ? 'Your answer is saved. ' : ''}The next question is being written…
          </p>
          <p className="mt-1 text-sm text-slate-500">
            This can take a minute or two. The clock is stopped meanwhile.
          </p>
        </Card>
      ) : (
        <Card>
          <h2 className="mb-1 font-semibold">
            {answered.length ? 'Your answers so far are saved' : 'Ready when you are'}
          </h2>
          <p className="mb-4 text-sm text-slate-600">
            The clock is stopped. It goes on with the next question, which is not chosen before you
            continue. You can come back until {new Date(interview.expiresAt).toLocaleString()}.
          </p>
          {interview.timeChoice ? (
            <div className="mb-4">
              <TimeChoice minutes={interview.minutes} value={time} onChange={setTime} />
            </div>
          ) : null}
          <Button type="button" onClick={() => void askForQuestion()}>
            {problem ? 'Try again' : 'Continue the interview'}
          </Button>
        </Card>
      )}
      {answered.length ? (
        <Card>
          <details>
            <summary className="cursor-pointer text-sm font-medium text-slate-700">
              Your answers so far ({answered.length})
            </summary>
            <div className="mt-4">
              <EarlierAnswers answered={answered} />
            </div>
          </details>
        </Card>
      ) : null}
      {interview.block !== 'closed' ? <PersonInstead interview={interview} /> : null}
    </div>
  )
}

function Over({ interview }: { interview: InterviewProps }) {
  const { company } = interview.job
  const [title, text] = interview.general
    ? generalEnd(interview.general, interview.endReason)
    : interview.endReason === 'time'
      ? [
          'The time is up',
          `The team of ${company} can read what you wrote, and knows that the time ran out.`,
        ]
      : interview.endReason === 'abandoned'
        ? [
            'This interview is closed',
            `It was open for a long time without an answer. The team of ${company} can let you continue.`,
          ]
        : interview.endReason === 'technical'
          ? [
              'The interview had to stop',
              `The AI model failed too often. That is not your fault, and the team of ${company} knows. They can let you continue later.`,
            ]
          : ['Thank you, that was everything', `The team of ${company} can read your answers now.`]

  useEffect(() => drafts.clear(`interview-${interview.id}-`), [interview.id])

  return (
    <div className="space-y-6">
      {interview.status === 'person' && interview.person ? (
        <PersonWish interviewId={interview.id} company={company} person={interview.person} />
      ) : (
        <Card>
          <h2 className="mb-1 font-semibold">{title}</h2>
          <p className="text-sm text-slate-700">{text}</p>
        </Card>
      )}
      {interview.answered.length ? (
        <Card>
          <h2 className="mb-3 font-semibold">What you wrote</h2>
          <EarlierAnswers answered={interview.answered} />
        </Card>
      ) : null}
    </div>
  )
}

export default function CandidateInterview(props: {
  interview: InterviewProps
  practice: boolean
}) {
  const { interview } = props
  const [justStarted, setJustStarted] = useState(false)
  const { job } = interview
  return (
    <AppLayout title={`Interview: ${job.title}`}>
      <Link
        href={
          interview.general ? '/profile/interviews' : `/applications/${interview.applicationId}`
        }
        className="text-sm text-brand-700 hover:underline"
      >
        {interview.general ? 'Your general interviews' : 'Your application'}
      </Link>
      <h1 className="text-2xl font-semibold">Written interview: {job.title}</h1>
      <p className="mb-6 text-slate-600">
        {interview.general
          ? 'General interview, for the companies you pick'
          : companyWithClient(job.company, job.client)}
      </p>

      {(interview.status === 'invited' || interview.status === 'active') &&
      interview.person?.answer === 'interview' &&
      !interview.expired ? (
        <div className="mb-6">
          <Alert kind="info">
            The team of {job.company} answered your wish to talk to a person: it asks you to take
            the interview after all.
          </Alert>
        </div>
      ) : null}
      {interview.status === 'invited' && interview.expired ? (
        <Card>
          <h2 className="mb-1 font-semibold">This invitation has run out</h2>
          <p className="text-sm text-slate-700">
            It was valid until {new Date(interview.expiresAt).toLocaleDateString()}. The team of{' '}
            {job.company} can send you a new one.
          </p>
        </Card>
      ) : interview.status === 'invited' && interview.block === 'closed' ? (
        <Alert kind="info">{INTERVIEW_BLOCKS.closed}</Alert>
      ) : interview.status === 'invited' ? (
        <>
          <PracticeLink offered={props.practice} />
          <Introduction interview={interview} onStarted={() => setJustStarted(true)} />
        </>
      ) : interview.status === 'active' ? (
        <Running interview={interview} justStarted={justStarted} />
      ) : (
        <Over interview={interview} />
      )}
      <KeptRecordings
        recordings={interview.recordings}
        interviewId={interview.id}
        note={`You agreed that the team of ${job.company} can listen to these once the interview is over.`}
      />
    </AppLayout>
  )
}
