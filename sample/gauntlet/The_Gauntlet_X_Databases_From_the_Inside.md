# The Gauntlet X — Databases, From the Inside

## Eight modules that take you from "I store things in JSON files" to "I can design, index, tune, back up and replicate a relational database, and say why", built on the data you already own: the hub's notes, OSL's operations and Marginalia's annotations

You already run a database. It just isn't called one. The hub keeps notes in a JSON array, settings with a revision number, tags one per line, details as an append-only log, and an index of every file by its SHA-256 ([VIII-M87](VIII-M87.html)). Marginalia merges annotations last-writer-wins with tombstones ([IX-M97](IX-M97.html)). OSL syncs append-only operations between phones and a node.

This volume takes each of those ideas and shows you the version a relational database has had for forty years, so that **every database concept arrives attached to something you built**. It is the ground floor for Week 1 of [Volume XI](vol-XI.html), the three-week interview track, and it stays useful long after it.

The center of gravity is **the database as a set of promises**:

- a schema promises what the data can look like,
- an index promises a fast path to it,
- a transaction promises all or nothing,
- the WAL promises it survives a crash,
- a replica promises a second copy, a little late.

## Fences for this volume

- **Lab only.** Postgres (and later Oracle Free) in Docker or a VM of your own. No production data, no one else's data.
- **Made-up rows.** Generate notes, members and operations; never load your real `notes.json` into a lab.
- **Type it yourself first.** Every query in this volume is typed by hand once before you use a GUI or an ORM for it.

> **A database is a program that keeps promises about data under failure. Learn the promises and you can learn any vendor.**

## How to run this volume

Each module: **Story · Ground Floor · Briefing · The trap · The feature · Decision map · Research targets · Measure ritual · Slow walk · Prove it**, then **Ties** (where the same idea lives in the hub, OSL, Marginalia and the interview track).

One lab for the whole volume:

```sh
docker run -d --name pg -e POSTGRES_PASSWORD=lab -p 5432:5432 postgres:17
docker exec -it pg psql -U postgres
```

Keep a **SQL notebook**: every query you write, its output, and one sentence on what it taught you. That notebook is the evidence you bring to interviews.

---

# M99 — Tables, Keys and SQL by Hand · the relational model in an afternoon · (M)

> **Story.** As someone who has only kept data in files, I want to model something I know (my notes) as tables and query it in SQL, so that SQL stops being a foreign language.
>
> **Acceptance criteria.**
> - You can create tables with primary and foreign keys and say what each key promises.
> - You can write SELECT with WHERE, JOIN, GROUP BY, HAVING and ORDER BY without looking anything up.
> - You can explain the difference between an inner and a left join with a picture.

## Ground Floor — From JSON to rows

*Read this before the Briefing. It assumes you have read a JSON file and used a terminal.*

**Look up:** relation, row, column, primary key, foreign key, NULL; `psql`'s `\d`, `\dt`, `\x`.

**Do:** open the hub's note shape in `CLAUDE.md` ("Notes") and, on paper, split one note into the tables it would become.

## Briefing

A hub note is one JSON object with a `doc`, a `quote`, a `type`, a `text`, a `ts`. In a relational database the same facts become **tables that refer to each other**:

```sql
CREATE TABLE document (
  id      bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  path    text NOT NULL UNIQUE,
  sha256  char(64)
);
CREATE TABLE highlight_type (
  id    text PRIMARY KEY,          -- 'key', 'question', … as in hub.json
  name  text NOT NULL,
  color text NOT NULL
);
CREATE TABLE note (
  id        text PRIMARY KEY,
  doc_id    bigint NOT NULL REFERENCES document(id),
  type_id   text REFERENCES highlight_type(id),
  quote     text NOT NULL DEFAULT '',
  body      text NOT NULL DEFAULT '',
  status    text NOT NULL CHECK (status IN ('open','highlight')),
  created   timestamptz NOT NULL DEFAULT now()
);
```

Four ideas carry everything else:

- **A primary key** names one row for ever. The hub's note `id` is one.
- **A foreign key** promises the thing referred to exists. The hub cannot promise that (a note can point at a deleted file); Postgres refuses the insert.
- **NULL** means "unknown", not "empty". `NULL = NULL` is not true. The hub's `""` ("none, and it outvotes") is a *value*: keep the two apart.
- **SQL is declarative.** You say *what* rows you want; the planner decides *how* ([M104](X-M104.html)).

The five clauses, in the order the database runs them: `FROM/JOIN → WHERE → GROUP BY → HAVING → SELECT → ORDER BY → LIMIT`.

## The trap

1. **One big table with everything** (the JSON habit). Then a colour change touches 10,000 rows.
2. **`WHERE x = NULL`.** Always false. Use `IS NULL`.
3. **A LEFT JOIN with a filter on the right table in WHERE.** It silently becomes an inner join; put that filter in `ON`.

## The feature

Load 2,000 made-up notes over 50 documents and 4 types (a `generate_series` script), then answer in SQL: notes per document, the 5 documents with the most open notes, types never used, and documents with no notes at all (a LEFT JOIN ... WHERE note.id IS NULL).

## Decision map

1. **Surrogate or natural key.** `bigint identity` · the path · the SHA-256. *Forcing:* what happens when a file is renamed?
2. **Text with CHECK or a lookup table** for `status`.
3. **`timestamptz` or `timestamp`.** *Forcing:* a phone in another time zone.

## Research targets

- **Joins as Venn-free pictures — 25 min.**
  **Done when:** you can draw inner, left and full outer joins as row matching, not circles.
- **Three-valued logic — 25 min.**
  **Done when:** you can predict `NOT (NULL = 1)` and `COUNT(col)` vs `COUNT(*)`.

## Measure ritual

**Numbers:** rows in each table, bytes on disk (`SELECT pg_size_pretty(pg_total_relation_size('note'))`), and the same 2,000 notes as a JSON file. Write the ratio.

## The slow walk

1. Start the lab container and `psql`.
2. Create the three tables. `\d note`. **Check:** you can read every line.
3. Insert by hand one document, one type and two notes. Try a note with a `doc_id` that does not exist. **Check:** refused, and you can quote the error.
4. Generate the 2,000 notes and write the four queries of the feature.
5. Rewrite one query with a subquery and once with a CTE (`WITH`). Compare.

## Prove it — the three rooms

- **Interview:** "What's a foreign key for?" A promise the database keeps for you, so the app can't create orphans.
- **Design review:** a peer stores tags as a comma-separated string in `note`. Show the query that can't be written.
- **Meetup:** "I moved my notes app's data model into Postgres in an afternoon and found three kinds of orphan."

**Ties:** the hub's note shape (`CLAUDE.md`, "Notes"); [VIII-M87](VIII-M87.html); Day 2 and Day 3 of [Volume XI](vol-XI.html).

---

# M100 — Designing a Schema · normalization, constraints and many-to-many · (L)

> **Story.** As the designer of OSL and Marginalia, I want a schema where each fact lives in one place and the database refuses impossible data, so that the app can't corrupt it however buggy it is.
>
> **Acceptance criteria.**
> - You can say what 1NF, 2NF and 3NF forbid, with an example of each from your own data.
> - You can model many-to-many (tags, collections) with a join table.
> - You can model **one person with several affiliations** that start and end independently.

## Ground Floor — Facts and where they live

*Read this before the Briefing. It assumes M99.*

**Look up:** functional dependency; 1NF/2NF/3NF; a junction (join) table; `CHECK`, `UNIQUE`, `EXCLUDE`; an entity-relationship diagram.

**Do:** list every fact in one hub note and one tag, and for each say "this depends on ___".

## Briefing

**Normalization** in one sentence: *every fact depends on the key, the whole key, and nothing but the key.*

- **1NF:** no lists in a cell. The hub's tags hold lists of items; in SQL that is a `tag_item(tag_id, item_id)` table.
- **2NF:** in a table with a two-part key, nothing depends on half of it.
- **3NF:** nothing depends on another non-key column (a note's `type_color` belongs to `highlight_type`).

**The Marginalia catalog**, as Volume XI's Day 2 asks for it:

```sql
CREATE TABLE item (id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, title text NOT NULL);
CREATE TABLE file_version (
  sha256  char(64) PRIMARY KEY,                 -- the bytes are the identity (the hub's choice too)
  item_id bigint NOT NULL REFERENCES item(id),
  size    bigint NOT NULL CHECK (size >= 0),
  added   timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE annotation (
  id        text PRIMARY KEY,
  target    char(64) NOT NULL REFERENCES file_version(sha256),
  anchor    jsonb NOT NULL,                       -- the engine's selectors, kept whole
  kind      text NOT NULL CHECK (kind IN ('highlight','underline','strike','note')),
  body      text,
  updated   bigint NOT NULL,                      -- the merge stamp
  deleted   boolean NOT NULL DEFAULT false        -- a tombstone, not a DELETE
);
```

**Identity with overlapping affiliations** (the Temple IAM postings ask for exactly this):

```sql
CREATE TABLE person (id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, name text NOT NULL);
CREATE TABLE affiliation (
  person_id bigint NOT NULL REFERENCES person(id),
  kind      text   NOT NULL,                   -- student, faculty, staff, alum, guest, sponsored…
  source    text   NOT NULL,                   -- the authoritative system: Banner, HR, sponsor
  during    tstzrange NOT NULL,                -- starts and ends independently
  PRIMARY KEY (person_id, kind, source, during)
);
-- what a person is *now*: every affiliation whose range contains now()
SELECT kind FROM affiliation WHERE person_id = $1 AND during @> now();
```

Access then follows each valid affiliation, and ends when *that* one ends, not when the person's first one did.

**JSONB is allowed, deliberately.** The engine's anchor is a value the database never queries inside: store it whole. Anything you filter or join on gets a column.

## The trap

1. **Over-normalizing what is a value.** Splitting an anchor's selectors into six tables buys nothing.
2. **A boolean `is_student` column.** The day someone is a student *and* staff, *and* the student part ends in May, it breaks.
3. **Constraints only in the app.** Two apps, one forgets. Put them in the schema.

## The feature

Draw the ER diagram for OSL's data (members, stewards, items, comments, operations, devices) and write its DDL with every key, foreign key and CHECK you can justify. Then the affiliation table above, with three people whose affiliations overlap, and a query for "who should lose access tonight".

## Decision map

1. **Where a tag lives.** Array column · join table · JSONB. *Forcing:* "every note under #exam" must use an index.
2. **Deleting.** `DELETE` · a tombstone column · a history table. *Forcing:* sync ([M106](X-M106.html)).
3. **Time.** Two columns (`starts`, `ends`) · one `tstzrange` with an `EXCLUDE` constraint against overlaps.

## Research targets

- **Normal forms with examples — 45 min (deep).**
  **Done when:** you can show a 2NF violation in a table with a composite key.
- **eduPerson schema (eduPersonAffiliation, eduPersonPrincipalName) — 25 min.**
  **Done when:** you can map your affiliation table onto its attributes.

## Measure ritual

**Numbers:** how many invalid rows your schema refuses out of a list of 10 bad inserts you write (aim for 10), and how many the app alone would have caught.

## The slow walk

1. Write the facts list (the Ground Floor). Group them by what they depend on. Each group is a table.
2. Write the catalog DDL; insert two items, three versions, five annotations.
3. Try each bad insert. **Check:** every one is refused, and you know which constraint did it.
4. Write the affiliation table, three people, and the "who loses access tonight" query.
5. Draw the ER diagram by hand (crow's feet), then compare with `\d+` output.

## Prove it — the three rooms

- **Interview:** "Model a person who is a student and an employee at once." Affiliations as rows with their own ranges and sources.
- **Design review:** a peer adds `is_faculty boolean`. Show the person it fails.
- **Meetup:** "My schema refuses ten kinds of bad data before my app ever sees them."

**Ties:** Day 2, Day 13 and Day 19 of [Volume XI](vol-XI.html); the hub's tags (`hub/js/tags.js`) as a many-to-many kept in a file; [IX-M95](IX-M95.html) (what an anchor holds).

---

# M101 — Indexes and B-trees · how a database finds one row in a million · (L)

> **Story.** As someone whose queries will one day be slow, I want to know what an index physically is, so that I add the right one and can say why it helps.
>
> **Acceptance criteria.**
> - You can draw a B-tree lookup and say why it is O(log n) with a huge base.
> - You can read `EXPLAIN` and name Seq Scan, Index Scan, Index Only Scan and Bitmap Heap Scan.
> - You can choose between a single, composite, partial and expression index.

## Ground Floor — Pages and trees

*Read this before the Briefing. It assumes M99.*

**Look up:** a disk page (8 KB in Postgres); a B-tree (not a binary tree); selectivity; `EXPLAIN` and `EXPLAIN (ANALYZE, BUFFERS)`.

**Do:** with 100 rows and then 1,000,000 rows in `note`, run `EXPLAIN SELECT * FROM note WHERE id = 'x'` and compare the plans.

## Briefing

A table is a **heap**: rows in pages, in no order. Finding one row by a column with no index means reading every page (a **Seq Scan**).

A **B-tree index** is a sorted tree of keys with pointers to rows. Each node is a page holding hundreds of keys, so a million rows is about **3 levels**: three page reads instead of thousands. It answers `=`, `<`, `>`, `BETWEEN`, `ORDER BY` and prefix `LIKE 'abc%'`.

| Index | When |
|---|---|
| single column | one selective filter |
| composite `(doc_id, created)` | filter on the first, sort or range on the second (left-most prefix rule) |
| partial `WHERE NOT deleted` | most rows are tombstones you never read |
| expression `(lower(path))` | you query on a function of the column |
| covering `INCLUDE (body)` | an Index Only Scan, no heap visit |
| GIN on `jsonb` or `tsvector` | inside JSON, full-text search |

**The hub already has one:** `.hub-index/` keeps files bucketed **by hash** and **by directory** so "is this SHA-256 anywhere?" never reads the whole workspace (`same_in`, `index_file` in `hub.cpp`). That is a hash index, maintained by hand.

**Indexes cost writes.** Every insert updates every index on the table. Index for the queries you have, not the ones you might.

## The trap

1. **An index on a column you wrap in a function.** `WHERE lower(path) = …` can't use an index on `path`.
2. **Composite index in the wrong order.** `(created, doc_id)` doesn't help `WHERE doc_id = 5`.
3. **Trusting `EXPLAIN` without `ANALYZE`.** The estimate can be off by 1000×; ANALYZE shows actual rows.

## The feature

Load 1,000,000 notes. Write three queries the hub's reader would need: notes on one document newest first; open notes of one type; notes whose body contains a word. Make each fast with one index you can justify, and paste before/after plans with timings.

## Decision map

1. **Which index for "notes on a document, newest first".** `(doc_id)` · `(doc_id, created DESC)`.
2. **Full-text search.** `LIKE '%word%'` · `pg_trgm` GIN · `tsvector` GIN.
3. **Tombstones.** Index everything · partial index `WHERE NOT deleted`.

## Research targets

- **Use The Index, Luke (B-tree chapters) — 45 min (deep).**
  **Done when:** you can explain the left-most prefix rule from the tree's shape.
- **Reading EXPLAIN — 25 min.**
  **Done when:** you can say what `rows=`, `loops=` and `Buffers: shared hit` mean.

## Measure ritual

**Numbers:** each query's time before and after its index, the index's size (`pg_relation_size`), and the insert rate of 100,000 rows with and without the indexes.

## The slow walk

1. Generate 1,000,000 notes (`INSERT … SELECT FROM generate_series`).
2. `EXPLAIN (ANALYZE, BUFFERS)` each query. Save the plans.
3. Add one index per query. Re-run. **Check:** at least 10× faster, and the plan says why.
4. Drop one index and re-add it as partial or covering; compare size and time.
5. Read `same_in` in the hub's `hub.cpp` and say which index type it is.

## Prove it — the three rooms

- **Interview:** "A query went from 50 ms to 5 s. What do you check?" The plan, the row estimates, whether the index is used, whether stats are stale.
- **Design review:** a peer indexes every column. Show the write cost.
- **Meetup:** "One index took my notes query from 800 ms to 2 ms, and I can draw why."

**Ties:** Day 3 of [Volume XI](vol-XI.html); the hub's `.hub-index/` ([VIII-M90](VIII-M90.html)); [VIII-M86](VIII-M86.html) (`same_in`).

---

# M102 — Transactions, Isolation and MVCC · all or nothing, and who sees what · (L)

> **Story.** As someone whose app has two devices writing at once, I want to know exactly what a database promises when two transactions overlap, so that I never ship a lost update.
>
> **Acceptance criteria.**
> - You can say what each letter of ACID promises and which part of the database keeps it.
> - You can reproduce a lost update and prevent it two ways.
> - You can explain MVCC and why Postgres needs VACUUM.

## Ground Floor — Two writers

*Read this before the Briefing. It assumes M99.*

**Look up:** `BEGIN`/`COMMIT`/`ROLLBACK`; isolation levels (Read Committed, Repeatable Read, Serializable); a lost update; `SELECT … FOR UPDATE`.

**Do:** open two `psql` sessions side by side. You will use both in every step.

## Briefing

**ACID:** **A**tomic (all of the transaction or none), **C**onsistent (constraints hold after it), **I**solated (overlapping transactions don't see each other's half-work), **D**urable (committed survives a crash: [M103](X-M103.html)).

**The lost update**, the bug every sync system meets:

```sql
-- session A                         -- session B
BEGIN;                               BEGIN;
SELECT body FROM note WHERE id='n1'; SELECT body FROM note WHERE id='n1';
UPDATE note SET body='A' WHERE id='n1';
COMMIT;                              UPDATE note SET body='B' WHERE id='n1';
                                     COMMIT;   -- A's change is gone
```

Two ways out: **pessimistic** (`SELECT … FOR UPDATE` locks the row) or **optimistic** (a version column: `UPDATE … WHERE id='n1' AND rev=7`; zero rows updated means someone else won, so re-read and retry). **The hub is optimistic**: `hub.json`'s `rev`, the reader's `base`, a 409 when they differ ([VIII-M87](VIII-M87.html)).

**MVCC.** Postgres never overwrites a row in place: an UPDATE writes a new **row version** and marks the old one dead *as of* that transaction. Readers see the version that was current when their snapshot began, so **readers never block writers**. Dead versions pile up until **VACUUM** reclaims them (bloat, Day 3 of Volume XI).

**Isolation levels** decide which anomalies are possible: Read Committed (Postgres default) allows non-repeatable reads; Repeatable Read gives one snapshot for the whole transaction; Serializable makes overlapping transactions behave as if one ran after the other, aborting one when they can't.

## The trap

1. **Read, decide in the app, write back** without a lock or a version. The lost update.
2. **Long transactions.** They hold back VACUUM for the whole database.
3. **"Serializable fixes everything."** It aborts transactions; your code must retry them.

## The feature

Reproduce the lost update with two sessions. Fix it with `FOR UPDATE`, then again with a `rev` column, as the hub does. Then write a transfer that moves a note from one document to another and updates both documents' counts, atomic, and prove a crash halfway (kill the session) leaves neither change.

## Decision map

1. **Optimistic or pessimistic.** *Forcing:* devices offline for hours can't hold a lock.
2. **Isolation level** for a report that sums 1,000,000 rows.
3. **Retry policy** for serialization failures.

## Research targets

- **Postgres docs, "Transaction Isolation" — 45 min (deep).**
  **Done when:** you can fill a table of levels × anomalies from memory.
- **MVCC and tuple visibility (xmin, xmax) — 25 min.**
  **Done when:** you can read `SELECT xmin, xmax, * FROM note` and explain each value.

## Measure ritual

**Numbers:** dead tuples after 100,000 updates (`pg_stat_user_tables.n_dead_tup`), table size before and after `VACUUM`, and before and after `VACUUM FULL`.

## The slow walk

1. Two sessions. Run the lost update. **Check:** A's change is gone.
2. Redo with `FOR UPDATE`. **Check:** B waits.
3. Add `rev` and redo optimistically. **Check:** B updates 0 rows.
4. Set `REPEATABLE READ` in one session and watch it not see the other's commits.
5. `SELECT xmin, xmax, ctid, * FROM note WHERE id='n1'` before and after an UPDATE.

## Prove it — the three rooms

- **Interview:** "Explain isolation levels." With the anomaly each prevents, and which one Postgres uses by default.
- **Design review:** a peer's sync reads a row, edits it in JavaScript and writes it back. Show the lost update.
- **Meetup:** "My notes app uses the same optimistic locking as an HTTP ETag: the server says 409 instead of losing your change."

**Ties:** the hub's `rev`/`base`/409 ([VIII-M87](VIII-M87.html)); Day 3 of [Volume XI](vol-XI.html) (bloat); [IX-M97](IX-M97.html).

---

# M103 — Durability: the WAL, Crashes and Backups · committed means committed · (L)

> **Story.** As the person who will be paged when the server dies, I want to know how a database survives a power cut and how I get yesterday's data back, so that "we lost it" never happens on my watch.
>
> **Acceptance criteria.**
> - You can explain write-ahead logging and why it makes commits fast *and* safe.
> - You can say RPO and RTO and give yours for a lab.
> - You can restore a dropped table to one minute before it was dropped.

## Ground Floor — fsync and the log

*Read this before the Briefing. It assumes M102.*

**Look up:** `fsync`; a write-ahead log; a checkpoint; logical vs physical backup; RPO and RTO.

**Do:** in the hub, read `keep_earlier` and the `/api/upload` route's temp-then-rename in `server-cpp/src/hub.cpp` ([VIII-M86](VIII-M86.html)). Write down what each protects against.

## Briefing

**The problem:** a commit must survive a crash, but writing every changed page to its place on disk is slow and random.

**The WAL:** first append a record of the change to a sequential log and `fsync` it; *then* the commit is durable. The pages are written later, at a **checkpoint**. After a crash, replay the log from the last checkpoint. One sequential write per commit instead of many random ones.

**The hub's versions of the same ideas:**

| Database | The hub |
|---|---|
| WAL record before data | temp file, then atomic rename (`sys::replace`) |
| never overwrite in place | `.hub-meta.jsonl` is append-only |
| point-in-time copies | `keep_earlier`: the version before each write, and one per day for 7 days |
| refuse to treat corruption as empty | `notes.json is damaged and was left as it is` |

**Backups:**

- **Logical** (`pg_dump`): SQL or a custom archive of the data. Portable, slow to restore, a snapshot at one moment.
- **Physical** (`pg_basebackup`, pgBackRest): the data files plus **archived WAL**. Restore the base, replay WAL to any moment: **point-in-time recovery** (`recovery_target_time`).
- **RPO** (how much you may lose) and **RTO** (how long recovery may take) decide which.

A backup you have not restored is a hope.

## The trap

1. **`fsync = off` "for speed".** Fast until the first power cut corrupts the cluster.
2. **Backing up the data directory with `cp` while it runs.** Inconsistent; use the tools.
3. **Never testing the restore.**

## The feature

Day 4 of [Volume XI](vol-XI.html), with the understanding behind it: nightly `pg_dump` on a timer; pgBackRest with WAL archiving; drop a table at a noted time; restore to one minute before; time it. Then one paragraph mapping each step to the hub's own protections in the table above.

## Decision map

1. **Logical or physical** for a 2 TB Banner-sized database.
2. **Where backups live.** Same disk · another machine · another site (the 3-2-1 rule).
3. **Retention.** *Forcing:* what does your RPO need, and what does storage cost?

## Research targets

- **Postgres docs, "Reliability and the Write-Ahead Log" — 45 min (deep).**
  **Done when:** you can say what `synchronous_commit = off` risks and what it doesn't.
- **pgBackRest quick start — 25 min.**
  **Done when:** you can name its stanza, repo and archive-push.

## Measure ritual

**Numbers:** commits per second with `synchronous_commit` on and off (`pgbench`), the size of a day's WAL under load, and the minutes a PITR restore takes.

## The slow walk

1. `SHOW wal_level; SHOW archive_mode;` and read what each means.
2. Set up WAL archiving and take a base backup.
3. Insert rows, note the time, `DROP TABLE note;`.
4. Restore with `recovery_target_time` one minute earlier. **Check:** the row count matches.
5. Kill the server with `kill -9` mid-load, restart, read the log's "redo" lines.

## Prove it — the three rooms

- **Interview:** "Someone dropped a table at 2:05 PM. Get it back." PITR from a base backup and archived WAL to 2:04.
- **Design review:** a peer's "backup" is a nightly `cp -r` of the data directory. Explain why it may not restore.
- **Meetup:** "My hub can't lose a note to a crash, for the same reason Postgres can't."

**Ties:** Day 4 of [Volume XI](vol-XI.html); [VIII-M86](VIII-M86.html), [VIII-M87](VIII-M87.html); the "key-value store with a write-ahead log" project in the companion.

---

# M104 — Queries That Scale · the planner, joins, statistics and window functions · (M)

> **Story.** As the DBA who gets "the report is slow", I want to read what the planner chose and why, so that I fix the cause and not the symptom.
>
> **Acceptance criteria.**
> - You can name the three join algorithms and when the planner picks each.
> - You can find the top queries by total time with `pg_stat_statements`.
> - You can write "latest value per key" with `DISTINCT ON` and with a window function.

## Ground Floor — How a query is run

*Read this before the Briefing. It assumes M101.*

**Look up:** query planner; cost; statistics and `ANALYZE`; nested loop, hash join, merge join; window functions (`OVER`, `PARTITION BY`, `row_number()`).

**Do:** `CREATE EXTENSION pg_stat_statements;` (and add it to `shared_preload_libraries`), restart, run your M101 queries ten times, and look at the view.

## Briefing

The planner estimates the cost of many plans from **statistics** (row counts, value distributions) and picks the cheapest. Wrong statistics, wrong plan. `ANALYZE` refreshes them.

**Joins:** **nested loop** (small outer side, indexed inner), **hash join** (build a hash table of the smaller side; big unsorted inputs), **merge join** (both sides sorted already). Seeing a nested loop over two large tables is a classic red flag.

**Last-writer-wins as SQL.** OSL's operation log, `ops(id, doc_id, field, value, author, lamport, ts)`, becomes its current state with one query:

```sql
SELECT DISTINCT ON (doc_id, field) doc_id, field, value
FROM ops
ORDER BY doc_id, field, lamport DESC, author DESC;   -- author breaks a tie, the same everywhere
```

or with a window function:

```sql
SELECT doc_id, field, value FROM (
  SELECT *, row_number() OVER (PARTITION BY doc_id, field ORDER BY lamport DESC, author DESC) AS rn
  FROM ops) x
WHERE rn = 1;
```

One index makes it fast: `(doc_id, field, lamport DESC, author DESC)`. This is the same rule the hub's details use, field by field, the later stamp winning (`.hub-meta.jsonl`).

## The trap

1. **`SELECT *` in a hot query.** Defeats covering indexes, ships unused columns.
2. **N+1 queries from the app.** One query per row in a loop; join instead.
3. **Stale statistics after a big load.** Run `ANALYZE`.

## The feature

A million-row `ops` table; the current-view query under 50 ms with one index you can explain; the top five queries from `pg_stat_statements` before and after.

## Decision map

1. **DISTINCT ON or window function** (Postgres-only vs portable to Oracle).
2. **A materialized view** of the current state · compute on read.
3. **Tie-break** in LWW: author id · device id · random. *Forcing:* every replica must pick the same winner.

## Research targets

- **Postgres docs, "Using EXPLAIN" — 25 min.**
  **Done when:** you can spot a misestimate in a plan.
- **Window functions — 25 min.**
  **Done when:** you can write a running total and a rank per group.

## Measure ritual

**Numbers:** the current-view query's time without and with the index; the plan's node types before and after.

## The slow walk

1. Generate the `ops` table (Day 3 of Volume XI).
2. Write both versions of the query. `EXPLAIN (ANALYZE, BUFFERS)` both.
3. Add the index. **Check:** under 50 ms.
4. Break the stats (`ALTER TABLE ops SET (autovacuum_enabled = false)`, load 1M more rows) and watch the estimate go wrong. `ANALYZE` and watch it come back.

## Prove it — the three rooms

- **Interview:** "A report was fast yesterday and takes ten minutes today." Plan, stats, data growth, locks, bloat, in that order.
- **Design review:** a peer loops over 10,000 notes calling the database for each document. Rewrite as one join.
- **Meetup:** "My sync's merge rule is one SQL query and one index."

**Ties:** Day 3 of [Volume XI](vol-XI.html); [IX-M97](IX-M97.html); the hub's `.hub-meta.jsonl` ([VIII-M87](VIII-M87.html)).

---

# M105 — Code in the Database · PL/pgSQL, PL/SQL, triggers and audit · (M)

> **Story.** As a DBA in a Banner shop, I want to write and read code that runs inside the database, so that I can maintain the procedures and audit triggers an enterprise ERP depends on.
>
> **Acceptance criteria.**
> - You can write a function, a procedure and a trigger in PL/pgSQL and in PL/SQL.
> - You can say when logic belongs in the database and when in the app.
> - You can build an audit trail that records old value, new value and who.

## Ground Floor — Procedural SQL

*Read this before the Briefing. It assumes M102.*

**Look up:** PL/pgSQL `DECLARE … BEGIN … END`; a trigger (`BEFORE`/`AFTER`, `FOR EACH ROW`, `OLD`, `NEW`); Oracle packages (spec and body); `BULK COLLECT` and `FORALL`.

**Do:** run Oracle Free in Docker (`gvenzl/oracle-free`) beside your Postgres and connect to both.

## Briefing

An **audit trigger**, the most common code in an enterprise database:

```sql
CREATE TABLE note_audit (at timestamptz DEFAULT now(), who text DEFAULT current_user,
                         id text, old_body text, new_body text);
CREATE FUNCTION note_audit_fn() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO note_audit(id, old_body, new_body) VALUES (OLD.id, OLD.body, NEW.body);
  RETURN NEW;
END $$;
CREATE TRIGGER note_audit_t AFTER UPDATE OF body ON note
  FOR EACH ROW EXECUTE FUNCTION note_audit_fn();
```

The Oracle version uses `:OLD` and `:NEW`, `USER`, and usually lives in a **package** with the procedures that write the table. Banner (Ellucian's ERP/SIS, Temple's) is Oracle with thousands of such packages.

**When in the database:** rules that must hold for every app (audit, integrity the schema can't say), bulk set operations. **When in the app:** anything with network calls, UI, or logic that changes weekly.

The hub's equivalent of an audit trail is `keep_earlier` plus the notes' stamps; the engine app's is the `revisions` store, written in the same IndexedDB transaction as the note ([IX-M97](IX-M97.html)).

## The trap

1. **Row-by-row loops** where one set-based statement would do (in Oracle, `BULK COLLECT`/`FORALL` when you must loop).
2. **Swallowing exceptions** (`WHEN OTHERS THEN NULL`).
3. **Triggers that call triggers** until nobody knows what an UPDATE does.

## The feature

`add_annotation` and `resolve_anchor` (a stub that finds a quote in a document's text) as a PL/pgSQL function and as an Oracle package, plus the audit trigger in both. List every difference you hit.

## Decision map

1. **Audit with triggers · the app · logical decoding** (change data capture).
2. **Procedures as the API** (the Banner way) · plain SQL from the app.

## Research targets

- **Oracle PL/SQL packages and exceptions — 45 min (deep).**
  **Done when:** you can write a named exception and handle it.
- **Ellucian Banner's architecture, at the level of "what a DBA there does" — 25 min.**
  **Done when:** you can name its database and two of its modules.

## Measure ritual

**Numbers:** time to insert 100,000 rows row-by-row in a loop vs one `INSERT … SELECT` vs `FORALL` in Oracle.

## The slow walk

1. Write the audit trigger in Postgres. Update a note twice. **Check:** two audit rows, right values.
2. Port it to Oracle. **Check:** `:OLD`/`:NEW`, the same result.
3. Write the package spec and body; call it from SQL*Plus.
4. Raise and handle a named exception; log it to a table.

## Prove it — the three rooms

- **Interview:** "Function versus procedure?" And when you'd put logic in the database at all.
- **Design review:** a peer's trigger sends an email. Move it out.
- **Meetup:** "I wrote the same audit trail in Postgres, Oracle, and my own app's storage, and compared them."

**Ties:** Day 5 of [Volume XI](vol-XI.html); [IX-M97](IX-M97.html) (revisions).

---

# M106 — Replication and Sync · one database, two places · (L)

> **Story.** As someone who has built sync between phones and a node, I want to see how databases replicate, so that I can talk about my sync and theirs in the same words.
>
> **Acceptance criteria.**
> - You can explain streaming replication, synchronous vs asynchronous, and failover.
> - You can say how database replication differs from offline-first sync.
> - You can say what a Lamport clock and a hybrid logical clock add over wall time.

## Ground Floor — Two copies

*Read this before the Briefing. It assumes M103 (the WAL).*

**Look up:** primary and replica; streaming replication; replication lag; split brain; fencing; a Lamport clock.

**Do:** read the "Stamps" paragraph of the hub's `server-cpp/API.md` and explain each part of `0001760000000000-0002-k3x9a1`.

## Briefing

**Database replication** ships the **WAL** from a primary to replicas, which replay it. One writer; replicas read-only and a little behind (**lag**). **Synchronous** waits for a replica to confirm before a commit returns (no loss on failover, slower); **asynchronous** doesn't (fast, may lose the last commits). **Failover** promotes a replica; **fencing** makes sure the old primary can't keep writing (split brain).

**Offline-first sync** (the hub, Marginalia, OSL) is different: **every device writes**, offline, for hours. There is no single order of writes, so you need:

- **a clock that orders writes without trusting wall time**: Lamport (a counter that jumps past any it sees) or a **hybrid logical clock** (the hub's: wall time, a counter, the device id);
- **a merge rule**: last-writer-wins per record or per field, with **tombstones** for deletes ([IX-M97](IX-M97.html)); or a CRDT (the hub's Writings, `hub/js/weave.js`);
- **idempotent operations**: sending the same operation twice changes nothing (an operation id, kept);
- **acknowledgments**: the device keeps an operation in its outbox until the node confirms it (the hub's `flush`, [VIII-M86](VIII-M86.html)).

| | Streaming replication | Offline-first sync |
|---|---|---|
| writers | one | every device |
| unit shipped | WAL records (pages) | operations (meaning) |
| order | the primary's log | clocks + a merge rule |
| conflict | impossible by design | expected, resolved by rule |

## The trap

1. **Calling sync "replication"** in an interview without saying who may write.
2. **Asynchronous replication with "no data loss" promised.**
3. **Promoting a replica without fencing the old primary.**

## The feature

Day 6 of [Volume XI](vol-XI.html) (a Postgres streaming replica, lag measured, a promotion with fencing), then a one-page comparison of it with your OSL or hub sync using the table above, filled in with your own system's names.

## Decision map

1. **Sync or async replication** for a student information system.
2. **LWW per record · per field · CRDT** for notes. *Forcing:* two people editing one note's text.
3. **Clock.** Wall · Lamport · HLC.

## Research targets

- **"Designing Data-Intensive Applications", chapter 5 (Replication) — 45 min (deep).**
  **Done when:** you can explain leader-based, multi-leader and leaderless replication.
- **Hybrid logical clocks (the paper's introduction) — 25 min.**
  **Done when:** you can say why the hub's stamps sort as text.

## Measure ritual

**Numbers:** replica lag under `pgbench` load, the commits lost on an async failover you force, and the same 1,000 offline edits arriving twice at your sync (the count must stay 1,000).

## The slow walk

1. Set up a streaming replica. Write on the primary; read on the replica.
2. Load with `pgbench`; read `pg_stat_replication` for lag.
3. Promote the replica; try to write on the old primary. **Check:** refused (fenced).
4. Fill the comparison table for your own sync.

## Prove it — the three rooms

- **Interview:** "Synchronous versus asynchronous replication. What happens to in-flight writes during failover?"
- **Design review:** a peer's offline sync uses `Date.now()` to decide who wins. Show the phone with the wrong clock.
- **Meetup:** "My notes sync between devices with the same kind of clock distributed databases use."

**Ties:** Day 6 of [Volume XI](vol-XI.html); [VIII-M87](VIII-M87.html), [IX-M97](IX-M97.html); OSL's sync (the companion, "What is built").
