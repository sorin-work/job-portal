# A file for the auditor

Two things for whoever asks what AI models do here with applicants, and what
people made of it:

- a page in plain words, made from the settings in use: `/employer/ai` for the
  company, `/companies/:slug/ai` for everybody;
- a ZIP per company and period with what models suggested, with which
  instructions, what a person changed and what came next.

Neither is legal advice, and neither says that a company complies with a law.

## What the database knows

Looked up for every use of a model that touches a person, in December 2026.
"Before" is what was stored until this feature came.

| Use                       | Model                                                         | Instructions                        | Suggestion                                                                       | Correction                                                                          | What came next                                |
| ------------------------- | ------------------------------------------------------------- | ----------------------------------- | -------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- | --------------------------------------------- |
| Questions of an interview | Before: only the last one of the interview. Now each question | Before: no. Now each question       | `interview_messages.body`                                                        | None: a question is asked or not                                                    | `application_status_changes`                  |
| Scores of an interview    | On the card                                                   | Before: no. Now on the card         | On the card. Before: scoring again overwrote it. Now `earlier` keeps the numbers | `interview_score_corrections`, the last one per topic; each one in the activity log | `application_status_changes`                  |
| General interviews        | The same, always the model of the site                        | The same                            | The same, one card for all companies                                             | Per company                                                                         | Per application it is attached to             |
| Rejection drafts          | Before: no. Now in the activity log                           | Before: no. Now in the activity log | Not kept, on purpose                                                             | Before: no. Now whether the text sent is the draft                                  | The rejection                                 |
| Reading a CV              | Only counts in `llm_calls`                                    | Before: no. Now in `llm_calls`      | `cv_imports`, for 7 days at most                                                 | What the candidate takes over                                                       | Nothing at a company; no company learns of it |
| Matching by meaning       | `meaning_spaces`                                              | It has none                         | Not kept: lists are worked out when opened                                       | None                                                                                | Not known                                     |
| Match score               | None, it is a calculation                                     | None                                | Not kept: worked out when opened                                                 | None                                                                                | Not known, and neither who sorted by it       |

Rows from before stay as they were. The file says "not recorded" for them and
guesses nothing. For an old question it gives the last model of the interview
and says in a column of its own that this is what it is.

## The version of the instructions

`ask()` in `app/services/llm/index.ts` makes a fingerprint of the system text
it really sends (12 characters of a SHA-256) and keeps the text in
`llm_instructions` the first time. Every result has it as `instructions`, and
whoever stores the model stores it next to that. Nobody has to raise a version
number, so nobody can forget to.

It covers the instructions, not the words the app puts around the texts of
people in a message. For scoring, `score_checks.prompt_hash` covers those too.

## The list of uses

`MODEL_USES` in `app/services/auditor/sources.ts` has an entry for each use.
The two pages, the ZIP, its README and the count of what was deleted are all
made from it. An entry has

- `purpose`: the key in `LLM_PURPOSES`, or null for the calculation without a
  model. Without a model for the purpose, the entry is on no page;
- `explains`: what it does, gets, does not get and may suggest, who decides,
  where applicants are told and how they object;
- `record`: a file with its columns and a query, or `{ none: 'why not' }`.

To add one, write the entry in a file of its own in `app/services/auditor/` and
put it on the list. The query gets ids of applications and returns one
`Suggestion` per row; the columns in front and behind (applicant, day, model,
next step) come from `file.ts`. The same query counts what goes with a deleted
account. Things that need no entry are in `NO_USE` with the reason. A test
fails for a purpose that is in neither.

Every table an entry reads belongs into the list in "nothing anybody wrote, no
name, no time and no id gets in" in `tests/functional/auditor_file.spec.ts`. It
fills all text columns with a marker and looks for it in the ZIP.

## The ZIP

`GET /employer/ai/file?from=2026-10&to=2026-12`, whole months in UTC, 12 at
most. A suggestion belongs to the month it was made in; what people did with it
is told as of today.

| File                                       | What                                                        |
| ------------------------------------------ | ----------------------------------------------------------- |
| `README.txt`                               | Every file and column in words, and what is missing         |
| `what-the-models-do.txt`                   | The page of the company as text                             |
| `interview-questions.csv`                  | A row per question, without the question                    |
| `interview-scores.csv`                     | A row per scored topic, also of scorings that were replaced |
| `rejection-drafts.csv`                     | A row per draft, without the draft                          |
| `models.csv`                               | Calls per purpose, model and instructions, from `llm_calls` |
| `score-checks.csv`                         | The [checks for bias](score-checks.md) of the site's models |
| `instructions/<purpose>-<fingerprint>.txt` | What the models were told                                   |

**ZIP and not one file**, because questions, scores and drafts have different
columns, and a spreadsheet opens a CSV.

**Made in the request and not stored.** There is no copy to protect, to delete
or to forget about, and the rights are checked at the moment of the download.
5,000 interviews with 65,000 rows took about two seconds on a laptop, and 500
general interviews on top one more. It is read in one transaction that sees one
state, and built in memory, so an error is an error page and not half a file. A
company may make ten in an hour.

**Numbers for applicants are new in every ZIP.** A person has one number in all
files of one ZIP. Keeping it for the next one would need a stored key, and any
two files could then be put together into a longer history of one person. The
price is that two periods cannot be compared person by person; for that, one
file covers up to a year.

**This is pseudonymous and not anonymous.** Names, texts, quotes, reasons,
titles of adverts and topics, times, ids and names of colleagues are not in it.
Days and scores are, so whoever can open the applicants of the company can find
a person again. The README and the page say so.

Corrections that another company made on the same general interview are not in
the file, and it does not say that there are any.

**A person of the team is a role**, the one of today: the app does not keep
which role somebody had before.

What the file leaves out, and says so in the README:

- Interviews still under way, because the team does not read along either.
- Scores of an applicant who then asked for a person: "not shown", as on the page.
- General interviews that were deleted, taken again or taken off an application.
  They belong to the candidate, and companies are not told.
- Suggestions of deleted accounts. `forgotten_suggestions` keeps how many there
  were per company, kind and month ("3 suggested scores of this period belong to
  deleted accounts"). Accounts deleted before this feature are counted by
  application, because nobody knows what was suggested about them.

## Who may do what

| Who                       | `/employer/ai`                     | The file |
| ------------------------- | ---------------------------------- | -------- |
| Owner                     | Yes                                | Yes      |
| Recruiter, hiring manager | Yes, without the form              | No       |
| Interviewer               | No                                 | No       |
| Admin                     | For the house company, as an owner | The same |
| Everybody                 | `/companies/:slug/ai`              | No       |

The page has the right `reports.view`, the file `ai_record.export`. A download
is in the activity log as `company.ai_record`, with the period and the number of
rows.

Candidates may read the page: it is about them, and most of it is already on the
privacy page and before an interview, only not for one company and its settings.
It is linked from the page of the company and from the one before an interview.
It says whether the company brought its own model, and not which one.

## Questions of the EU AI Act

Looked up on 23 December 2026, by a programmer and not by a lawyer. Have it
checked before relying on it.

The text: [Regulation (EU) 2024/1689, consolidated on 27 July 2026](https://eur-lex.europa.eu/legal-content/EN/TXT/HTML/?uri=CELEX:02024R1689-20260727),
after the changes of Regulation (EU) 2026/1744. Article by article:
[AI Act Service Desk](https://ai-act-service-desk.ec.europa.eu/en/ai-act/article-26)
of the Commission.

- [Annex III](https://ai-act-service-desk.ec.europa.eu/en/ai-act/annex-3), point
  4(a), lists systems for recruiting, "in particular" for filtering applications
  and evaluating candidates, as high-risk.
  [Article 6(3)](https://ai-act-service-desk.ec.europa.eu/en/ai-act/article-6)
  has exceptions, and none where people are profiled.
- By [Article 113](https://ai-act-service-desk.ec.europa.eu/en/ai-act/article-113)
  the rules for high-risk systems of Annex III apply from 2 December 2027.

| Question                                                                                                                                                                                              | Does the file help?                                                                                                                                                     |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Logs a deployer keeps for at least six months ([Art. 26(6)](https://ai-act-service-desk.ec.europa.eu/en/ai-act/article-26), [Art. 12](https://ai-act-service-desk.ec.europa.eu/en/ai-act/article-12)) | Partly. It shows what was suggested, when, by which model and with which instructions. It is not the raw exchange with the model, and rows of deleted accounts are gone |
| Human oversight (Art. 26(2))                                                                                                                                                                          | Partly. It shows corrections and who made them. That nobody changed a score does not show that somebody looked. Nothing about training or competence                    |
| Watching how the system does (Art. 26(5))                                                                                                                                                             | Partly, with the checks for bias and the number of corrections. Reporting incidents is not part of it                                                                   |
| Telling applicants (Art. 26(11))                                                                                                                                                                      | The public page and the page before an interview have material for it. Whether they are enough is for a lawyer                                                          |
| Explaining a decision to a person ([Art. 86](https://ai-act-service-desk.ec.europa.eu/en/ai-act/article-86))                                                                                          | Material about the part a model had. The explanation has to be about the person and comes from the company                                                              |
| Whether a system is high-risk at all (Art. 6)                                                                                                                                                         | No                                                                                                                                                                      |
| Duties of the provider: technical documentation, conformity, registration                                                                                                                             | No                                                                                                                                                                      |
| Input data that is relevant and representative (Art. 26(4))                                                                                                                                           | No                                                                                                                                                                      |
| Informing the workforce and its representatives (Art. 26(7))                                                                                                                                          | No, though the page can be handed to them                                                                                                                               |
| Impact assessments (Art. 26(9), [Art. 27](https://ai-act-service-desk.ec.europa.eu/en/ai-act/article-27))                                                                                             | No, though the page answers some of what they ask                                                                                                                       |

Whether the site or the company is the provider or the deployer is a question
for a lawyer too, above all where a company brings its own model.

## Left out

- Which order of applicants somebody saw. The match score and the lists by
  meaning are worked out when opened; keeping them would mean a record of who
  looked at whom.
- The wording of messages around the instructions, see above.
- A file across all companies for the admins of the site.
