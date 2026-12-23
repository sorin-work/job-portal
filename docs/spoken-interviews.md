# Spoken answers

In a [written interview](interviews.md) an answer can be spoken: the browser
records it, a model writes it down, the candidate corrects the text and sends
it as the ordinary written answer. A question can be read aloud. Typing is
possible at every question, also while a recording is being written down.

A live conversation is not part of this.

## Trying it

```bash
LLM_KIND=fake LLM_MODEL=fake npm run dev
```

The canned answers pretend to have listened, whatever you say. Questions are
read by the voice of your browser. Browsers allow the microphone on
`localhost` and on https only.

## Models

Add a connection on `/admin/llm` and choose it for one or both purposes. "Say
hello" then sends a second of silence, or has "Hello." read aloud.

| Purpose         | Request                                                           | Without a model                           |
| --------------- | ----------------------------------------------------------------- | ----------------------------------------- |
| `transcription` | `POST <address>/audio/transcriptions`, a form with file and model | Answers are typed                         |
| `speech`        | `POST <address>/audio/speech` with model, input, voice and `mp3`  | A voice on the candidate's device, if any |

| Server                                    | Address                          | Model, for example                                            | Voice      |
| ----------------------------------------- | -------------------------------- | ------------------------------------------------------------- | ---------- |
| [Speaches](https://speaches.ai), your own | `http://localhost:8000/v1`       | `Systran/faster-distil-whisper-small.en` (English), to listen | -          |
| the same, to read aloud                   | `http://localhost:8000/v1`       | `speaches-ai/Kokoro-82M-v1.0-ONNX`                            | `af_heart` |
| Groq                                      | `https://api.groq.com/openai/v1` | `whisper-large-v3-turbo`                                      | -          |
| OpenAI                                    | `https://api.openai.com/v1`      | `gpt-transcribe`                                              | -          |

OpenAI switches off its models for `/audio/speech` on January 6, 2027, and
`whisper-1` and the `gpt-4o-transcribe` family on February 26, 2027. Its
successor for reading aloud speaks another protocol and does not work here;
use a server of your own or the browser's voice.

- Speaches wants a model downloaded first:
  `uvx speaches-cli model download <name>`.
- The voice is a field of the connection; empty is `alloy`. The button says
  that it is an AI voice, which OpenAI requires.
- Only what every server understands is sent: no language, no hint, no format
  for the transcript. The recording is WebM, Ogg or MP4, as the browser makes
  it, and at most 8 MB.
- Writing down three minutes takes a small computer a while. Raise "Seconds to
  wait" if it times out.
- The browser's own voices are used only when they are on the device. Some
  browsers also have voices that send the text to their maker; those are left
  out. Where there is no other, the button is hidden.

There are no variables for this: `LLM_MODEL` names a chat model.

## What happens to a recording

1. `POST /interviews/:id/recordings` stores it for the open question, after
   looking at what is in the file.
2. `POST /interviews/:id/recordings/:recording/text` has it written down. The
   sound is then deleted, unless the candidate ticked that it may be kept.
3. The text goes below what is in the box. Nothing typed is replaced.
4. With the answer, everything about the question is deleted, the uncorrected
   text included. What stays is the sound of recordings that may be kept.

| What happens                                  | Recording                                                              |
| --------------------------------------------- | ---------------------------------------------------------------------- |
| The model fails                               | Stays for another try, five in all                                     |
| The candidate types and sends without waiting | Deleted; a transcript that still arrives is thrown away                |
| The page is reloaded or the connection breaks | The page finds the text, or that the model is still at it              |
| The time runs out while somebody speaks       | Recording stops, is written down and sent as it is                     |
| Nobody comes back                             | The scheduler deletes it after 24 hours, or once the interview is over |
| Kept, but no answer was sent                  | Deleted: nobody should come across sound that was never sent           |
| The candidate deletes a kept one, at any time | Gone, also for the team; the written answer stays                      |
| Account deleted                               | Deleted, kept or not                                                   |

### Limits

| What                        | Limit      | Where                               |
| --------------------------- | ---------- | ----------------------------------- |
| Length                      | 3 minutes  | `RECORDING_SECONDS_MAX`             |
| Size                        | 8 MB       | `RECORDING_BYTES_MAX`               |
| Recordings for one question | 10         | `RECORDINGS_PER_QUESTION`           |
| Recordings                  | 60 an hour | `start/limits/spoken_interviews.ts` |
| Writing down                | 90 an hour | the same                            |
| Reading aloud               | 60 an hour | the same                            |

Type and length come from the file, never from its name or from what the page
says: `inspectMedia()` in `app/domain/media_file.ts` reads the structure of
WebM, Ogg and MP4 and counts the length from the parts, because browsers write
none into a WebM. A file with a picture is refused.

### The clock

It runs while somebody speaks and stands still while a model writes down.
`seconds_used` is booked, and `question_opened_at` lies up to a minute ahead
and is moved on every 15 seconds. When the app dies in the middle, the clock
goes on by itself. The minute of grace after the end is not renewed by a
recording.

## Who hears and sees what

- **The team** gets the text of the answer, and recordings the candidate
  agreed to keep, once the interview is over. Nothing says that an answer was
  spoken or that a transcript was corrected, and the transcript itself is
  gone. Whoever listens to a kept recording can of course compare; the page
  says so before the candidate ticks it.
- **The model that writes down** gets the sound and nothing else: no name, no
  question, no advert. What somebody says about themselves is in it.
- **The interviewing model** gets the corrected text, like any other answer.
- **Nobody analyses the voice**, and no feature should: recognising emotions
  at work is forbidden in the EU.

`INTERVIEW_TERMS` is 4 with this. Someone who agreed to an earlier explanation
finishes the interview by typing.

## Files and links

Recordings lie under `STORAGE_PATH/recordings` with names the app makes up.
Every instance and the scheduler need the same folder. A file without a row is
deleted after a day.

`GET /files/media/recording/:id` plays one. It needs a link signed for an hour
and a signed-in user: the candidate, or somebody of the company who decides about
the applicant once the interview is over. It answers with parts of the file, without which Safari
plays nothing.

Players use the site's own address, which the content security policy allows
(`media-src 'self' blob:`, where `blob:` is for the
[video answers](video-answers.md)), and the voice of a model is decoded by the page
instead of being played from a `blob:` address. The app sends no
`Permissions-Policy`, so browsers allow the microphone on the site itself and
nowhere in a frame. A proxy that adds that header must leave
`microphone=(self)`, on every page: people come to the interview without
loading a new one.

## Table

`interview_recordings`: `interview_id`, `position` (of the question in
`interview_messages`), `file_key` (null once the sound is deleted),
`container`, `size`, `seconds`, `keep`, `transcript` (until the answer is sent)
and `transcribed_at`. `run_token` and `run_alive_at` are the claim of who asks
the model, `tries` and `problem` the record of what failed.

`llm_connections.voice` is the voice for reading aloud.

## Building on it

- `useRecorder({ constraints, types, maxSeconds, bitsPerSecond, onRecorded })`
  in `inertia/lib/use_recorder.ts` records anything `getUserMedia` gives, and
  returns `stream` for a preview.
- `inspectMedia(bytes)` says container, picture, sound and length.
- `app/services/media_storage.ts`: `storeMedia(folder, container, path)`,
  `readMedia(key, part)`, `mediaSize`, `deleteMedia` and
  `deleteUnknownMedia(folder, olderThan, knownKeys)`. Another kind is one more
  entry in `MEDIA_FOLDERS`.
- `mediaUrl(kind, id)` in `app/services/media_links.ts` and a resolver in
  `app/controllers/media_controller.ts` for who may play it.
- `sweepRecordings()` and `tidyRecordings(interviewId)` in
  `app/services/recording_service.ts`; `wasSpoken(interview, position)` says
  whether an answer comes from a transcript, before it is saved.
- `transcribe({ bytes, fileName, contentType })` and `speak(text)` in
  `app/services/llm/audio.ts`. In tests:
  `fakeLlm().answer('transcription', 'What was said')`.
