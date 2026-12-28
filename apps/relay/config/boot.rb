# Never let the enclosing workstation or test runner supply a database.
ENV.keys.grep(/\A(?:.*_)?DATABASE_URL\z/).each { |key| ENV.delete(key) }
ENV["BUNDLE_GEMFILE"] = File.expand_path("../Gemfile", __dir__)
require "bundler/setup"
