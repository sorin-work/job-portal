# Matching by meaning

"Built payment systems" and "fintech backend" share no word. An embedding model
turns a text into a vector, a row of numbers, so that texts with a similar
meaning are close to each other. The app uses that to widen three lists:

- **Jobs for you**: adverts that ask for none of the candidate's skills, but
  describe work like theirs, are there too, and closeness counts for the order.
- **The search of the talent pool**: people who say the search words in other
  words come after everybody who has the words.
- **The shortlist of an advert**: people from the pool whose work is close to the
  advert, without a skill they share, are at the end.

An entry that is there only because of its meaning says so. The
[match score](matching.md) and its reasons are what they were: `matchScore` does
not know that vectors exist, and the list of applicants does not use them.

It is off until an admin has chosen a model and started it, and for every
candidate until they agree.

## Setting it up

1. The database needs [pgvector](https://github.com/pgvector/pgvector). The
   compose file has it; for everything else see [below](#pgvector).
2. Add a model for embeddings on `/admin/llm`, behind an OpenAI-compatible
   address: OpenAI, Mistral, Ollama (`http://localhost:11434/v1`), LM Studio, vLLM
   and most others have `POST /embeddings`. Anthropic has none, so its connections
   are not offered. Several languages in the adverts need a multilingual model.
3. Choose it for "Matching by meaning". There is no fallback to the default,
   which is a chat model, nor to the `LLM_*` variables. The exception is
   `LLM_KIND=fake`, which has canned vectors to try it without any model.
4. The card "Matching by meaning" now says how many texts a first run sends and
   about what that costs. Nothing is sent before "Compute the vectors".

There are no variables of its own. The estimate counts one token for three
characters, which is rather too many for English. Costs are in
[AI usage](llm-usage.md) under the purpose `embedding`.

## What is sent

`app/domain/meaning_text.ts` puts the texts together, and a unit test fails when
something else gets in.

| Text    | Contains                                                                      |
| ------- | ----------------------------------------------------------------------------- |
| Profile | Headline, names of the skills, titles and descriptions of the jobs            |
| Advert  | Title, names of the skills, description                                       |
| Search  | The words a company typed into the talent pool, except with quotes or `-word` |

The text of a profile starts from what a company may read in the
[talent pool](talent-pool.md), so names, contact details, the city and withheld
skills are out, and always without employers, whatever the candidate shows. The
lines about age, nationality, gender, family and faith that the
[CV import](cv-import.md) removes are removed here too. Not in it: the text about
themselves, country, all years, education, levels, tests, pay and preferences.
Taking things out of free text catches much and not everything.

A text is cut at 6000 characters. The model only measures, it is not told
anything, so a text cannot give it instructions.

It goes to the site's model. A company's [own model](llm-usage.md) is never used:
its vectors could not be compared with those of the others.

## Being asked

A candidate's profile leaves the site for this without them doing anything, and
it did not do that before. So they are asked, on "Jobs for you" and on "What
companies see": off by default, also for those who were in the pool already.
`meaning_consents` holds the yes with the version of the explanation;
`MEANING_TERMS` has to go up when more is sent than it says, and then everybody
is asked again.

- A no deletes the vector in the same request, and so does deleting the account.
- Leaving the pool is another choice. No company finds the person from that moment,
  because the rules of the pool are part of every query. The vector stays for the
  candidate's own list.
- Adverts are public. Companies are told on the privacy page and not asked.
- Not agreeing costs nobody a place: on the lists of companies, meaning only
  adds people after the others and never moves one of them.

## How it works

`app/services/meaning/` has the parts: `tracking.ts` notices changes,
`builder.ts` computes, `search.ts` reads, `spaces.ts` knows the model, `overview.ts`
is for the admin.

**When a text changes.** Saving a profile or an advert works out the text and its
hash in the same transaction. The same hash: nothing happens. Another one: the old
vector is removed at once and a job `vectors` computes the new one. The answer is
stored only if the hash is still the same, so a vector belongs to the text as it is
now, or is not there. The scheduler looks every 15 minutes for what nobody told
about, such as adverts that ran out or were hidden, whose vectors it deletes.

**Another model.** Vectors of two models cannot be compared, not even of the same
length. A `meaning_spaces` row is all vectors of one model, and a query stays within
one. Choosing another model changes nothing yet. After "Compute the vectors" a second
space is built next to the one in use, changed texts go to both, and in the moment it
is complete one transaction switches over. The old one is deleted at the next round
of the scheduler. "Stop computing" gives up the new one.

Changing the address or the model of a connection in place is a new model too. The
vectors that are there stay in use, but there is nobody to ask for new ones, so
changed texts and searches are not matched by meaning until the new run is through.
A second connection avoids that.

A connection that is switched off is a pause: nothing is matched by meaning, and the
vectors stay. With "None" the scheduler deletes them all.

**The scale.** What is close for one model is far for another. A new model first reads
invented samples from eight lines of work (`app/domain/meaning_samples.ts`). A pair
from the same line is a good match (`good`); `floor` is halfway to the pairs from
different lines, or above nine in ten of those if that is higher. Below the floor
nothing is shown. A model that cannot tell the samples apart is refused before it has
seen anybody's text. The samples are English.

**The order.** On "Jobs for you" the closest meaning is worth 30 points next to a score
of up to 100, only for sorting. Like the weights of the score that is judgement and not
tuned on data.

**Failures.** Requests are retried like all calls to a model. A text that the server
refuses is halved until it fits, and left out ("refused") if it never does. After an
error that will not go away, the scheduler tries again after six hours; "Try again now"
does it at once. A search waits five seconds at most, then goes by words and says so. For
a minute after that no search asks. The same when the [budget](llm-usage.md) of the
company is used up; only searches count for a company, the rest is the site's.
A company can ask the model for 300 searches an hour, and pages of one count once.

A run ends after 30 seconds and queues the next one, with low priority, so interviews on
the same model are not kept waiting.

## pgvector

Migrating and running works without it. The migration creates the extension only if the
server has it, and the tables are the same in both cases: vectors are stored as `real[]`
and cast to pgvector's type in the query.

| `/admin/llm` says              | What to do                                                                                                |
| ------------------------------ | --------------------------------------------------------------------------------------------------------- |
| The server has no pgvector     | Install it on the server, or change the image as below                                                    |
| Installed, but not switched on | "Compute the vectors" does it, or `CREATE EXTENSION vector` as a superuser when the app's account may not |

### Upgrading an installation with Docker

The compose file used `postgres:17-alpine`. It now builds `docker/db`, which is that image
with pgvector 1.0.0 compiled into it, pinned by checksum. The same C library, the same
user and the same place for the data, so an existing volume works as it is:

```bash
docker compose exec -T db pg_dump -U jobportal -Fc job_portal > before.dump
docker compose up -d --build
```

The dump is a precaution. The first build needs the network. If the migration ran before the
database had the extension, "Compute the vectors" creates it.

**Do not put `pgvector/pgvector` on a volume that `postgres:17-alpine` made.** It is Debian.
Text sorts differently with its C library, so indexes on text are wrong from then on: in a
test with 20,000 rows `amcheck` found one broken, and that means lookups that miss rows and
unique indexes that let duplicates in. To change over, dump and restore into an empty volume.

Back to `postgres:17-alpine`: just change the image. The database still lists the extension,
the app notices that its library is gone, and the feature is off. Restoring a dump into a
server without pgvector reports one error, for `CREATE EXTENSION`, and restores the rest.

### Size and speed

There is no index for vectors. An index finds nearest neighbours before the other conditions
are applied, so with a strict filter it returns too few, and pgvector's need one fixed length
for a column. Comparing all rows is exact and fast enough here. On one core, 1536 numbers each, the 20
closest of all:

| Vectors | Time          | Size   |
| ------- | ------------- | ------ |
| 5,000   | 36 to 67 ms   | 40 MB  |
| 20,000  | 163 to 171 ms | 160 MB |

A column of the type `vector` was not faster beyond the noise (45 to 50 ms and 141 to 168 ms).
By these numbers 100,000 of either kind would take most of a second, and need an index per
model. That size was not tried.

## Routes

| Method | Path                          | What                                                  |
| ------ | ----------------------------- | ----------------------------------------------------- |
| PUT    | `/profile/meaning`            | `agreed`: the candidate's yes or no                   |
| POST   | `/admin/llm/vectors`          | Compute the vectors of the chosen model, or try again |
| DELETE | `/admin/llm/vectors/building` | Stop, what is in use stays                            |
| DELETE | `/admin/llm/vectors`          | Delete all vectors                                    |

## Tables

- `meaning_spaces`: `status` (`building`, `active`, `retired`; at most one of each of
  the first two), the model as it was (`connection_id`, `connection_name`, `kind`,
  `base_url`, `model`, `text_version`), `dimensions`, the scales (`profile_floor`,
  `profile_good`, `search_floor`, `search_good`), and the last `problem`.
- `job_vectors` (`space_id`, `job_id`) and `profile_vectors` (`space_id`, `user_id`):
  `text_hash`, `state` (`waiting`, `ready`, `empty`, `refused`) and `embedding`, which
  a check allows only with `ready`. Deleted with the advert, the user and the space.
- `meaning_consents`: `user_id`, `terms`, `agreed_at`. No row is a no.

## What is not known

- It was tested with canned vectors and against a stand-in for the API, not with a real
  model. Whether the scale fits real ones has to be seen; delete the vectors if it does not.
- A vector is not anonymous. Whoever has the database and the model can guess at a text,
  so the vectors are treated as personal data.
- Models carry the prejudices of the texts they learned from, also without a name or an
  age in front of them. That is why meaning adds people to the lists of companies and moves
  nobody down.
