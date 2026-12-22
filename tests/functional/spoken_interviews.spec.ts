import { mkdir, rm, utimes, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { test } from '@japa/runner'
import { DateTime } from 'luxon'
import app from '@adonisjs/core/services/app'
import testUtils from '@adonisjs/core/services/test_utils'
import mail from '@adonisjs/mail/services/main'
import Interview from '#models/interview'
import InterviewAnswerSignal from '#models/interview_answer_signal'
import InterviewMessage from '#models/interview_message'
import InterviewRecording from '#models/interview_recording'
import LlmCall from '#models/llm_call'
import type User from '#models/user'
import { INTERVIEW_TERMS, TERMS_WITH_RECORDING } from '#domain/interview'
import { RECORDINGS_PER_QUESTION, RECORDING_BYTES_MAX, RECORDING_TRIES } from '#domain/recording'
import { storageRoot } from '#services/cv_storage'
import { findForCandidate, saveAnswer, secondsLeftOf } from '#services/interview_service'
import { setBudget } from '#services/llm/budget'
import { LlmFailed, setLlmStandIn } from '#services/llm/index'
import { mediaUrl } from '#services/media_links'
import { mediaSize } from '#services/media_storage'
import {
  readAloud,
  storeRecording,
  sweepRecordings,
  tidyRecordings,
  wasSpoken,
  writeDown,
} from '#services/recording_service'
import { createApplication, createCompany, createJob, createUser, fakeLlm } from '#tests/helpers'

const recorded = (name: string) => app.makePath('tests/fixtures/recordings', name)
const SPOKEN = 'I bilt the booking service with two colleagues and ran it for three years.'
const SENT = 'I built the booking service with two colleagues and ran it for three years.'

/** A started interview with its first question open. */
async function running(overrides: Partial<Interview> = {}) {
  const { company, owner } = await createCompany()
  const job = await createJob(company)
  const candidate = await createUser({ password: 'candidate-password' })
  const application = await createApplication(job, candidate)
  const now = DateTime.now()
  const interview = await Interview.create({
    applicationId: application.id,
    status: 'active',
    guide: {
      introduction: null,
      topics: ['One', 'Two', 'Three'].map((title) => ({ title, lookFor: null })),
      minutes: 30,
      maxQuestions: 3,
    },
    termsVersion: TERMS_WITH_RECORDING,
    consentedAt: now,
    startedAt: now,
    questionOpenedAt: now,
    secondsUsed: 0,
    turnsTried: 0,
    badVerdicts: 0,
    expiresAt: now.plus({ days: 1 }),
    ...overrides,
  })
  await ask(interview, 0, 'First question?')
  return { company, owner, candidate, application, interview }
}

const ask = (interview: Interview, position: number, body: string) =>
  InterviewMessage.create({
    interviewId: interview.id,
    position,
    role: 'interviewer',
    topic: position / 2,
    followUp: false,
    body,
  })

/** Stores a recording without going through the browser's request. */
async function spoken(set: { candidate: User; interview: Interview }, keep = false, position = 0) {
  const interview = await findForCandidate(set.candidate.id, set.interview.id)
  const recording = await storeRecording(interview, {
    question: position,
    keep,
    path: recorded('spoken.webm'),
  })
  return { interview, recording, key: recording.fileKey! }
}

const exists = async (key: string) => (await mediaSize(key)) !== null

/** An Ogg of any length without the sound of it. */
function oggOf(seconds: number) {
  const page = (first: boolean, position: number, content: Buffer) => {
    const head = Buffer.alloc(28)
    head.write('OggS', 0, 'latin1')
    head[5] = first ? 2 : 0
    head.writeBigInt64LE(BigInt(position), 6)
    head[26] = 1
    head[27] = content.length
    return Buffer.concat([head, content])
  }
  const opus = Buffer.alloc(19)
  opus.write('OpusHead', 0, 'latin1')
  return Buffer.concat([page(true, 0, opus), page(false, seconds * 48_000, Buffer.from('sound'))])
}

type Page = {
  interview: {
    voice: {
      canRecord: boolean
      hasVoice: boolean
      recordings: Array<{ id: number; state: string; text: string | null; url: string | null }>
    } | null
    recordings: Array<{ id: number; question: string; url: string }>
  }
}

test.group('Spoken answers', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())
  group.each.setup(() => {
    mail.fake()
    return () => mail.restore()
  })

  test('recorded, written down, corrected and sent like any other answer', async ({
    client,
    assert,
  }) => {
    const set = await running()
    const { interview, candidate, owner, application } = set
    const url = `/interviews/${interview.id}`
    const page = async () => {
      const response = await client.get(url).withInertia().loginAs(candidate)
      return (response.inertiaProps as Page).interview
    }
    fakeLlm().answer('transcription', ` ${SPOKEN}\n`)

    const upload = await client
      .post(`${url}/recordings`)
      .field('question', '0')
      .field('keep', 'false')
      .file('audio', recorded('spoken.webm'), { filename: '../../evil.html' })
      .withCsrfToken()
      .loginAs(candidate)
    upload.assertStatus(200)
    const recording = await InterviewRecording.firstOrFail()
    assert.equal(upload.body().id, recording.id)
    assert.match(recording.fileKey!, /^recordings\/[0-9a-f-]{36}\.webm$/)
    assert.equal(recording.seconds, 2)
    const key = recording.fileKey!
    assert.isTrue(await exists(key))
    const before = await page()
    assert.equal(before.voice!.recordings[0].state, 'waiting')

    const text = await client
      .post(`${url}/recordings/${recording.id}/text`)
      .withCsrfToken()
      .loginAs(candidate)
    assert.deepEqual(text.body(), { text: SPOKEN })
    assert.isFalse(await exists(key), 'the sound is deleted once it is written down')
    // Still there for a page that lost the connection, and no answer yet.
    const after = await page()
    assert.containSubset(after.voice!.recordings, [{ state: 'done', text: SPOKEN, url: null }])
    assert.lengthOf(await InterviewMessage.query().where('interview_id', interview.id), 1)

    await client
      .post(`${url}/answers`)
      .json({ question: 0, body: SENT })
      .withCsrfToken()
      .loginAs(candidate)
      .redirects(0)
    const answer = await InterviewMessage.findByOrFail('role', 'candidate')
    assert.equal(answer.body, SENT)
    assert.lengthOf(await InterviewRecording.all(), 0)

    await interview.refresh()
    interview.merge({ status: 'finished', endReason: 'complete', finishedAt: DateTime.now() })
    await interview.save()
    const team = await client
      .get(`/employer/applications/${application.id}`)
      .withInertia()
      .loginAs(owner)
    const props = JSON.stringify(team.inertiaProps)
    assert.include(props, SENT)
    assert.notInclude(props, 'bilt')
    assert.deepEqual((team.inertiaProps as { recordings: unknown[] }).recordings, [])
  })

  test('what the browser noted about typing is left out for a spoken answer', async ({
    client,
    assert,
  }) => {
    for (const speaks of [true, false]) {
      const { interview, candidate } = await running({ termsVersion: INTERVIEW_TERMS })
      fakeLlm().answer('transcription', SPOKEN)
      if (speaks) {
        const { interview: open, recording } = await spoken({ interview, candidate })
        await writeDown(open, recording.id)
      }
      const signals = { firstTextSeconds: 0, pastedCharacters: 5, timesAway: 1 }
      await client
        .post(`/interviews/${interview.id}/answers`)
        .json({ question: 0, body: SENT, signals })
        .withCsrfToken()
        .loginAs(candidate)
        .redirects(0)
      const noted = await InterviewAnswerSignal.query().orderBy('id', 'desc').firstOrFail()
      assert.equal(noted.pastedCharacters, speaks ? null : 5)
      assert.equal(noted.timesAway, speaks ? null : 1)
      assert.isNotNull(noted.openSeconds)
    }
  })

  test('sound is counted for the company, and its budget does not stop a running interview', async ({
    assert,
  }) => {
    const set = await running()
    await setBudget(set.company.id, 0)
    fakeLlm().answer('transcription', new LlmFailed('busy'), SPOKEN).answer('speech', 'ID3')
    const { interview, recording } = await spoken(set)
    await assert.rejects(() => writeDown(interview, recording.id))
    await writeDown(interview, recording.id)
    await readAloud(interview, 0)
    const calls = await LlmCall.query().where('company_id', set.company.id).orderBy('id')
    assert.deepEqual(
      calls.map(({ purpose, outcome, cost }) => [purpose, outcome, cost]),
      [
        ['transcription', 'busy', null],
        ['transcription', 'answered', null],
        ['speech', 'answered', null],
      ]
    )
  })

  test('a general interview is typed', async ({ client, assert }) => {
    fakeLlm()
    const { interview, candidate } = await running()
    await interview
      .merge({ applicationId: null, candidateId: candidate.id, field: 'backend', guideVersion: 1 })
      .save()
    const page = await client.get(`/interviews/${interview.id}`).withInertia().loginAs(candidate)
    assert.isNull((page.inertiaProps as Page).interview.voice)
    await assert.rejects(() => spoken({ interview, candidate }), /cannot be spoken/)
    await assert.rejects(() => readAloud(interview, 0))
  })

  test('a recording is checked by what is in it', async ({ client, assert }) => {
    const { interview, candidate } = await running()
    fakeLlm()
    const send = (file: string | Buffer, question = '0') =>
      client
        .post(`/interviews/${interview.id}/recordings`)
        .field('question', question)
        .file('audio', file, { filename: 'answer.webm', contentType: 'audio/webm' })
        .withCsrfToken()
        .loginAs(candidate)

    const video = await send(recorded('video.webm'))
    video.assertStatus(409)
    assert.include(video.body().error, 'picture')
    const pdf = await send(app.makePath('tests/fixtures/cv.pdf'))
    pdf.assertStatus(409)
    const long = await send(oggOf(600))
    long.assertStatus(409)
    assert.include(long.body().error, '3 minutes')
    const large = await send(Buffer.concat([oggOf(10), Buffer.alloc(RECORDING_BYTES_MAX)]))
    large.assertStatus(413)
    const elsewhere = await send(recorded('spoken.webm'), '4')
    elsewhere.assertStatus(409)
    const nothing = await client
      .post(`/interviews/${interview.id}/recordings`)
      .field('question', '0')
      .withCsrfToken()
      .loginAs(candidate)
    nothing.assertStatus(422)
    assert.lengthOf(await InterviewRecording.all(), 0)

    const fine = await send(oggOf(20))
    fine.assertStatus(200)
    const mp4 = await send(recorded('spoken.mp4'))
    mp4.assertStatus(200)
  })

  test('only in your own interview, and not without end', async ({ client, assert }) => {
    const set = await running()
    const { interview, owner } = set
    const llm = fakeLlm()
    const { recording } = await spoken(set)
    const stranger = await createUser()
    for (const user of [stranger, owner]) {
      const requests = [
        client.post(`/interviews/${interview.id}/recordings`).field('question', '0'),
        client.post(`/interviews/${interview.id}/recordings/${recording.id}/text`),
        client.delete(`/interviews/${interview.id}/recordings/${recording.id}`),
        client.post(`/interviews/${interview.id}/speech`).json({ question: 0 }),
      ]
      for (const request of requests) {
        const response = await request.withCsrfToken().loginAs(user).redirects(0)
        assert.include([302, 403, 404], response.status())
      }
    }
    // Somebody else's recording, by way of an interview of one's own.
    const other = await running()
    const crossed = await client
      .post(`/interviews/${other.interview.id}/recordings/${recording.id}/text`)
      .withCsrfToken()
      .loginAs(other.candidate)
    crossed.assertStatus(409)
    assert.lengthOf(llm.calls, 0)
    assert.lengthOf(await InterviewRecording.all(), 1)

    for (let i = 1; i < RECORDINGS_PER_QUESTION; i++) await spoken(set)
    await assert.rejects(() => spoken(set), /a lot of recordings/)
  })

  test('not without a model, nor for someone who was not told', async ({ client, assert }) => {
    const told = await running()
    const before = await running({ termsVersion: TERMS_WITH_RECORDING - 1 })
    const voiceOf = async ({ interview, candidate }: typeof told) => {
      const page = await client.get(`/interviews/${interview.id}`).withInertia().loginAs(candidate)
      return (page.inertiaProps as Page).interview.voice
    }
    fakeLlm({ available: ['interview', 'default'] })
    assert.deepEqual(await voiceOf(told), { canRecord: false, hasVoice: false, recordings: [] })
    await assert.rejects(() => spoken(told), /type/)

    fakeLlm()
    assert.containSubset(await voiceOf(told), { canRecord: true, hasVoice: true })
    assert.containSubset(await voiceOf(before), { canRecord: false, hasVoice: false })
    await assert.rejects(() => spoken(before), /type/)
  })

  test('a failure keeps the sound for another try, and there is an end to it', async ({
    client,
    assert,
  }) => {
    const set = await running()
    const llm = fakeLlm()
    const { interview, recording, key } = await spoken(set)
    const write = () =>
      client
        .post(`/interviews/${interview.id}/recordings/${recording.id}/text`)
        .withCsrfToken()
        .loginAs(set.candidate)

    llm.answer('transcription', new LlmFailed('setup'), SPOKEN)
    const failed = await write()
    failed.assertStatus(503)
    assert.isTrue(await exists(key))
    const page = await client
      .get(`/interviews/${interview.id}`)
      .withInertia()
      .loginAs(set.candidate)
    assert.containSubset((page.inertiaProps as Page).interview.voice!.recordings, [
      { state: 'failed', text: null },
    ])
    assert.isFalse(await wasSpoken(interview, 0))
    const again = await write()
    assert.isTrue(await wasSpoken(interview, 0))
    assert.equal(again.body().text, SPOKEN)
    assert.isFalse(await exists(key))
    // A click too many asks nobody.
    const repeated = await write()
    assert.equal(repeated.body().text, SPOKEN)
    assert.lengthOf(llm.calls, 2)

    const hopeless = await spoken(set)
    for (let i = 0; i < RECORDING_TRIES; i++) {
      llm.answer('transcription', new LlmFailed('setup'))
      await assert.rejects(() => writeDown(interview, hopeless.recording.id))
    }
    await assert.rejects(() => writeDown(interview, hopeless.recording.id), /type your answer/)
    assert.isTrue(await exists(hopeless.key))
  })

  test('the clock stands still while the model works', async ({ assert }) => {
    const set = await running({ questionOpenedAt: DateTime.now().minus({ minutes: 10 }) })
    fakeLlm()
    const { interview, recording } = await spoken(set)
    let during = 0
    setLlmStandIn({
      available: () => true,
      answer: () => Promise.reject(new Error('not asked')),
      listen: async () => {
        // A minute goes by.
        const row = await Interview.findOrFail(interview.id)
        during = secondsLeftOf(row)
        assert.isTrue(row.questionOpenedAt! > DateTime.now())
        return SPOKEN
      },
    })
    try {
      await writeDown(interview, recording.id)
    } finally {
      setLlmStandIn(null)
    }
    assert.closeTo(during, 20 * 60, 2)
    const row = await Interview.findOrFail(interview.id)
    assert.isTrue(row.questionOpenedAt! <= DateTime.now())
    assert.closeTo(secondsLeftOf(row), 20 * 60, 2)
  })

  test('a recording that ends with the time counts, but brings no new time', async ({ assert }) => {
    const set = await running({
      questionOpenedAt: DateTime.now().minus({ minutes: 30, seconds: 40 }),
    })
    fakeLlm().answer('transcription', SPOKEN)
    const { interview, recording } = await spoken(set)
    await writeDown(interview, recording.id)
    const row = await Interview.findOrFail(interview.id)
    assert.closeTo(secondsLeftOf(row), -40, 2)
    assert.equal(await saveAnswer(interview, 0, SPOKEN), 'saved')
    await row.refresh()
    assert.equal(row.endReason, 'time')
    assert.equal(row.secondsUsed, 30 * 60)

    const late = await running({
      questionOpenedAt: DateTime.now().minus({ minutes: 31, seconds: 5 }),
    })
    await assert.rejects(() => spoken(late), /time is up/)
  })

  test('someone who types and sends meanwhile does not wait', async ({ assert }) => {
    const set = await running()
    fakeLlm()
    const { interview, recording, key } = await spoken(set, true)
    let answered = ''
    setLlmStandIn({
      available: () => true,
      answer: () => Promise.reject(new Error('not asked')),
      listen: async () => {
        // A second recording has to wait for the first.
        const second = await spoken(set)
        await assert.rejects(() => writeDown(interview, second.recording.id), /already/)
        answered = (await saveAnswer(interview, 0, SENT))!
        await tidyRecordings(interview.id)
        return SPOKEN
      },
    })
    try {
      await assert.rejects(() => writeDown(interview, recording.id), /answered already/)
    } finally {
      setLlmStandIn(null)
    }
    assert.equal(answered, 'saved')
    assert.isFalse(await exists(key))
    assert.lengthOf(await InterviewRecording.all(), 0)
    const row = await Interview.findOrFail(interview.id)
    assert.isNull(row.questionOpenedAt)
  })

  test('what may be kept is for the team, once the interview is over', async ({
    client,
    assert,
  }) => {
    const set = await running()
    const { candidate, owner, application } = set
    const { owner: stranger } = await createCompany()
    fakeLlm().answer('transcription', SPOKEN)
    const { interview, recording, key } = await spoken(set, true)
    await writeDown(interview, recording.id)
    assert.isTrue(await exists(key))
    const url = mediaUrl('recording', recording.id)
    const team = async () => {
      const page = await client
        .get(`/employer/applications/${application.id}`)
        .withInertia()
        .loginAs(owner)
      return (page.inertiaProps as { recordings: Array<{ url: string; question: string }> })
        .recordings
    }
    const status = async (address: string, user?: User) => {
      const request = client.get(address)
      const response = await (user ? request.loginAs(user) : request)
      return response.status()
    }
    assert.equal(await status(url, candidate), 200)
    assert.equal(await status(url, owner), 404, 'not before the answer is sent')

    await saveAnswer(await findForCandidate(candidate.id, interview.id), 0, SENT)
    await tidyRecordings(interview.id)
    await recording.refresh()
    assert.isNull(recording.transcript)
    assert.equal(await status(url, owner), 404, 'not while the interview goes on')
    assert.deepEqual(await team(), [])

    await Interview.query()
      .where('id', interview.id)
      .update({ status: 'finished', end_reason: 'complete', finished_at: new Date() })
    const kept = await team()
    assert.lengthOf(kept, 1)
    assert.equal(kept[0].question, 'First question?')
    assert.equal(await status(url, owner), 200)
    assert.equal(await status(url, stranger), 404)
    assert.equal(await status(url), 404)
    assert.equal(await status(`/files/media/recording/${recording.id}`, owner), 404)

    const part = await client.get(url).header('range', 'bytes=0-3').loginAs(owner)
    part.assertStatus(206)
    part.assertHeader('content-range', `bytes 0-3/${recording.size}`)
    part.assertHeader('content-type', 'audio/webm')
    part.assertHeader('cache-control', 'private, no-store')
    const outside = await client.get(url).header('range', 'bytes=999999-').loginAs(owner)
    outside.assertStatus(416)

    await client
      .delete(`/interviews/${interview.id}/recordings/${recording.id}`)
      .withCsrfToken()
      .loginAs(candidate)
      .redirects(0)
    assert.isFalse(await exists(key))
    assert.deepEqual(await team(), [])
    assert.equal(await status(url, owner), 404)
  })

  test('deleting an open one leaves the count, and nothing to read', async ({ client, assert }) => {
    const set = await running()
    fakeLlm().answer('transcription', SPOKEN)
    const { interview, recording, key } = await spoken(set, true)
    await writeDown(interview, recording.id)
    await client
      .delete(`/interviews/${interview.id}/recordings/${recording.id}`)
      .withCsrfToken()
      .loginAs(set.candidate)
      .redirects(0)
    assert.isFalse(await exists(key))
    await recording.refresh()
    assert.isNull(recording.transcript)
    assert.isFalse(recording.keep)
    const page = await client
      .get(`/interviews/${interview.id}`)
      .withInertia()
      .loginAs(set.candidate)
    assert.deepEqual((page.inertiaProps as Page).interview.voice!.recordings, [])
  })

  test('the scheduler deletes what was forgotten and nothing else', async ({ assert }) => {
    const old = DateTime.now().minus({ hours: 25 })
    const llm = fakeLlm().answer('transcription', SPOKEN)

    // Not written down for a day, although the question is still open.
    const forgotten = await running()
    const first = await spoken(forgotten)
    first.recording.createdAt = old
    await first.recording.save()
    // Recorded a moment ago.
    const fresh = await spoken(await running())
    // Kept, and the answer was sent.
    const sent = await running()
    const kept = await spoken(sent, true)
    await writeDown(kept.interview, kept.recording.id)
    await saveAnswer(kept.interview, 0, SENT)
    // The interview ended without the answer it was for.
    const ended = await running({ status: 'finished', endReason: 'time' })
    await ended.interview.merge({ status: 'active' }).save()
    const unsent = await spoken(ended, true)
    await ended.interview.merge({ status: 'finished', finishedAt: DateTime.now() }).save()

    // Files whose row never came, one of them a moment ago.
    const folder = join(storageRoot(), 'recordings')
    await mkdir(folder, { recursive: true })
    const orphan = `recordings/${crypto.randomUUID()}.webm`
    const young = `recordings/${crypto.randomUUID()}.webm`
    for (const key of [orphan, young]) await writeFile(join(storageRoot(), key), 'sound')
    await utimes(join(storageRoot(), orphan), old.toJSDate(), old.toJSDate())
    await utimes(join(storageRoot(), kept.key), old.toJSDate(), old.toJSDate())

    await sweepRecordings()
    assert.isFalse(await exists(first.key))
    assert.isTrue(await exists(fresh.key))
    assert.isTrue(await exists(kept.key))
    assert.isFalse(await exists(unsent.key))
    assert.isFalse(await exists(orphan))
    assert.isTrue(await exists(young))
    await kept.recording.refresh()
    assert.isNull(kept.recording.transcript)
    assert.lengthOf(llm.calls, 1)
    for (const key of [fresh.key, kept.key, young]) await rm(join(storageRoot(), key))
  })

  test('deleting the account deletes every recording', async ({ client, assert }) => {
    const set = await running()
    fakeLlm().answer('transcription', SPOKEN)
    const kept = await spoken(set, true)
    await writeDown(kept.interview, kept.recording.id)
    const waiting = await spoken(set)
    await client
      .post('/account/delete')
      .form({ password: 'candidate-password' })
      .withCsrfToken()
      .loginAs(set.candidate)
      .redirects(0)
    assert.lengthOf(await InterviewRecording.all(), 0)
    assert.isFalse(await exists(kept.key))
    assert.isFalse(await exists(waiting.key))
  })

  test('the open question is read aloud, and no other text', async ({ client, assert }) => {
    const { interview, candidate } = await running()
    const llm = fakeLlm().answer('speech', 'SOUND')
    const read = (question: number) =>
      client
        .post(`/interviews/${interview.id}/speech`)
        .json({ question, text: 'Something else' })
        .withCsrfToken()
        .loginAs(candidate)
    const sound = await read(0)
    sound.assertStatus(200)
    sound.assertHeader('content-type', 'application/octet-stream')
    assert.equal(llm.calls[0].prompt, 'First question?')
    const other = await read(2)
    other.assertStatus(409)

    fakeLlm({ available: ['interview'] })
    const none = await read(0)
    none.assertStatus(409)
  })
})
