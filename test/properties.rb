#!/usr/bin/env ruby
# frozen_string_literal: true
# Timbre Verify: generated trees and their invariants. Not part of the unit suite (the file
# name keeps it out of *_test.rb globs) because generating needs the optional hegeltest gem.
# Replaying a stored failure needs only Timbre. See `ruby test/properties.rb --help`.
# TIMBRE_LIB points the same properties at another checkout, e.g. an exported release.
$LOAD_PATH.unshift ENV["TIMBRE_LIB"] || File.expand_path("../lib", __dir__)
require_relative "properties/support/engine"
require_relative "properties/support/tree"
Dir[File.join(__dir__, "properties/*.rb")].sort.each { |file| require file }
exit TimbreProperties::CLI.run(ARGV, ENV) if $PROGRAM_NAME == __FILE__
