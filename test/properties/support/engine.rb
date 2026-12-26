# frozen_string_literal: true
require "json"
require "digest"
require "fileutils"
require "stringio"

# Property testing for BauplanUI. A property is two pure halves:
#
#   generate.call(draw) -> JSON-able input   (the only half that touches Hegel)
#   check.call(input)   -> raises on a broken invariant
#
# Keeping the halves apart is what makes a failure portable: the shrunk input is written as
# plain JSON and replays through `check` alone, on a machine without the hegeltest gem.
module BauplanUIProperties
  ROOT = File.expand_path("../../..", __dir__)
  FIXTURES = File.join(ROOT, "test/properties/fixtures")
  Failure = Class.new(StandardError)
  Property = Struct.new(:name, :doc, :generate, :check, :reduce, :selftest)
  PROPERTIES = {}

  # reduce: names an input field that stays meaningful when parts of it are deleted (a tree
  # whose expected result is not stored beside it). Only such a field is reduced after shrinking.
  def self.property(name, doc, generate:, check:, reduce: nil, selftest: false)
    PROPERTIES[name.to_s] = Property.new(name.to_s, doc, generate, check, reduce, selftest)
  end

  def self.ensure!(condition, message = nil)
    raise Failure, message || yield unless condition
  end

  # Test-only adapter: the one place that knows Hegel's API. Every draw shrinks towards the
  # simpler choice (0, false, the first element), so generators order their options that way.
  class Draw
    def initialize(test_case)
      @test_case = test_case
    end

    def int(low, high)
      low >= high ? low : @test_case.draw(Hegel::Generators.integers(min_value: low, max_value: high))
    end

    def bool = @test_case.draw(Hegel::Generators.booleans)
    def pick(list) = list.fetch(int(0, list.length - 1))
    def rarely(odds = 4) = int(0, odds - 1) == odds - 1
  end

  module Engine
    module_function

    def load_hegel
      require "hegel"
      true
    rescue LoadError
      false
    end

    # Runs one property under Hegel. Returns {ok:, runs:} or a failure report with its fixture.
    def run(property, cases:, seed:, blob: nil, out:)
      runs, last = 0, nil
      report = StringIO.new
      options = blob ? {reproduce_failure: blob} : {test_cases: cases, seed: seed}.compact
      Hegel.test(**options, output: report) do |test_case|
        input = property.generate.call(Draw.new(test_case))
        runs += 1
        begin
          property.check.call(input)
        rescue StandardError => e
          # Hegel replays the shrunk case last, so the final record is the minimal one.
          last = {input: input, error: e}
          raise
        end
      end
      {ok: true, runs: runs}
    rescue StandardError => e
      # No recorded input means the generator or the engine failed, not the property.
      return {ok: false, runs: runs, message: "#{e.class}: #{e.message}", engine: report.string, backtrace: e.backtrace&.first(6)} unless last
      found = blob || report.string[/reproduce_failure: "([^"]+)"/, 1]
      fixture = write(property, last, seed: seed, cases: cases, blob: found, out: out)
      {ok: false, runs: runs, message: describe(last[:error]), fixture: fixture, blob: found, input: last[:input]}
    end

    def describe(error) = error.is_a?(Failure) ? error.message : "#{error.class}: #{error.message}"

    # The same failure, not merely a failure: deleting a required prop also fails, differently.
    def signature(error) = [error.class, error.message[/\A[^:]*/]]

    def failure(property, input)
      property.check.call(JSON.parse(JSON.generate(input)))
      nil
    rescue StandardError => e
      e
    end

    # Smaller variants of a JSON value: a nested node in its place, a key or an element removed.
    def reductions(value)
      Enumerator.new do |found|
        if value.is_a?(Hash)
          nested(value).each { |node| found << node } if value.key?("ui")
          value.each_key { |key| found << value.except(key) unless key == "ui" }
          value.each { |key, item| reductions(item).each { |smaller| found << value.merge(key => smaller) } }
        elsif value.is_a?(Array)
          value.each_index { |i| found << value[0...i] + value[(i + 1)..] }
          value.each_with_index { |item, i| reductions(item).each { |smaller| found << value[0...i] + [smaller] + value[(i + 1)..] } }
        end
      end
    end

    def nested(value, top = true)
      here = !top && value.is_a?(Hash) && value.key?("ui") ? [value] : []
      here + (value.is_a?(Hash) ? value.values : value.is_a?(Array) ? value : []).flat_map { |item| nested(item, false) }
    end

    # Hegel shrinks the draws, and a catalog example costs it a single draw however large it
    # is. This pass works on the JSON itself until no deletion keeps the same failure.
    def reduce(property, input, error, budget: 3000)
      field = property.reduce
      return input unless field && input[field]
      wanted = signature(error)
      loop do
        smaller = reductions(input[field]).find do |candidate|
          (budget -= 1) >= 0 && (again = failure(property, input.merge(field => candidate))) && signature(again) == wanted
        end
        return input unless smaller
        input = input.merge(field => smaller)
      end
    end

    def write(property, last, seed:, cases:, blob:, out:)
      input = JSON.parse(JSON.generate(last[:input]))
      portable = !failure(property, input).nil?
      input = reduce(property, input, last[:error]) if portable
      last[:error] = failure(property, input) || last[:error]
      FileUtils.mkdir_p(out)
      path = File.join(out, "#{property.name}-#{Digest::SHA256.hexdigest(JSON.generate(input))[0, 10]}.json")
      relative = path.delete_prefix("#{ROOT}/")
      File.write(path, JSON.pretty_generate(
        property: property.name, invariant: property.doc, message: describe(last[:error]), portable: portable,
        bauplan_ui: BauplanUI::VERSION, seed: seed, cases: cases, blob: blob,
        replay: "REPLAY=#{relative} ruby test/properties.rb",
        replay_with_hegel: blob && "PROPERTY=#{property.name} BLOB='#{blob}' ruby test/properties.rb",
        input: input) + "\n")
      path
    end

    # Re-checks stored inputs. Needs neither Hegel nor a seed, so fixed defects stay fixed.
    def replay(paths)
      files = paths.flat_map { |path| File.directory?(path) ? Dir[File.join(path, "*.json")].sort : [path] }
      raise ArgumentError, "no fixtures in #{paths.join(', ')}" if files.empty?
      files.map do |file|
        fixture = JSON.parse(File.read(file))
        next {file: file, ok: false, message: "not a property fixture"} unless fixture.is_a?(Hash) && fixture.key?("input")
        property = PROPERTIES[fixture["property"]]
        next {file: file, ok: false, message: "unknown property #{fixture["property"]}"} unless property
        begin
          property.check.call(fixture.fetch("input"))
          {file: file, ok: true, property: property.name}
        rescue StandardError => e
          {file: file, ok: false, property: property.name, message: describe(e)}
        end
      end
    end
  end

  module CLI
    module_function

    USAGE = <<~TEXT
      ruby test/properties.rb            run every property (needs the hegeltest gem)
        CASES=100                        test cases per property
        SEED=1                           engine seed; SEED=random for a fresh one
        PROPERTY=a,b                     only these properties (--list prints them)
        BLOB=... PROPERTY=name           replay one failure from its Hegel blob
        REPLAY=file-or-dir[,...]         re-check stored inputs without Hegel
        OUT=build/properties             where shrunk failure fixtures are written
        STATS=1                          print generator coverage per component
    TEXT

    def run(argv, env, io: $stdout)
      return io.puts(USAGE) || 0 if argv.include?("--help")
      if argv.include?("--list")
        PROPERTIES.each_value { |property| io.puts format("%-22s %s%s", property.name, property.doc, property.selftest ? " (opt-in)" : "") }
        return 0
      end
      return report_replay(Engine.replay(env["REPLAY"].split(",")), io) if env["REPLAY"]

      failed = Dir.exist?(FIXTURES) ? report_replay(Engine.replay([FIXTURES]), io) : 0
      unless Engine.load_hegel
        io.puts "hegeltest is not installed, so no properties were generated. Run under Bundler with the test group, or use REPLAY= to re-check stored failures."
        return 2
      end
      selected = select(env["PROPERTY"])
      blob = env["BLOB"]
      raise ArgumentError, "BLOB needs exactly one PROPERTY" if blob && selected.length != 1
      seed = env["SEED"] == "random" ? nil : Integer(env.fetch("SEED", "1"))
      cases = Integer(env.fetch("CASES", "100"))
      out = File.expand_path(env.fetch("OUT", "build/properties"), ROOT)
      selected.each do |property|
        result = Engine.run(property, cases: cases, seed: seed, blob: blob, out: out)
        if result[:ok]
          io.puts format("ok    %-22s %d runs%s", property.name, result[:runs], blob ? " (blob no longer fails)" : "")
          next
        end
        failed += 1
        io.puts format("FAIL  %-22s %s", property.name, property.doc)
        io.puts "  #{result[:message]}"
        if result[:fixture]
          relative = result[:fixture].delete_prefix("#{ROOT}/")
          io.puts "  shrunk input: #{relative}"
          io.puts "  replay:       REPLAY=#{relative} ruby test/properties.rb"
          io.puts "  with hegel:   PROPERTY=#{property.name} BLOB='#{result[:blob]}' ruby test/properties.rb" if result[:blob]
        else
          io.puts result[:engine].to_s.lines.map { |line| "  #{line}" }.join
          io.puts result[:backtrace].to_a.map { |line| "    #{line}" }.join("\n")
        end
      end
      io.puts "seed #{seed || "random"}, #{cases} cases per property" unless blob
      Coverage.report(io, verbose: env["STATS"] == "1") if defined?(Coverage)
      failed.zero? ? 0 : 1
    end

    def select(names)
      return PROPERTIES.values.reject(&:selftest) unless names
      names.split(",").map { |name| PROPERTIES.fetch(name) { raise ArgumentError, "unknown property #{name}. Known: #{PROPERTIES.keys.join(", ")}" } }
    end

    def report_replay(results, io)
      results.each do |result|
        name = result[:file].delete_prefix("#{ROOT}/")
        if result[:ok]
          io.puts "ok    replay #{name}#{result[:skipped] && " (#{result[:skipped]})"}"
        else
          io.puts "FAIL  replay #{name}\n  #{result[:message]}"
        end
      end
      results.count { |result| !result[:ok] }
    end
  end
end
