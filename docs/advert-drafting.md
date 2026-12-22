# Drafting and checking adverts

With a language model for `drafting` (see [llm.md](llm.md)), the advert form
has two more boxes. Without one they are not there, and their routes refuse.

- **Draft from notes** turns a few lines into a title, a description, tags,
  options and up to five questions. An empty form is filled at once. When
  there is text already, the employer ticks what to take over.
- **Check this advert** lists remarks on unclear requirements, long wish lists
  and wording that puts people off. They are advice and block nothing.

Neither saves anything. Both are for members with a confirmed email address
whose company is not suspended, twenty an hour for the whole company. The
audit log records that somebody asked and whether an answer came, not the text.

To try it without a model, start the app with `LLM_KIND=fake`.

## What is checked

The model is told not to invent facts, and `tidyDraft` in
`app/domain/advert_draft.ts` does not rely on it:

- Values that do not fit the form are repaired or dropped one at a time.
- The salary fields are filled from the notes, not from the answer
  (`statedSalaries` in `app/domain/stated_salary.ts`). They need an amount, a
  currency and a period; without a period, 20,000 or more in EUR, GBP, USD or
  CHF counts as yearly. The answer only decides between several salaries.
- The location, the remote and the employment option have to be mentioned in
  the notes.
- Amounts of money, counts such as "30 days" or "a team of 12", links and
  email addresses that are not in the notes become gaps or are removed.
- HTML and images are removed. The usual sanitising on save stays as it is.

What this does not catch: facts made up in words ("a growing team, free
lunch"), and counts in other languages than English. Read a draft before you
publish it.

A remark needs a quote from the advert. `tidyRemarks` in
`app/domain/advert_check.ts` looks it up, ignoring Markdown signs and the kind
of quotation marks, shows the whole sentence and drops remarks without one.

## Gaps

A gap is a missing fact in square brackets, such as `[salary range]`.
`findGaps` in `app/domain/advert_gaps.ts` finds them in the title, the
location, the description, the tags and the questions:

- all words in the brackets name facts (`[start date]`, `[team size]`), and
  there is no figure among them, or
- they start with "fill in:", "add", "insert", "TBD" and the like. Drafts use
  `[fill in: ...]` for whatever the word list does not know.

Links, footnotes, `[m/f/d]`, `[remote]`, `[Platform Team]`, code and headings
such as `[Benefits]` above a list or `[Location]: Berlin` are not gaps.

With a gap in it an advert cannot be published or put back up, whoever wrote
it and with or without a model. An edit cannot bring one into an advert that is
not a draft, because closed adverts can be read too. Gaps that such an advert
already has do not stop other edits, and nothing is taken down.

## Behind a proxy

A model can take minutes, and so do these two requests. A proxy in front of the
app needs a read timeout that is longer, for example `proxy_read_timeout 600s`
in nginx. When it gives up earlier, the form shows an error and keeps the notes.
