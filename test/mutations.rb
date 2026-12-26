# frozen_string_literal: true
# Proves that the regression tests notice faults, not merely that they pass.
#
#   bundle exec ruby test/mutations.rb
#
# The library and selected tests are copied once to a temporary directory. Each selected test must first pass
# there unchanged. Then every mutation gets its own copy with one fault and must fail its test.
# Nothing in the repository is written, and each run uses the same faults, tests and seed.
#
# Exit 0: every fault was detected.
# Exit 1: a fault survived, so its test no longer protects that behavior.
# Exit 2: no verdict. A target drifted, the baseline is red, or a run raised, hung or did not load.
#
# To add a mutation: the target must occur exactly once in its file, and the fault must fail an
# assertion in the named test. An exception does not count as detection. After refactoring a
# target, update it here and keep the same fault. This is a fixed sample, not a mutation score.
require "etc"
require "fileutils"
require "rbconfig"
require "tmpdir"

module Mutations
  ROOT = File.expand_path("..", __dir__)
  LIMIT = 30 # seconds per test process
  Mutation = Struct.new(:name, :file, :target, :fault, :test_file, :test)

  ALL = [
    Mutation.new("generated part IDs ignore authored IDs", "lib/bauplan_ui.rb",
      "||= if @reserved_ids[preferred]", "||= if false",
      "test/integrity_test.rb", "test_part_ids_respect_explicit_ids_across_siblings_in_either_order"),
    Mutation.new("ampersands in attributes stay unescaped", "lib/bauplan_ui.rb",
      'value.gsub("&", "&amp;")', "value",
      "test/integrity_test.rb", "test_attribute_values_are_text_not_character_references"),
    Mutation.new("textarea loses its first line break", "lib/bauplan_ui/modules/forms.rb",
      'plain "\n" if value.start_with?("\n", "\r")', "",
      "test/integrity_test.rb", "test_textarea_preserves_the_first_line_break_and_escapes_text"),
    Mutation.new("controls do not reference their error", "lib/bauplan_ui/modules/forms.rb",
      'ids = [(n[:hint] && part_id(key, "hint")), (n[:error] && part_id(key, "error"))].compact',
      'ids = [(n[:hint] && part_id(key, "hint"))].compact',
      "test/modules/forms_test.rb", "test_fields_wire_label_help_and_constraints"),
    Mutation.new("bound names lose their model scope", "lib/bauplan_ui/form_binding.rb",
      "builder.field_name(attribute, multiple: multiple).to_s", "attribute.to_s",
      "test/form_binding_test.rb", "test_resolves_an_ordinary_node"),
    Mutation.new("required ignores the validation context", "lib/bauplan_ui/form_binding.rb",
      "on.empty? || on.include?(saved ? :update : :create)", "true",
      "test/form_binding_test.rb", "test_required_needs_an_unconditional_presence_validation")
  ].freeze

  module_function

  def run
    Encoding.default_external = Encoding::UTF_8 # Same result in a bare C locale.
    started = now
    Dir.mktmpdir("bauplan-ui-mutations-") do |tmp|
      clean = File.join(tmp, "clean")
      [*%w[lib assets catalog], *ALL.map(&:test_file).uniq].each do |path|
        FileUtils.mkdir_p(File.dirname(File.join(clean, path)))
        FileUtils.cp_r(File.join(ROOT, path), File.join(clean, path))
      end
      ALL.each { |m| mutate(File.read(File.join(clean, m.file)), m) } # Refuse drift before running anything.

      each_in_parallel(ALL) do |m|
        verdict, output = check(clean, m)
        raise "baseline #{verdict}: #{m.test}\n#{output}" unless verdict == :passed
      end
      puts "Baseline: #{ALL.length} selected tests pass"

      results = each_in_parallel(ALL.each_with_index) do |m, index|
        copy = File.join(tmp, "mutant-#{index}")
        FileUtils.cp_r(clean, copy)
        path = File.join(copy, m.file)
        File.write(path, mutate(File.read(path), m))
        verdict, output = check(copy, m)
        raise "#{m.name}: #{verdict}, expected an assertion failure\n#{output}" if verdict == :broken
        verdict
      end
      ALL.zip(results) { |m, verdict| puts "#{verdict == :failed ? 'detected' : 'SURVIVED'}  #{m.name} (#{m.test_file})" }
      detected = results.count(:failed)
      puts format("%d/%d faults detected in %.1fs", detected, ALL.length, now - started)
      detected == ALL.length ? 0 : 1
    end
  rescue StandardError => e # Never let a setup problem look like a survivor.
    warn "No verdict: #{e.message}"
    2
  end

  def mutate(source, mutation)
    count = source.scan(mutation.target).length
    raise "#{mutation.name}: target occurs #{count} times in #{mutation.file}, expected 1" unless count == 1
    source.sub(mutation.target) { mutation.fault }
  end

  # :passed or :failed only when exactly the named test ran and finished without an exception.
  def check(dir, mutation)
    log = File.join(dir, "#{mutation.test}.log")
    pid = Process.spawn({"BUNDLE_GEMFILE" => File.join(ROOT, "Gemfile")}, RbConfig.ruby, "-EUTF-8", "-rbundler/setup", "-Ilib",
      mutation.test_file, "--name", mutation.test, "--seed", "1", chdir: dir, in: File::NULL, %i[out err] => log)
    waiter = Process.detach(pid)
    unless waiter.join(LIMIT)
      Process.kill(:KILL, pid)
      waiter.join
      return [:broken, "timed out after #{LIMIT}s"]
    end
    output = File.read(log)
    counts = output[/^\d+ runs, \d+ assertions, \d+ failures, \d+ errors, \d+ skips/].to_s.scan(/\d+/).map(&:to_i)
    runs, assertions, failures, errors, skips = counts
    ran = runs == 1 && assertions.positive? && errors.zero? && skips.zero?
    verdict = if ran && failures.zero? && waiter.value.success? then :passed
    elsif ran && failures == 1 && waiter.value.exitstatus == 1 then :failed
    else :broken
    end
    [verdict, output]
  end

  def each_in_parallel(items)
    items = items.to_a
    items.each_slice(Etc.nprocessors.clamp(1, 6)).flat_map do |batch|
      threads = batch.map { |item| Thread.new { yield(item) }.tap { |t| t.report_on_exception = false } }
      threads.each { |t| t.join rescue nil } # Let every child finish before its directory is removed.
      threads.map(&:value)
    end
  end

  def now = Process.clock_gettime(Process::CLOCK_MONOTONIC)
end

exit Mutations.run if $PROGRAM_NAME == __FILE__
