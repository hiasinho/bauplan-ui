#!/usr/bin/env ruby
# frozen_string_literal: true
# BauplanUI Verify: generated trees and their invariants. Not part of the unit suite (the file
# name keeps it out of *_test.rb globs) because generating needs the optional hegeltest gem.
# Replaying a stored failure needs only BauplanUI. See `ruby test/properties.rb --help`.
# BAUPLAN_UI_LIB points the same properties at another checkout, e.g. an exported release.
$LOAD_PATH.unshift ENV["BAUPLAN_UI_LIB"] || File.expand_path("../lib", __dir__)
require_relative "properties/support/engine"
require_relative "properties/support/tree"
Dir[File.join(__dir__, "properties/*.rb")].sort.each { |file| require file }
exit BauplanUIProperties::CLI.run(ARGV, ENV) if $PROGRAM_NAME == __FILE__
