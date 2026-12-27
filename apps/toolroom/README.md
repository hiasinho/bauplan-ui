# Toolroom

A greenfield Rails reference app for BauplanUI: the front desk of the fictional Northbank Tool Library. Staff lend tools, take them back and track repairs. All demo data is invented. This is a local development demo.

## Setup

You need Ruby with Bundler (Rails 8.1 requires Ruby 3.2 or newer; use Ruby 4 for the checked-in bundle). The app loads BauplanUI from the repository root (`path: "../.."`), so keep the whole clone.

From the repository root:

```sh
cd apps/toolroom
bin/setup
bin/rails server
```

`bin/setup` installs gems, builds the assets, migrates `storage/development.sqlite3` and seeds it. It prompts for a demo password of at least 10 characters; without a terminal, set `TOOLROOM_PASSWORD`. It stops if `DATABASE_URL` is set or `RAILS_ENV` is not `development`.

Open http://localhost:3000. Both accounts use your password:

| Email | Role |
| --- | --- |
| `desk@northbank.example` | Desk staff |
| `manager@northbank.example` | Manager |

Dates follow `Europe/London` unless `TOOLROOM_TIME_ZONE` is set. Seed dates are relative to the day you seed.

Seeding does nothing if records exist, including when you enter a different password. To start over, stop the server and run the following. **It erases the local demo data.**

```sh
TOOLROOM_PASSWORD='choose-a-local-password' bin/rails db:reset
```

## Roles

| Task | Desk staff | Manager |
| --- | --- | --- |
| Check tools out and in, including reporting damage | Yes | Yes |
| Add and edit members | Yes | Yes |
| Browse tools and repairs | Yes | Yes |
| Suspend or reactivate a member | No | Yes |
| Add, edit or retire a tool | No | Yes |
| Open a repair directly, or complete one | No | Yes |

A tool can have one open loan or one open repair. Tools on loan, in repair or retired cannot be lent. Suspended members cannot borrow. A borrowed tool cannot be retired, and a member with a loan cannot be suspended.

## Trial job

On freshly seeded data, Elif Karaca brings back the hammer drill, `DRL-02`, damaged.

1. Sign in as desk staff. In **Find a loan to return**, enter `DRL-02`, select **Find loan**, then follow **Return DRL-02**.
2. Tick **Needs repair**, describe the fault and submit. The loan closes and a repair opens together.
3. Sign out and sign in as the manager. Under **Repairs**, open the `DRL-02` repair, enter a resolution and complete it.
4. Under **Tools**, open `DRL-02`. It is available again, with the loan and repair in its history. Check it out to another member.

## Changing the brief

The desk originally counted tools due today but had no way to list just those loans. **Due today** now opens `/loans?view=today`. The desk count and the list share `Loan.due_today`. Search keeps the selected view and pagination. A return removes the loan from both. Tomorrow it belongs under Overdue if it is still out.

## Architecture

Rails 8.1 and SQLite, server-rendered, with Turbo Drive. Pages are BauplanUI node trees built in Ruby.

| Path | Contents |
| --- | --- |
| `config/routes.rb` | Session, members, tools, loans and repairs |
| `app/controllers` | Sign-in, role checks, queries and permitted parameters |
| `app/models` | Lending and repair rules, transactions |
| `db/migrate` | Constraints, including one open loan and one open repair per tool |
| `app/helpers` | Page shell (`desk_page`), shared badges, screen trees |
| `app/views` | ERB that assembles each page from node trees |
| `bin/assets` | Theme, and copies of the BauplanUI and Turbo assets in `public/assets` |
| `public/theme.js` | Follows the system light or dark setting |
| `db/seeds.rb` | Demo history, replayed through the model methods |

The models enforce availability rules, so hiding a button is not the safeguard. Manager-only controller actions use `require_manager`; member suspension is filtered in `MembersController#member_params`.

## Changing screens

Read [the node protocol](../../AGENT.md) and [the application playbook](../../docs/APPLICATIONS.md) first. Look up only the components you need:

```sh
bundle exec bauplan-ui list --details
bundle exec bauplan-ui contract table --compact
bundle exec bauplan-ui example table
```

- Find the screen in `app/views/<resource>`, then its builders in `app/helpers/<resource>_helper.rb`. Some screens build their tree directly in the view.
- Wrap signed-in pages in `desk_page`; navigation lives there too. Reuse `register_filters` for list searches, `return_link` for row actions and `problems` for linked validation errors. Sign-in has its own page tree.
- Each controller sees `ApplicationHelper` and its own helper only (`include_all_helpers` is off).
- For model editors, see `members/_form.html.erb`: a `desk_page` block wraps `bauplan_ui_form` and Rails binds each `attribute:`. Command forms use `{ui: :form}` trees with explicit names and values. Add every new field to the controller's permitted parameters and keep typed values after a rejected submit.
- Change the theme in `bin/assets`, not in `public/assets`. Run `bin/assets` again after changing it or the library's CSS or JavaScript. Restart the server after changing library Ruby or catalog files.

## Verification

Model and integration tests, from `apps/toolroom`:

```sh
bin/rails test
```

The browser check needs Node (repository CI uses 24) and Google Chrome. Install the repository's Node dependencies once, then run it:

```sh
(cd ../.. && npm ci)
bin/browser
```

It starts its own loopback server with a temporary seeded database and a random password; your development data and running server are not used. It does rebuild `public/assets`. It covers the lending loop (including keyboard use, a phone viewport and no JavaScript), permissions, link checks and an accessibility and layout audit.

Chrome is expected at `/usr/bin/google-chrome`; set `CHROME` to use another executable. For the other engines:

```sh
(cd ../.. && npx playwright-core install --with-deps firefox webkit)
ENGINE=firefox bin/browser
ENGINE=webkit bin/browser
```

Screenshots are written to `build/toolroom/<engine>/` at the repository root. **Look at them after any UI change**: desktop and phone, light and dark, long text, open navigation and focus. Automated checks do not judge whether a screen is clear, and they are no substitute for screen-reader testing.

## Limitations

- Local demo only, not set up or reviewed for real member data.
- Operator accounts come from the seeds. There is no account management, password change or reset, or sign-in rate limiting.
- No reservations, renewals or due-date edits, and no reminders or messages.
- Loans and repairs cannot be edited after saving, other than returning or completing them.
- Tools and members cannot be deleted. Retire a tool or suspend a member instead.
- Only the loan list is paginated.
- Concurrency rules assume SQLite's single writer; another database needs its own review.
