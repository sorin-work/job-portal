import { readFileSync } from 'node:fs'
import { mkdir, rm, utimes, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { test } from '@japa/runner'
import { DateTime } from 'luxon'
import app from '@adonisjs/core/services/app'
import testUtils from '@adonisjs/core/services/test_utils'
import mail from '@adonisjs/mail/services/main'
import type { ApiClient } from '@japa/api-client'
import AuditLog from '#models/audit_log'
import type User from '#models/user'
import VideoAnswer from '#models/video_answer'
import VideoQuestionSet from '#models/video_question_set'
import VideoRequest from '#models/video_request'
import VideoAnswersSentNotification from '#mails/video_answers_sent_notification'
import VideoInvitationNotification from '#mails/video_invitation_notification'
import {
  VIDEO_BYTES_MAX,
  VIDEO_KEEP_DAYS,
  VIDEO_PART_BYTES,
  VIDEO_TAKES_PER_QUESTION,
  VIDEO_TERMS,
} from '#domain/video_answer'
import { storageRoot } from '#services/cv_storage'
import { mediaUrl } from '#services/media_links'
import { mediaSize } from '#services/media_storage'
import {
  addPart,
  agree,
  findForCandidate,
  finishUpload,
  sendAnswers,
  startUpload,
  sweepVideos,
  writeAnswer,
} from '#services/video_answer_service'
import { addMember, createApplication, createCompany, createJob, createUser } from '#tests/helpers'

const recorded = (name: string) => readFileSync(app.makePath('tests/fixtures/recordings', name))
const VIDEO = recorded('video.webm')
/** The same video with something after it that no reader looks at. */
const LARGE = (() => {
  const padding = Buffer.alloc(2 * VIDEO_PART_BYTES)
  const head = Buffer.alloc(9)
  head[0] = 0xec
  head.writeBigUInt64BE(BigInt(padding.length) | (1n << 56n), 1)
  return Buffer.concat([VIDEO, head, padding])
})()
/** The same video with a last picture so many seconds later. */
function lasting(seconds: number) {
  const at = Buffer.alloc(4)
  at.writeUInt32BE(seconds * 1000)
  return Buffer.concat([
    VIDEO,
    Buffer.from([0xe7, 0x84]),
    at,
    Buffer.from([0xa3, 0x85, 0x81, 0x00, 0x00, 0x00, 0x00]),
  ])
}
const QUESTIONS = [
  { prompt: 'What interests you about this job?', seconds: 60 },
  { prompt: 'Explain what a database index is.', seconds: 90 },
]

/** An applicant who was asked two questions. */
async function asked(overrides: Partial<VideoRequest> = {}) {
  const { company, owner } = await createCompany()
  const job = await createJob(company)
  const candidate = await createUser({ password: 'candidate-password' })
  const application = await createApplication(job, candidate)
  const request = await VideoRequest.create({
    applicationId: application.id,
    invitedById: owner.id,
    questions: QUESTIONS,
    expiresAt: DateTime.now().plus({ days: 14 }),
    termsVersion: VIDEO_TERMS,
    agreedAt: DateTime.now(),
    ...overrides,
  })
  return { company, owner, job, candidate, application, request }
}
type Set = Awaited<ReturnType<typeof asked>>

const load = ({ candidate, request }: Set) => findForCandidate(candidate.id, request.id)
const exists = async (key: string) => (await mediaSize(key)) !== null

/** Records without going through the browser's requests. */
async function filmed(set: Set, position = 0, video: Buffer = VIDEO) {
  const upload = await startUpload(await load(set), position, video.length)
  const request = await load(set)
  for (let at = 0; at < video.length; at += VIDEO_PART_BYTES) {
    await addPart(request, upload.id, at, video.subarray(at, at + VIDEO_PART_BYTES))
  }
  await finishUpload(await load(set), upload.id)
  const answer = await VideoAnswer.findOrFail(upload.id)
  return { answer, key: answer.fileKey! }
}

async function sent(set: Set) {
  const film = await filmed(set)
  await writeAnswer(await load(set), 1, 'A list that is sorted by what you look for.')
  await sendAnswers(await load(set))
  return film
}

/** The requests a browser makes. */
function browser(client: ApiClient, { request, candidate }: Set, user: User = candidate) {
  const url = `/video-answers/${request.id}`
  const post = (path: string, body: object = {}) =>
    client.post(`${url}${path}`).json(body).withCsrfToken().loginAs(user).redirects(0)
  return {
    url,
    post,
    start: (question: number, size: number) => post('/uploads', { question, size }),
    part: (id: number, at: number | string, bytes: Buffer) => {
      const sending = client
        .post(`${url}/uploads/${id}/parts?at=${at}`)
        .type('application/octet-stream')
        .withCsrfToken()
        .loginAs(user)
        .redirects(0)
      sending.request.send(bytes)
      return sending
    },
    finish: (id: number) => post(`/uploads/${id}/finish`),
    remove: (id: number) =>
      client.delete(`${url}/answers/${id}`).withCsrfToken().loginAs(user).redirects(0),
  }
}

type TeamPage = {
  application: { match: unknown }
  videoAnswers: {
    canAsk: boolean
    request: {
      sentAt: string | null
      deleteVideosAt: string | null
      questions: Array<{
        prompt: string
        answer: { text: string | null; video: { url: string } | null }
      }> | null
    } | null
  }
}
async function teamPage(client: ApiClient, { application, owner }: Set) {
  const page = await client
    .get(`/employer/applications/${application.id}`)
    .withInertia()
    .loginAs(owner)
  page.assertStatus(200)
  return page.inertiaProps as unknown as TeamPage
}

test.group('Video answers: the company', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())
  group.each.setup(() => {
    mail.fake()
    return () => mail.restore()
  })

  test('writes two or three questions and asks one applicant at a time', async ({
    client,
    assert,
  }) => {
    const { mails } = mail.fake()
    const { company, owner } = await createCompany()
    const job = await createJob(company)
    const application = await createApplication(job)
    const url = `/employer/jobs/${job.id}/video-questions`
    const save = (questions: object[]) =>
      client.put(url).json({ questions }).withCsrfToken().loginAs(owner).redirects(0)
    const ask = () =>
      client
        .post(`/employer/applications/${application.id}/video-questions`)
        .withCsrfToken()
        .loginAs(owner)
        .redirects(0)

    await ask()
    assert.lengthOf(await VideoRequest.all(), 0, 'not without questions')
    for (const wrong of [
      QUESTIONS.slice(1),
      [...QUESTIONS, ...QUESTIONS],
      QUESTIONS.map((question) => ({ ...question, seconds: 3600 })),
    ]) {
      await save(wrong)
      assert.lengthOf(await VideoQuestionSet.all(), 0)
    }
    await save(QUESTIONS)
    const page = await client.get(url).withInertia().loginAs(owner)
    assert.containSubset(page.inertiaProps, { saved: true, questions: QUESTIONS })

    await ask()
    await ask()
    const request = await VideoRequest.firstOrFail()
    assert.deepEqual(request.questions, QUESTIONS)
    mails.assertQueuedCount(VideoInvitationNotification, 1)
    const actions = await AuditLog.query().where('company_id', company.id).orderBy('id')
    assert.deepEqual(
      actions.map((entry) => entry.action),
      ['video.questions', 'video.ask']
    )

    // Somebody may be preparing for the questions they got.
    await save([...QUESTIONS, { prompt: 'And another one?', seconds: 30 }])
    await request.refresh()
    assert.lengthOf(request.questions, 2)
  })

  test('nobody is asked when they apply, when it is closed, or by another company', async ({
    client,
    assert,
  }) => {
    const { company, owner } = await createCompany()
    const { owner: stranger } = await createCompany()
    const job = await createJob(company)
    await VideoQuestionSet.create({ jobId: job.id, questions: QUESTIONS })
    const candidate = await createUser()
    await client
      .post(`${job.path}/apply`)
      .file('cv', app.makePath('tests/fixtures', 'cv.pdf'))
      .withCsrfToken()
      .loginAs(candidate)
      .redirects(0)
    assert.lengthOf(await VideoRequest.all(), 0)

    const closed = await createApplication(job, undefined, 'rejected')
    const active = await createApplication(job)
    const ask = (id: number, user: User) =>
      client
        .post(`/employer/applications/${id}/video-questions`)
        .withCsrfToken()
        .loginAs(user)
        .redirects(0)
    await ask(closed.id, owner)
    const foreign = await ask(active.id, stranger)
    foreign.assertStatus(404)
    const foreignEdit = await client
      .get(`/employer/jobs/${job.id}/video-questions`)
      .loginAs(stranger)
    foreignEdit.assertStatus(404)
    company.suspendedAt = DateTime.now()
    await company.save()
    await ask(active.id, owner)
    assert.lengthOf(await VideoRequest.all(), 0)
  })

  test('asks again after the time ran out, with the questions of today', async ({ assert }) => {
    const set = await asked()
    await VideoQuestionSet.create({
      jobId: set.job.id,
      questions: [...QUESTIONS].reverse(),
    })
    const { askForVideo } = await import('#services/video_answer_service')
    await assert.rejects(() => askForVideo(set.application, set.owner), /already/)
    const { key } = await filmed(set)
    set.request.expiresAt = DateTime.now().minus({ minutes: 1 })
    await set.request.save()
    await askForVideo(set.application, set.owner)
    await set.request.refresh()
    assert.equal(set.request.questions[0].prompt, QUESTIONS[1].prompt)
    assert.isTrue(set.request.expiresAt > DateTime.now())
    assert.isNull(set.request.agreedAt)
    assert.equal(set.request.takes, 0)
    assert.isFalse(await exists(key))
    assert.lengthOf(await VideoAnswer.all(), 0)
  })

  test('a copy of an advert has the same questions', async ({ client, assert }) => {
    const { company, owner } = await createCompany()
    const job = await createJob(company)
    await VideoQuestionSet.create({ jobId: job.id, introduction: 'Hello', questions: QUESTIONS })
    await client
      .post(`/employer/jobs/${job.id}/duplicate`)
      .withCsrfToken()
      .loginAs(owner)
      .redirects(0)
    const sets = await VideoQuestionSet.query().orderBy('id')
    assert.lengthOf(sets, 2)
    assert.deepEqual(sets[1].questions, QUESTIONS)
  })
})

test.group('Video answers: the candidate', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())
  group.each.setup(() => {
    mail.fake()
    return () => mail.restore()
  })

  test('agrees, records in parts, looks at it, sends, and the team watches', async ({
    client,
    assert,
  }) => {
    const { mails } = mail.fake()
    const set = await asked({ termsVersion: null, agreedAt: null })
    const page = browser(client, set)

    const early = await page.start(0, LARGE.length)
    early.assertStatus(422)
    await page.post('/agree', { consent: true, terms: VIDEO_TERMS + 1 })
    await page.post('/agree', { consent: false, terms: VIDEO_TERMS })
    await set.request.refresh()
    assert.isNull(set.request.agreedAt)
    await page.post('/agree', { consent: true, terms: VIDEO_TERMS })

    const started = await page.start(0, LARGE.length)
    started.assertStatus(200)
    const { id, partBytes } = started.body()
    for (let at = 0; at < LARGE.length; at += partBytes) {
      const part = await page.part(id, at, LARGE.subarray(at, at + partBytes))
      part.assertStatus(200)
      assert.equal(part.body().received, Math.min(at + partBytes, LARGE.length))
    }
    const finished = await page.finish(id)
    finished.assertStatus(200)
    // The page did not hear of it and asks once more.
    const repeated = await page.finish(id)
    repeated.assertStatus(200)

    const answer = await VideoAnswer.findOrFail(id)
    assert.match(answer.fileKey!, /^videos\/[0-9a-f-]{36}\.webm$/)
    assert.isTrue(join(storageRoot(), answer.fileKey!).startsWith(storageRoot()))
    assert.isFalse(storageRoot().startsWith(app.publicPath()))
    assert.deepEqual(readFileSync(join(storageRoot(), answer.fileKey!)), LARGE)
    assert.equal(answer.seconds, 1)

    const url = mediaUrl('video', id)
    const own = await client.get(url).header('range', 'bytes=0-3').loginAs(set.candidate)
    own.assertStatus(206)
    own.assertHeader('content-type', 'video/webm')

    // Not before it is sent, and nothing says that something is there.
    const before = await teamPage(client, set)
    assert.isNull(before.videoAnswers.request!.questions)
    const tooEarly = await client.get(url).loginAs(set.owner)
    tooEarly.assertStatus(404)
    await page.post('/send')
    await set.request.refresh()
    assert.isNull(set.request.sentAt, 'one question has no answer')

    await page.post('/written', { question: 1, body: 'A sorted list next to the table.' })
    await page.post('/send')
    await page.post('/send')
    mails.assertQueuedCount(VideoAnswersSentNotification, 1)
    const after = await teamPage(client, set)
    assert.containSubset(after.videoAnswers.request!.questions, [
      { prompt: QUESTIONS[0].prompt, answer: { text: null } },
      {
        prompt: QUESTIONS[1].prompt,
        answer: { text: 'A sorted list next to the table.', video: null },
      },
    ])
    assert.deepEqual(after.application.match, before.application.match)
    const shown = after.videoAnswers.request!.questions![0].answer.video!
    const team = await client.get(shown.url).loginAs(set.owner)
    team.assertStatus(200)
    await rm(join(storageRoot(), answer.fileKey!))
  })

  test('parts come in order and have the right size', async ({ client, assert }) => {
    const set = await asked()
    const page = browser(client, set)
    const begun = await page.start(0, LARGE.length)
    const { id } = begun.body()
    const part = (n: number) => LARGE.subarray(n * VIDEO_PART_BYTES, (n + 1) * VIDEO_PART_BYTES)

    const second = await page.part(id, VIDEO_PART_BYTES, part(1))
    second.assertStatus(409)
    assert.equal(second.body().received, 0)
    await page.part(id, 0, part(0))
    // Sent again, because the answer got lost: the page hears where to go on.
    const again = await page.part(id, 0, part(0))
    again.assertStatus(409)
    assert.equal(again.body().received, VIDEO_PART_BYTES)
    const ahead = await page.part(id, 2 * VIDEO_PART_BYTES, part(2))
    ahead.assertStatus(409)

    const short = await page.part(id, VIDEO_PART_BYTES, part(1).subarray(1))
    short.assertStatus(422)
    const empty = await page.part(id, VIDEO_PART_BYTES, Buffer.alloc(0))
    empty.assertStatus(422)
    const large = await page.part(id, VIDEO_PART_BYTES, Buffer.alloc(VIDEO_PART_BYTES + 1))
    large.assertStatus(413)
    const nowhere = await page.part(id, 'x', part(1))
    nowhere.assertStatus(422)
    const unfinished = await page.finish(id)
    unfinished.assertStatus(422)

    await page.part(id, VIDEO_PART_BYTES, part(1))
    // More than was announced.
    const more = await page.part(id, 2 * VIDEO_PART_BYTES, Buffer.alloc(VIDEO_PART_BYTES))
    more.assertStatus(422)
    await page.part(id, 2 * VIDEO_PART_BYTES, part(2))
    const done = await page.finish(id)
    done.assertStatus(200)
    const { fileKey } = await VideoAnswer.findOrFail(id)
    assert.deepEqual(readFileSync(join(storageRoot(), fileKey!)), LARGE)
    const late = await page.part(id, LARGE.length, Buffer.from('more'))
    late.assertStatus(409)
    assert.equal(await mediaSize(fileKey!), LARGE.length)
    await rm(join(storageRoot(), fileKey!))
  })

  test('a file is judged by what is in it', async ({ client, assert }) => {
    const set = await asked()
    const page = browser(client, set)
    const send = async (bytes: Buffer) => {
      const begun = await page.start(0, bytes.length)
      const { id } = begun.body()
      const part = await page.part(id, 0, bytes)
      return part.status() === 200 ? page.finish(id) : part
    }
    for (const bytes of [
      Buffer.from('<html><script>alert(1)</script></html>'),
      readFileSync(app.makePath('tests/fixtures/cv.pdf')),
      recorded('spoken.webm'),
      VIDEO.subarray(0, 60),
    ]) {
      const refused = await send(bytes)
      refused.assertStatus(422)
      assert.include(refused.body().error, 'not a video')
    }
    // 60 seconds are planned, and double is taken from everybody.
    const long = await send(lasting(126))
    long.assertStatus(422)
    assert.include(long.body().error, '120 seconds')
    assert.lengthOf(await VideoAnswer.all(), 0)
    const longer = await send(lasting(118))
    longer.assertStatus(200)
    const kept = await VideoAnswer.firstOrFail()
    assert.equal(kept.seconds, 118)
    await kept.delete()

    const large = await page.start(0, VIDEO_BYTES_MAX + 1)
    large.assertStatus(422)
    const elsewhere = await page.start(2, 100)
    elsewhere.assertStatus(422)
  })

  test('a new recording takes the place of the old one only when it is through', async ({
    assert,
  }) => {
    const set = await asked()
    const first = await filmed(set)
    // Broken off, then given up for another try.
    const stuck = await startUpload(await load(set), 0, LARGE.length)
    await addPart(await load(set), stuck.id, 0, LARGE.subarray(0, VIDEO_PART_BYTES))
    await stuck.refresh()
    assert.isTrue(await exists(first.key))
    const second = await filmed(set)
    assert.isFalse(await exists(first.key))
    assert.isFalse(await exists(stuck.fileKey!))
    assert.isTrue(await exists(second.key))

    await writeAnswer(await load(set), 0, 'I would rather write.')
    assert.isFalse(await exists(second.key))
    const [only, ...others] = await VideoAnswer.all()
    assert.equal(only.body, 'I would rather write.')
    assert.lengthOf(others, 0)
  })

  test('not without end', async ({ assert }) => {
    const set = await asked({ takes: QUESTIONS.length * VIDEO_TAKES_PER_QUESTION - 1 })
    await startUpload(await load(set), 0, 100)
    await assert.rejects(async () => startUpload(await load(set), 1, 100), /a lot of recordings/)
    await writeAnswer(await load(set), 1, 'Writing always works.')
  })

  test('writing needs no agreement to videos', async ({ client, assert }) => {
    const set = await asked({ termsVersion: null, agreedAt: null })
    const page = browser(client, set)
    for (const question of [0, 1]) await page.post('/written', { question, body: 'In writing.' })
    await page.post('/send')
    await set.request.refresh()
    assert.isNotNull(set.request.sentAt)
    assert.isNull(set.request.deleteVideosAt)
    assert.isNull(set.request.agreedAt)
    // The team is not told anything about it either.
    const { videoAnswers } = await teamPage(client, set)
    assert.notInclude(JSON.stringify(videoAnswers), 'agreed')
  })

  test('nobody else gets at it', async ({ client, assert }) => {
    const set = await asked()
    const other = await asked()
    const { owner: stranger } = await createCompany()
    const member = await addMember(set.company)
    const { answer, key } = await filmed(set)
    const upload = await startUpload(await load(set), 1, VIDEO.length)

    for (const user of [other.candidate, set.owner, stranger]) {
      const page = browser(client, set, user)
      for (const request of [
        client.get(page.url).loginAs(user).redirects(0),
        page.post('/agree', { consent: true, terms: VIDEO_TERMS }),
        page.post('/written', { question: 0, body: 'Mine' }),
        page.start(0, 100),
        page.part(upload.id, 0, VIDEO),
        page.finish(upload.id),
        page.remove(answer.id),
        page.post('/send'),
      ]) {
        const response = await request
        assert.include([302, 403, 404], response.status())
      }
    }
    // Somebody else's upload, by way of a request of one's own.
    const crossed = browser(client, other)
    const part = await crossed.part(upload.id, 0, VIDEO)
    part.assertStatus(422)
    const removed = await crossed.remove(answer.id)
    removed.assertStatus(404)
    assert.isTrue(await exists(key))
    await upload.refresh()
    assert.equal(upload.received, 0)

    await browser(client, set).remove(upload.id)
    await writeAnswer(await load(set), 1, 'Text')
    await sendAnswers(await load(set))
    const url = mediaUrl('video', answer.id)
    const status = async (address: string, user?: User) => {
      const request = client.get(address)
      const response = await (user ? request.loginAs(user) : request)
      return response.status()
    }
    assert.equal(await status(url, member), 200)
    assert.equal(await status(url, stranger), 404)
    assert.equal(await status(url, other.candidate), 404)
    assert.equal(await status(url), 404)
    assert.equal(await status(`/files/media/video/${answer.id}`, member), 404)
    const foreign = await client
      .get(`/employer/applications/${set.application.id}`)
      .loginAs(stranger)
    foreign.assertStatus(404)
    await rm(join(storageRoot(), key))
  })

  test('deletes a video after sending, also once the application is withdrawn', async ({
    client,
    assert,
  }) => {
    const set = await asked()
    const page = browser(client, set)
    const { answer, key } = await sent(set)
    await client
      .post(`/applications/${set.application.id}/withdraw`)
      .withCsrfToken()
      .loginAs(set.candidate)
      .redirects(0)
    // Like the CV, it stays with the company unless the candidate says no.
    assert.isTrue(await exists(key))
    await page.remove(answer.id)
    assert.isFalse(await exists(key))
    const gone = await client.get(mediaUrl('video', answer.id)).loginAs(set.owner)
    gone.assertStatus(404)
    const { videoAnswers } = await teamPage(client, set)
    assert.deepInclude(videoAnswers.request!.questions![0].answer, { text: null, video: null })
    // What was written is part of the application, like the cover letter.
    const written = await VideoAnswer.findByOrFail('position', 1)
    const refused = await page.remove(written.id)
    refused.assertStatus(404)
    await written.refresh()
    assert.isNotNull(written.body)
  })

  test('nothing is recorded or sent when it is closed, on hold or too late', async ({ assert }) => {
    const set = await asked()
    await filmed(set)
    await writeAnswer(await load(set), 1, 'Text')
    const refused = async (words: RegExp) => {
      await assert.rejects(async () => sendAnswers(await load(set)), words)
      await assert.rejects(async () => startUpload(await load(set), 0, 100), words)
      await assert.rejects(async () => writeAnswer(await load(set), 0, 'Text'), words)
      await assert.rejects(async () => agree(await load(set), VIDEO_TERMS), words)
    }
    set.company.suspendedAt = DateTime.now()
    await set.company.save()
    await refused(/on hold/)
    set.company.suspendedAt = null
    await set.company.save()
    set.application.status = 'rejected'
    await set.application.save()
    await refused(/closed/)
    set.application.status = 'reviewing'
    await set.application.save()
    set.request.expiresAt = DateTime.now().minus({ minutes: 1 })
    await set.request.save()
    await refused(/run out/)
  })
})

test.group('Video answers: cleaning up', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())
  group.each.setup(() => {
    mail.fake()
    return () => mail.restore()
  })

  test('the scheduler deletes what is over and nothing else', async ({ client, assert }) => {
    const old = DateTime.now().minus({ hours: 25 })
    const past = DateTime.now().minus({ minutes: 1 })

    const running = await asked()
    const draft = await filmed(running)
    const half = async (set: Set) => {
      const upload = await startUpload(await load(set), 1, LARGE.length)
      await addPart(await load(set), upload.id, 0, LARGE.subarray(0, VIDEO_PART_BYTES))
      return upload.refresh()
    }
    const stuck = await half(running)
    await VideoAnswer.query().where('id', stuck.id).update({ updated_at: old.toJSDate() })
    const fresh = await half(await asked())

    const late = await asked()
    const never = await filmed(late)
    await writeAnswer(await load(late), 1, 'Never sent')
    await late.request.merge({ expiresAt: past }).save()

    const kept = await asked()
    const watched = await sent(kept)
    await kept.request.refresh()
    assert.closeTo(kept.request.deleteVideosAt!.diffNow('days').days, VIDEO_KEEP_DAYS, 0.1)
    await kept.request.merge({ expiresAt: past }).save()
    const over = await asked()
    const done = await sent(over)
    await over.request.refresh()
    await over.request.merge({ deleteVideosAt: past }).save()
    // The day counts, also when the scheduler is late.
    const tooLate = await client.get(mediaUrl('video', done.answer.id)).loginAs(over.owner)
    tooLate.assertStatus(404)

    await mkdir(join(storageRoot(), 'videos'), { recursive: true })
    const orphan = `videos/${crypto.randomUUID()}.mp4`
    await writeFile(join(storageRoot(), orphan), 'video')
    for (const key of [orphan, draft.key, watched.key]) {
      await utimes(join(storageRoot(), key), old.toJSDate(), old.toJSDate())
    }

    await sweepVideos()
    assert.isTrue(await exists(draft.key))
    assert.isTrue(await exists(fresh.fileKey!))
    assert.isTrue(await exists(watched.key))
    for (const key of [stuck.fileKey!, never.key, done.key, orphan]) {
      assert.isFalse(await exists(key))
    }
    assert.lengthOf(await VideoAnswer.query().where('video_request_id', late.request.id), 0)
    assert.lengthOf(await VideoAnswer.query().where('video_request_id', over.request.id), 2)
    assert.equal(await sweepVideos(), 0)
    for (const key of [draft.key, fresh.fileKey!, watched.key]) await rm(join(storageRoot(), key))
  })

  test('deleting the account deletes every answer', async ({ client, assert }) => {
    const set = await asked()
    const { key } = await sent(set)
    const second = await asked()
    await second.application.merge({ candidateId: set.candidate.id }).save()
    const upload = await startUpload(
      await findForCandidate(set.candidate.id, second.request.id),
      0,
      LARGE.length
    )
    const request = await findForCandidate(set.candidate.id, second.request.id)
    await addPart(request, upload.id, 0, LARGE.subarray(0, VIDEO_PART_BYTES))
    await upload.refresh()

    await client
      .post('/account/delete')
      .form({ password: 'candidate-password' })
      .withCsrfToken()
      .loginAs(set.candidate)
      .redirects(0)
    assert.lengthOf(await VideoRequest.all(), 0)
    assert.lengthOf(await VideoAnswer.all(), 0)
    assert.isFalse(await exists(key))
    assert.isFalse(await exists(upload.fileKey!))
    // A part that was on its way.
    await assert.rejects(
      () => addPart(request, upload.id, VIDEO_PART_BYTES, LARGE.subarray(VIDEO_PART_BYTES)),
      /not here any more/
    )
    const { videoAnswers } = await teamPage(client, set)
    assert.isNull(videoAnswers.request)
  })
})
