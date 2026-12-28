ENV["BUNDLE_GEMFILE"] = File.expand_path("../Gemfile", __dir__)
ENV.delete_if { |key, _| key.match?(/(?:\A|_)DATABASE_URL\z/) }
require "bundler/setup"
