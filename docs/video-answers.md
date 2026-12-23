# Video answers

A company can ask an applicant two or three questions, which are answered on
video or in writing and watched when it suits the team. It needs no language
model and has nothing to do with the [interviews](interviews.md) one leads.

## Trying it

In the demo data the backend advert has two questions, and
`candidate@example.com` is asked to answer them: _Applications_, then "The
company has a few questions for you". `demo@example.com` sees the answers on
the application once they are sent. Browsers allow the camera on `localhost`
and on https only.

Without a camera, start Chrome with `--use-fake-device-for-media-stream`.

## How it goes

1. The team writes two or three questions for an advert, each with a planned
   length of 30 to 180 seconds, at `/employer/jobs/:id/video-questions`. A
   video may take double of that, from everybody and without asking: the team
   sees how long a video is, so a wish for [more time](adjustments.md) would
   show.
2. On an application somebody of the team presses "Ask". The applicant gets an
   email and has 14 days. Nobody is asked automatically when they apply, so
   that nobody is filmed only to be filtered out, and asking does not move the
   application. The questions are copied then: changing them later does not
   surprise somebody who is preparing.
3. The applicant answers each question on video or in writing. Before the first
   recording they agree to an explanation (`VIDEO_TERMS`); writing needs no
   agreement. They look at a recording before it leaves the browser, do it
   again as they like, and can change every answer until they send all of them.
4. The team gets an email and sees question by question what was answered.

## Without a camera

Writing is offered next to recording for every question, in the invitation as
well. The team reads that both count the same, sees a written answer the way it
sees a video, and is not told whether somebody had a camera, tried to record or
refused to agree. A video without sound is accepted: some people answer in sign
language.

## What nobody does with a video

No analysis of any kind: no faces, voices, emotions, looks or rooms, no
transcript, no score, no thumbnail. No model gets a video or hears of one. The
[match](matching.md) and the lists of applicants do not know about it. Keep it
that way: recognising emotions at work is forbidden in the EU, and it does not
work anyway. The server reads the structure of a file (container, tracks,
length) and never decodes a picture.

## Who sees what, and for how long

| What                                    | Who                                  | Until                                                                                   |
| --------------------------------------- | ------------------------------------ | --------------------------------------------------------------------------------------- |
| A recording that was not used           | The candidate, in the browser        | The page is left                                                                        |
| Answers that are not sent               | The candidate                        | The 14 days are over, the candidate deletes them, or the team asks again                |
| Half a recording                        | Nobody                               | A day after the last part arrived                                                       |
| A video that was sent                   | The candidate and the company's team | 90 days after sending, or the candidate deletes it, also once the application is closed |
| A written answer that was sent          | The same                             | Stays with the application, like the cover letter                                       |
| Everything, when the account is deleted | -                                    | Deleted at once, with the request                                                       |

- `delete_videos_at` is written when the answers are sent, so changing
  `VIDEO_KEEP_DAYS` later does not change what somebody was promised. From that
  moment the video cannot be played, also when the scheduler is late.
- Withdrawing deletes nothing, as with the CV. Unlike the CV, a video can be
  deleted by itself at any time. The team then reads that there is no recording
  any more, and not why.
- Before the answers are sent the team sees that the applicant was asked and
  until when. Not whether something is recorded, and not how often.
- The team's player offers no download. Somebody who may watch a video can
  still copy it, and the explanation says so.
- Watching is not in the audit log, as downloading a CV is not. Asking and
  changing the questions are (`video.ask`, `video.ask_again`,
  `video.questions`).

| What happens                                   | The questions                                     |
| ---------------------------------------------- | ------------------------------------------------- |
| Application withdrawn, rejected or hired       | Closed. Open again if the rejection is taken back |
| Advert closed or expired                       | Go on: that stops new applications only           |
| Company suspended, advert hidden by moderators | On hold, nobody can be asked                      |
| Nothing sent in 14 days                        | Run out; the team can ask again, with a new start |

## Sending a recording

The browser keeps the recording in memory and sends it in parts of 1 MB, which
is what nginx lets through without being told.

1. `POST /video-answers/:id/uploads` with `question` and `size` makes room and
   answers with an id.
2. `POST .../uploads/:answerId/parts?at=<bytes>` with the part as the body
   (`application/octet-stream`). It is stored if `at` is how much is there and
   the length is right: a full part, or the rest. Otherwise nothing changes; a
   part out of order gets a 409 with `received`, and the page goes on from there.
   A part that breaks off on the way leaves nothing.
3. `POST .../uploads/:answerId/finish` looks at what is in the file and makes it
   the answer. Only then the answer that was there before is deleted.

Every step can be repeated. When the connection is gone, the page tries again
by itself for about three minutes and as soon as the browser is online, then
offers a button. What is not saved yet is lost when the page is closed; the
browser warns.

The kind of file comes from its first bytes and is checked again at the end
from its structure, read in pieces of 64 KB so that no video is loaded into
memory (`inspectStored`). Names and types a browser sends are ignored.

| Limit                              | Value                | Where                           |
| ---------------------------------- | -------------------- | ------------------------------- |
| Length planned                     | 30 to 180 s          | `VIDEO_SECONDS`                 |
| Length taken                       | Double, and 5 s      | `longestVideo`                  |
| Size                               | 120 MB               | `VIDEO_BYTES_MAX`               |
| Recordings somebody starts to send | 10 for each question | `VIDEO_TAKES_PER_QUESTION`      |
| The same, all applications         | 40 an hour           | `start/limits/video_answers.ts` |
| Parts                              | 3,000 an hour        | the same                        |

The page asks for 640 by 480 at 1 Mbit/s, so three minutes are about 25 MB, and six about 50. A
request holds at most three answers and three uploads.

## Which browser plays what

Nothing is converted: that needs ffmpeg and a worker, and is still open. A video
is stored as the browser recorded it. Where the browser can write it, that is
H.264 in an MP4, which every current browser plays.

| Recorded in                             | File                    | Plays in                                                            |
| --------------------------------------- | ----------------------- | ------------------------------------------------------------------- |
| Safari                                  | MP4, H.264 and AAC      | Every current browser                                               |
| Recent Chrome and Edge                  | MP4, H.264, AAC or Opus | The same with AAC; with Opus (Linux, for example) not in old Safari |
| Older Chrome, or a system without H.264 | WebM, VP8 and Opus      | Chrome, Edge, Firefox; Safari from 14.1 on a Mac, 17.4 on an iPhone |
| Firefox                                 | WebM, VP8 and Opus      | As the line above                                                   |

Tried with Chromium on Linux only, recording and playing the second and the
third kind; the rest is from what the makers and testers of the browsers say,
and may differ on single devices. Where a video does not play, the page says
that this is up to the browser and not to the applicant. A WebM from a browser
carries no length and no index, so the player may show no length before the
end; the page of the application shows it below.

## Files and links

Videos lie under `STORAGE_PATH/videos`, next to the recordings of
[spoken answers](spoken-interviews.md) and outside the web root, with names the
app makes up. All instances and the scheduler need the same folder. Plan for about
75 MB per applicant who answers three questions at full length; the limit is
120 MB for each.

`GET /files/media/video/:id` plays one, with a link signed for an hour and only
for the candidate and, once it is sent, those of the company who decide about
the applicant. Everyone else
gets a 404.

The content security policy has `media-src 'self' blob:` for looking at a
recording before it is sent. The app sends no `Permissions-Policy`; a proxy that
adds one must leave `camera=(self), microphone=(self)` on every page.

The scheduler (`sweepVideos()`) deletes what is over and files without a row.

## Routes

| Route                                                        | What                                       |
| ------------------------------------------------------------ | ------------------------------------------ |
| `GET /video-answers/:id`                                     | The candidate's page                       |
| `POST /video-answers/:id/agree`                              | `consent`, `terms`                         |
| `POST /video-answers/:id/written`                            | `question`, `body`: answers in writing     |
| `POST /video-answers/:id/uploads`, `.../parts`, `.../finish` | See above, JSON                            |
| `DELETE /video-answers/:id/answers/:answerId`                | Deletes an answer, or an upload on its way |
| `POST /video-answers/:id/send`                               | Hands all answers to the team              |
| `GET`, `PUT /employer/jobs/:id/video-questions`              | The questions of an advert                 |
| `POST /employer/applications/:id/video-questions`            | Asks an applicant                          |

## Tables

- `video_question_sets`: one per advert (`job_id` is unique): `introduction`
  and `questions`, a list of `{prompt, seconds}`. A copy of an advert gets a
  copy.
- `video_requests`: one per application (`application_id` is unique), with a
  copy of both, `invited_by_id`, `expires_at`, `terms_version` and `agreed_at`,
  `takes` (how often sending was started), `sent_at` and `delete_videos_at`.
- `video_answers`: `position` of the question and either `body` or `file_key`,
  `container`, `size`, `received` and `seconds`. `finished_at` is null while a
  recording is on its way. Two partial unique indexes allow one answer and one
  upload per question. After a sent video is deleted its row stays without a
  `file_key`.

There are no variables for this.

## Building on it

- `app/services/video_answer_service.ts` is the only place that changes these
  tables. `change()` locks the request; `removeVideoRequests(ids, trx)` is for
  deleting accounts.
- `sendInParts()` in `app/domain/send_in_parts.ts` and `storeMediaPart()` in
  `app/services/media_storage.ts` know nothing about video.
- `useRecorder().open()` gives a stream to look at before `start(stream)`
  records it.
