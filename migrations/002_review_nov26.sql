-- November 26 product review: names, institutions & verification, structured bulletin locations,
-- film country/runtime, credit approval, notifications and direct messages.

-- ---------- Institutions ----------
CREATE TABLE institutions (
  id       SERIAL PRIMARY KEY,
  name     TEXT NOT NULL,
  city     TEXT NOT NULL DEFAULT '',
  country  TEXT NOT NULL DEFAULT ''
);
CREATE UNIQUE INDEX institutions_name_key ON institutions (lower(name));

INSERT INTO institutions (name, city, country) VALUES
  ('Sapir College – School of Audio & Visual Arts', 'Sderot', 'Israel'),
  ('Sam Spiegel Film & Television School', 'Jerusalem', 'Israel'),
  ('Tel Aviv University – Steve Tisch School of Film and Television', 'Tel Aviv', 'Israel'),
  ('Minshar for Art', 'Tel Aviv', 'Israel'),
  ('Bezalel Academy of Arts and Design', 'Jerusalem', 'Israel'),
  ('FAMU – Film and TV School of the Academy of Performing Arts', 'Prague', 'Czechia'),
  ('NYU Tisch School of the Arts', 'New York', 'United States'),
  ('University of Arkansas at Little Rock', 'Little Rock', 'United States'),
  ('AFDA – The School for the Creative Economy', 'Johannesburg', 'South Africa'),
  ('La Fémis', 'Paris', 'France'),
  ('Łódź Film School', 'Łódź', 'Poland'),
  ('National Film and Television School', 'Beaconsfield', 'United Kingdom'),
  ('Centro de Capacitación Cinematográfica', 'Mexico City', 'Mexico'),
  ('EICTV – International School of Film and TV', 'San Antonio de los Baños', 'Cuba'),
  ('Film and Television Institute of India', 'Pune', 'India'),
  ('Beijing Film Academy', 'Beijing', 'China'),
  ('Australian Film Television and Radio School', 'Sydney', 'Australia'),
  ('Harbour Film School', 'Haifa', 'Israel');

-- ---------- Users ----------
ALTER TABLE users
  ADD COLUMN first_name TEXT NOT NULL DEFAULT '',
  ADD COLUMN last_name TEXT NOT NULL DEFAULT '',
  ADD COLUMN institution_id INTEGER REFERENCES institutions(id) ON DELETE SET NULL,
  ADD COLUMN affiliation TEXT CHECK (affiliation IN ('student', 'alumni', 'faculty')),
  ADD COLUMN craft_other TEXT NOT NULL DEFAULT '',
  -- Set by an admin once proof of the affiliation has been checked.
  ADD COLUMN affiliation_verified_at TIMESTAMPTZ;

-- Best-effort split of existing names; members can correct them in settings.
UPDATE users SET
  first_name = split_part(display_name, ' ', 1),
  last_name = CASE WHEN position(' ' IN display_name) > 0 THEN substr(display_name, position(' ' IN display_name) + 1) ELSE '' END;

UPDATE users u SET institution_id = i.id FROM institutions i WHERE u.school <> '' AND lower(i.name) = lower(u.school);

CREATE TABLE verification_requests (
  id                  SERIAL PRIMARY KEY,
  user_id             INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  institution_name    TEXT NOT NULL,
  affiliation         TEXT NOT NULL CHECK (affiliation IN ('student', 'alumni', 'faculty')),
  institutional_email TEXT NOT NULL DEFAULT '',
  evidence_url        TEXT NOT NULL DEFAULT '',
  note                TEXT NOT NULL DEFAULT '',
  status              TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  reviewed_by         INTEGER REFERENCES users(id) ON DELETE SET NULL,
  reviewed_at         TIMESTAMPTZ,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX verification_requests_pending ON verification_requests (status, created_at);

-- ---------- Bulletin board: structured location ----------
ALTER TABLE board_posts
  ADD COLUMN country TEXT NOT NULL DEFAULT '',
  ADD COLUMN city TEXT NOT NULL DEFAULT '',
  ADD COLUMN is_remote BOOLEAN NOT NULL DEFAULT false;
UPDATE board_posts SET is_remote = true WHERE location ILIKE '%remote%' OR location ILIKE '%from home%';
UPDATE board_posts SET city = location WHERE NOT is_remote;
ALTER TABLE board_posts DROP COLUMN location;
CREATE INDEX board_posts_place ON board_posts (country, city);

-- ---------- Films ----------
ALTER TABLE films
  ADD COLUMN country TEXT NOT NULL DEFAULT '',
  ADD COLUMN runtime_seconds INTEGER CHECK (runtime_seconds > 0);
UPDATE films SET runtime_seconds = runtime_min * 60 WHERE runtime_min IS NOT NULL;
ALTER TABLE films DROP COLUMN runtime_min;

-- ---------- Credits: approval workflow ----------
-- `status` is free text on purpose (see CREDIT_STATUS in src/constants.js), so future policies —
-- invite links, claiming a credit on sign-up, stricter rules — can add states without a migration.
ALTER TABLE credits
  ADD COLUMN status TEXT NOT NULL DEFAULT 'unregistered',
  ADD COLUMN custom_role TEXT NOT NULL DEFAULT '',
  ADD COLUMN added_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  ADD COLUMN responded_at TIMESTAMPTZ,
  ADD COLUMN created_at TIMESTAMPTZ NOT NULL DEFAULT now();
UPDATE credits SET status = 'confirmed' WHERE user_id IS NOT NULL;
CREATE INDEX credits_pending ON credits (user_id) WHERE status = 'pending';

-- ---------- Notifications ----------
CREATE TABLE notifications (
  id           SERIAL PRIMARY KEY,
  user_id      INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind         TEXT NOT NULL,              -- 'credit_request', 'credit_response', 'verification_result'
  actor_id     INTEGER REFERENCES users(id) ON DELETE SET NULL,
  subject_type TEXT NOT NULL DEFAULT '',   -- 'credit', 'verification_request', …
  subject_id   INTEGER,
  message      TEXT NOT NULL DEFAULT '',
  read_at      TIMESTAMPTZ,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX notifications_user ON notifications (user_id, created_at DESC);

-- ---------- Direct messages ----------
-- One conversation per pair of members; user_a is always the lower id.
CREATE TABLE conversations (
  id               SERIAL PRIMARY KEY,
  user_a           INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  user_b           INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  a_last_read_at   TIMESTAMPTZ NOT NULL DEFAULT '-infinity',  -- never read yet
  b_last_read_at   TIMESTAMPTZ NOT NULL DEFAULT '-infinity',
  last_message_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (user_a < user_b),
  UNIQUE (user_a, user_b)
);
CREATE INDEX conversations_b ON conversations (user_b);

CREATE TABLE messages (
  id               SERIAL PRIMARY KEY,
  conversation_id  INTEGER NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  sender_id        INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  body             TEXT NOT NULL,
  -- Optional thing the message is about: a bulletin ('post') or a film ('film').
  context_type     TEXT CHECK (context_type IN ('post', 'film')),
  context_id       INTEGER,
  hidden_at        TIMESTAMPTZ,              -- removed by a moderator after a report
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX messages_conversation ON messages (conversation_id, id);

-- Messages can be reported too.
ALTER TABLE reports DROP CONSTRAINT reports_target_type_check;
ALTER TABLE reports ADD CONSTRAINT reports_target_type_check
  CHECK (target_type IN ('user', 'film', 'recommendation', 'post', 'photo', 'message'));
