# Upgrading OnTrack from 11.0.x to 11.1.x

## 11.1.x changelog

**In-app notifications**: Comments, task updates and deadlines in one place\
**Email digests**: Weekly summaries, feedback and portfolio updates in one email\
**Live updates**: New comments, task statuses and unread counts without a reload\
**Submission opening dates**: A start date for each task and early access by request\
**Bulk extensions**: Extra time for multiple students in one action\
**File previews**: DOCX files and Jupyter notebooks in the browser\
**Institution statistics**: Submission trends, background jobs and storage usage

## Before the upgrade

**Plan for downtime and a database migration.** Use the
[11.1.x production template](https://github.com/doubtfire-lms/doubtfire-deploy/tree/11.1.x/production)
and keep your site's `.local` overrides.

- **Teaching periods.** Set the last teaching date to the last day of classes.
  Weekly summaries, task reminders, feedback warnings and discussion timeouts
  stop then. The default is the end of the teaching period.
- **Environment files.** Refresh `api/.env.production` and
  [`web/caddy.env`](https://github.com/doubtfire-lms/doubtfire-deploy/blob/11.1.x/production/web/caddy.env).
  [Review the settings](#environment-settings-to-review) before you deploy.
- **Caddy.** Copy the [11.1.x Caddyfile](https://github.com/doubtfire-lms/doubtfire-deploy/blob/11.1.x/production/web/Caddyfile)
  unchanged. It's a drop-in replacement that forwards `/cable` to the API.
  Keep the [domain, TLS paths and other Caddy settings](#caddy) in
  `web/caddy.env.local` and the certificate mounts in `docker-compose.yml`.
- **Live updates are on by default.** Use the updated
  [`api/database.yml`](https://github.com/doubtfire-lms/doubtfire-deploy/blob/11.1.x/production/api/database.yml)
  and check that the API and Sidekiq share Redis. To opt out, set
  `ONTRACK_CABLE_LIVE_UPDATES=false` in `api/.env.production.local`.
- **Email digests are off by default.** To enable them, set these values in
  `api/.env.production.local` using your own sender address. In-app
  notifications work without email.

  ```dotenv
  ONTRACK_NOTIFICATION_EMAILS_FROM=notifications@example.com
  DF_MAIL_PERFORM_DELIVERIES=yes
  ```

- **Custom pdfgen crontab.** Remove `send_weekly_emails.sh` to avoid duplicate
  summaries. The 11.1.x crontab already disables it.

## Upgrade

### 1. Update the image tags in `.env`

Set all six OnTrack image tags to `prod-11.1`. Leave `LTI_IMAGE` unchanged.

```diff
-WEB_IMAGE=lmsdoubtfire/doubtfire-web:prod-11.0
-API_IMAGE=lmsdoubtfire/appserver:prod-11.0
+WEB_IMAGE=lmsdoubtfire/doubtfire-web:prod-11.1
+API_IMAGE=lmsdoubtfire/appserver:prod-11.1

-API_IMAGE_GREEN=lmsdoubtfire/appserver:prod-11.0
-JPLAG_IMAGE=lmsdoubtfire/doubtfire-jplag:prod-11.0
-TEXLIVE_IMAGE=lmsdoubtfire/formatif-latex:prod-11.0
-GOTENBERG_IMAGE=lmsdoubtfire/doubtfire-gotenberg:prod-11.0
+API_IMAGE_GREEN=lmsdoubtfire/appserver:prod-11.1
+JPLAG_IMAGE=lmsdoubtfire/doubtfire-jplag:prod-11.1
+TEXLIVE_IMAGE=lmsdoubtfire/formatif-latex:prod-11.1
+GOTENBERG_IMAGE=lmsdoubtfire/doubtfire-gotenberg:prod-11.1

LTI_IMAGE=b0ink/ontrack-lti:prod-3.0
```

**Check the web and both API tags.** The 11.1.x template still lists
`prod-11.0` for these three images.

### 2. Restrict student work access and update `docker-compose.yml`

> [!WARNING]
> **Remove the `student_work` mount from `jplag`, `texlive` and `texlive-pdfgen`.**
> Even a read-only mount exposes unrelated student submissions. Remove any
> equivalent host directory mounts too. These containers only need their
> temporary working directories.

Keep the `student_work` volume, its mounts on both API services, `sidekiq`
and `pdfgen`, and the read-only mount on `proxy`. The diffs show only the
changed sections of the [11.1.x template](https://github.com/doubtfire-lms/doubtfire-deploy/blob/11.1.x/production/docker-compose.yml).

<details>
<summary><strong>JPlag</strong> — remove the <code>student_work</code> mount and share <code>./tmp/jplag</code> with <code>pdfgen</code></summary>

Replace `jplag_tmp` on both services. They share the same host directory
for input files and reports, mounted at different paths inside each container.

```diff
 services:
   jplag:
     volumes:
-      - student_work:/student-work
-      - jplag_tmp:/tmp/jplag
+      - ./tmp/jplag:/tmp/jplag

   pdfgen:
     volumes:
-      - jplag_tmp:/doubtfire/tmp/jplag
+      - ./tmp/jplag:/doubtfire/tmp/jplag
```

</details>

<details>
<summary><strong>TeX Live</strong> — remove the <code>student_work</code> mount from both containers</summary>

Sidekiq and `pdfgen` place the files each job needs in separate temporary
directories. Keep those mounts.

```diff
 services:
   texlive:
     volumes:
-      - student_work:/student-work
       - ./api/tmp/latex-sidekiq:/workdir/texlive-latex

   texlive-pdfgen:
     volumes:
-      - student_work:/student-work
       - ./api/tmp/latex-pdfgen:/workdir/texlive-latex
```

</details>

<details>
<summary><strong>Word conversion</strong> — add the Gotenberg mount to <code>pdfgen</code></summary>

Use the same host directory as the API and Sidekiq.

```diff
 services:
   pdfgen:
     volumes:
+      - ./api/tmp/gotenberg:/doubtfire/tmp/gotenberg
```

</details>

<details>
<summary><strong>Mail archive (debugging only)</strong> — mount the mail directory on both API containers, <code>pdfgen</code> and <code>sidekiq</code></summary>

Leave archiving off unless you're debugging email delivery. To save copies
of sent emails, set
`ONTRACK_MAIL_ARCHIVE_DIR=/doubtfire/tmp/mails` in `api/.env.production.local`.
Clear it when you're done. Archived messages can contain student data.

```diff
 services:
   apiserver:
     volumes:
+      - ./api/tmp/mails:/doubtfire/tmp/mails

   apiserver-green:
     volumes:
+      - ./api/tmp/mails:/doubtfire/tmp/mails

   pdfgen:
     volumes:
+      - ./api/tmp/mails:/doubtfire/tmp/mails

   sidekiq:
     volumes:
+      - ./api/tmp/mails:/doubtfire/tmp/mails
```

</details>

<details>
<summary><strong>Puma workers (debugging only)</strong> — pass <code>WEB_CONCURRENCY</code> to both API containers</summary>

You can skip worker tuning for this upgrade. `WEB_CONCURRENCY` changes the
number of Puma workers. The default of `0` runs Puma in a single process.
For logging alone, use [`PUMA_STATS_INTERVAL`](#optional-debugging).

If you use the 11.1.x Compose file, move any existing `WEB_CONCURRENCY`
override from `api/.env.production.local` to the Compose `.env` file.

```diff
 services:
   apiserver:
     environment:
       - GOTENBERG_IMAGE=${GOTENBERG_IMAGE}
+      - WEB_CONCURRENCY=${WEB_CONCURRENCY:-0}

   apiserver-green:
     environment:
       - GOTENBERG_IMAGE=${GOTENBERG_IMAGE}
+      - WEB_CONCURRENCY=${WEB_CONCURRENCY:-0}
```

</details>

### 3. Pull the images and migrate

From the production directory, pull the new images.

```bash
docker compose pull
```

Let active jobs finish, stop the 11.0.x stack and **back up the database**.
Then run the migration.

```bash
docker compose run --rm apiserver bundle exec rails db:migrate
```

### 4. Backfill user timezones (optional)

By default, OnTrack schedules each user's notification digest for
**Monday at 7:00 am in their local timezone**. OnTrack learns their browser
timezone on their first visit after the upgrade. Until then, it uses the
server's `TZ` or Rails' default timezone.

- **Run the backfill** if your campuses span timezones. It uses each user's
  campus timezone where available, so their first digest is scheduled for
  7:00 am local time even if they haven't signed in since the upgrade.
- **Skip it** if the server timezone suits everyone.

<details>
<summary>Backfill timezones for users across multiple campuses</summary>

Check campus timezones in **Institution settings**, then open a Rails console.

```bash
docker compose run --rm apiserver bundle exec rails console
```

Set `default_timezone` to your institution's
[IANA timezone](https://en.wikipedia.org/wiki/List_of_tz_database_time_zones)
before running the script. It skips users who already have a timezone and
uses the most recent enrolment with a campus timezone when available.

```ruby
# Used when a user has no unit with a campus timezone. Change this to suit your institution.
default_timezone = 'Australia/Melbourne'

raise "Unknown timezone #{default_timezone}" if ActiveSupport::TimeZone[default_timezone].nil?

count = 0
User.where(timezone: nil).find_each do |user|
  campus_timezone = user.projects
                        .joins(:campus)
                        .where.not(campuses: { timezone: [nil, ''] })
                        .order(created_at: :desc, id: :desc)
                        .pick('campuses.timezone')
  # Campuses may use Rails names such as "Melbourne", while browsers report IANA names.
  timezone = ActiveSupport::TimeZone[campus_timezone.to_s]&.tzinfo&.name || default_timezone

  # Skips validation so accounts with names 11.x rejects still get a timezone.
  user.update_attribute(:timezone, timezone)
  count += 1
end
puts "Set the timezone for #{count} users"
```

</details>

### 5. Start and check

```bash
docker compose up -d
```

- **Students and tutors.** Check that both roles can open **Notifications**
  and **Notification settings** from the header.
- **Live updates, if enabled.** Check the WebSocket connection to `/cable`.
  Change a task status in a second session and confirm the first session
  shows the new status and unread count without a reload.

## Environment settings to review

Use `api/.env.production.local` for API settings and `web/caddy.env.local`
for Caddy. The tables show the 11.1.x template defaults or, where omitted,
the [API defaults](https://github.com/doubtfire-lms/doubtfire-api/blob/11.1.x/README.md#environment-variables).

### Caddy

Override `web/caddy.env` in `web/caddy.env.local`. Leave `ONTRACK_TLS` unset
if the `proxy` service uses the standard certificate mounts.

| Variable               | Purpose                                                           | Default                                  |
| ---------------------- | ----------------------------------------------------------------- | ---------------------------------------- |
| `ONTRACK_SITE_ADDRESS` | Public domain without `https://`.                                 | `example.com`                            |
| `ONTRACK_TLS`          | Certificate and key paths in the container, separated by a space. | `/etc/caddy/cert.crt /etc/caddy/key.key` |

### Notification digests and mail

| Variable                           | Status   | Purpose                                                        | Default               |
| ---------------------------------- | -------- | -------------------------------------------------------------- | --------------------- |
| `ONTRACK_NOTIFICATION_EMAILS_FROM` | New      | Sender address. Leave blank to disable digests.                | Unset                 |
| `ONTRACK_EMAIL_ASSET_HOST`         | New      | Base URL for digest images, e.g. `https://assets.example.com`. | `DF_INSTITUTION_HOST` |
| `DF_MAIL_PERFORM_DELIVERIES`       | Existing | Set to `yes` to send mail.                                     | `no`                  |
| `TZ`                               | Existing | Fallback timezone for digests. Set in the Compose `.env` file. | `Australia/Melbourne` |

Set the same `TZ` in `api/.env.production.local` so Sidekiq uses the same
timezone as the API when scheduling digests.

### Live updates (Action Cable) and API workers

| Variable                     | Status         | Purpose                                                                    | Default                        |
| ---------------------------- | -------------- | -------------------------------------------------------------------------- | ------------------------------ |
| `ONTRACK_CABLE_LIVE_UPDATES` | New            | Enable `/cable`. The API disables it if unset.                             | `true`                         |
| `DF_REDIS_SIDEKIQ_URL`       | Existing       | Shared Redis URL for the API and Sidekiq.                                  | `redis://redis-sidekiq:6379/0` |
| `RAILS_MAX_THREADS`          | Existing       | Puma threads per process. Allow four extra database connections for Cable. | `5`                            |
| `WEB_CONCURRENCY`            | New in Compose | Puma workers per API container. `0` uses a single process.                 | `0`                            |

- **Live updates off.** The web app polls for unread counts while the tab is visible.
- **Worker count.** Compose sets `WEB_CONCURRENCY` for `apiserver` and
  `apiserver-green`. Each worker has its own database connection pool.

### Optional login throttling

| Variable                           | Status | Purpose                                        | Default |
| ---------------------------------- | ------ | ---------------------------------------------- | ------- |
| `ONTRACK_AUTH_RATE_LIMIT_ENABLED`  | New    | Enable per-IP throttling for `POST /api/auth`. | `false` |
| `ONTRACK_AUTH_RATE_LIMIT`          | New    | Maximum requests per IP in a window.           | `5`     |
| `ONTRACK_AUTH_RATE_PERIOD_SECONDS` | New    | Length of the throttling window in seconds.    | `20`    |

### Submissions and administration

| Variable                      | Status   | Purpose                                             | Default    |
| ----------------------------- | -------- | --------------------------------------------------- | ---------- |
| `DF_MAX_FILE_SIZE`            | Existing | Upload limit in bytes, now shown before submission. | `10000000` |
| `DISK_SPACE_ENDPOINT_ENABLED` | Existing | Show storage usage in institution statistics.       | `true`     |

### Optional debugging

These settings are new in 11.1.x and disabled by default.

| Variable                   | Set in                      | Purpose                                                                    | Default |
| -------------------------- | --------------------------- | -------------------------------------------------------------------------- | ------- |
| `PUMA_STATS_INTERVAL`      | `api/.env.production.local` | Seconds between Puma thread and backlog log entries. `0` disables logging. | `0`     |
| `CADDY_ACCESS_LOG`         | `web/caddy.env.local`       | Write filtered request logs to `tmp/caddy/ontrack-access.log` on the host. | `false` |
| `ONTRACK_MAIL_ARCHIVE_DIR` | `api/.env.production.local` | Save copies of sent emails. These can contain student data.                | Unset   |

#### Direct Sentry forwarding

Rails forwards browser reports by default. For direct forwarding, set all
four values in `web/caddy.env.local` using the API's `SENTRY_DSN`.
**Caddy drops reports if the API health check fails** in this mode.

| Variable                         | Purpose                                                       | Default |
| -------------------------------- | ------------------------------------------------------------- | ------- |
| `CADDY_FORWARD_DIRECT_TO_SENTRY` | Set to `true` to forward browser reports directly from Caddy. | `false` |
| `SENTRY_INGEST_HOST`             | Ingest hostname without the scheme or path.                   | Unset   |
| `SENTRY_PROJECT_ID`              | Project ID after the final `/` in the DSN.                    | Unset   |
| `SENTRY_PUBLIC_KEY`              | Public key before the `@` in the DSN.                         | Unset   |

## What changes for users

### Notifications and email

- **Notifications** in the header include comments, task dates and statuses,
  discussion deadlines, moderation notes, portfolios, communication emails
  and Overseer or PDF failures.
- **Notification settings** replace the three profile checkboxes. The
  migration preserves email opt-outs. Users can choose alerts per unit and
  turn off **Set timezone automatically** to select their own timezone.
- **Digests** default to Monday at 7:00 am in the user's timezone. Users can
  choose hourly, daily, weekly or off. Discussion deadlines and PDF failures
  still trigger immediate emails.
- **Weekly summaries** appear in the next digest and stop after the unit's
  last teaching date.
- **Live updates** refresh comments, task statuses, submission progress and
  unread counts. Staff can see who is viewing or typing on a task.

### Teaching and administration

- **Submissions.** Convenors can set opening dates. Students can request
  early access, and staff can grant extensions in bulk.
- **Unit planning.** Staff can import and export tutorial streams by CSV
  and see teaching period breaks in the task planner.
- **File previews.** Users can preview DOCX files and Jupyter notebooks.
  Python notebooks can be converted for JPlag checks.
- **Staff access.** Administrators can grant read-only access to all units.
- **Institution statistics.** View submission activity, background jobs and
  a tutorial timetable. Storage details appear after the first daily scan
  when `DISK_SPACE_ENDPOINT_ENABLED=true`.

## Scheduled jobs

Sidekiq runs these jobs from
[`schedule.yml`](https://github.com/doubtfire-lms/doubtfire-api/blob/11.1.x/config/schedule.yml).
No new crontab entries are needed.

| Schedule (server time) | Job                                   | Action                                       |
| ---------------------- | ------------------------------------- | -------------------------------------------- |
| Every 5 minutes        | `PollNotificationDigestsJob`          | Queue digests that are due.                  |
| Hourly                 | `NotifyTaskDeadlinesJob`              | Send task date reminders.                    |
| Hourly                 | `NotifyFeedbackWarningsJob`           | Send feedback warnings.                      |
| Daily at 2am           | `PruneNotificationsJob`               | Remove notifications read over 90 days ago.  |
| Daily at 2am           | `CalculateStudentWorkUsageJob`        | Scan student work storage.                   |
| Monday at 3am          | `CreateWeeklySummaryNotificationsJob` | Create weekly summaries for the next digest. |

**First run.** The two hourly jobs record their start time. They only send
alerts for deadlines and warnings that arise after that point, so students
and tutors receive no backlog.
