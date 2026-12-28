# Rails applications built with BauplanUI

Four independent, local Rails 8.1 applications. Each has its own Gemfile, SQLite database, sample data, theme and browser checks. They use the library in this checkout. None is bundled in the gem or the offline studio.

| Application | Try this | Where to look |
| --- | --- | --- |
| [Matinee](matinee/) | Pick seats at a neighborhood cinema. Reserve the same seat from a second browser before confirming. | [Seat map](matinee/config/initializers/ui.rb) and [booking tests](matinee/test/integration/booking_test.rb) |
| [Folio](folio/) | Price a print order, review it, go back to change quantities, then send it for a manager’s decision. | [Worksheet](folio/app/models/worksheet.rb) and [project components](folio/config/initializers/ui.rb) |
| [Relay](relay/) | Cover a radio shift, inspect an overlapping assignment and pass the shift to another presenter. | [Cover exchange](relay/app/services/cover_exchange.rb) and [browser checks](relay/bin/browser) |
| [Toolroom](toolroom/) | Check out and return tools, record damage and manage repairs. | [Lending desk](toolroom/README.md) |

## Run a demo

Use Ruby 4 and Bundler. From the repository root, choose one of the first three apps:

```sh
cd apps/matinee
bundle install
bin/setup
bin/rails server -b 127.0.0.1 -p 3791
```

Open [localhost:3791](http://127.0.0.1:3791). For Folio and Relay, use the app’s directory and ports 3792 and 3793 respectively. Toolroom has its own sign-in setup. Follow each README for the full walkthrough.

These are local examples, not hosted services. Use fictional information only. Matinee uses a browser session; Folio and Relay use a demo profile chooser so you can try both sides of a workflow. Use separate browser profiles for different people. No real tickets, payments, email or broadcasts are involved.

## Verify

Install Node dependencies once at the repository root with `npm ci --ignore-scripts`. With Google Chrome at `/usr/bin/google-chrome` on Linux, run these from the chosen application directory after setup:

```sh
bundle exec bauplan-ui doctor
bin/rails test
bin/browser
```

The browser checks start a separate local server and use disposable data rather than your development records. Run setup again after a library change to refresh installed assets.
