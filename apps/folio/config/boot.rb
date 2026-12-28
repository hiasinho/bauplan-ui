# Folio only ever opens its own SQLite files. An inherited DATABASE_URL (or a
# named one such as PRIMARY_DATABASE_URL) must never redirect it elsewhere.
ENV.delete_if { |name, _| name == "DATABASE_URL" || name.end_with?("_DATABASE_URL") }

ENV["BUNDLE_GEMFILE"] = File.expand_path("../Gemfile", __dir__)
require "bundler/setup"
