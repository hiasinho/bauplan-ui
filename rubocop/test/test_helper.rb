# frozen_string_literal: true

# Black-box harness: every assertion goes through the real `rubocop --format json`
# against a throwaway application, never through the cop classes. Launch from the
# repository root with `bundle exec ruby rubocop/test/<name>_test.rb`.
require "minitest/autorun"
require "fileutils"
require "json"
require "open3"
require "rbconfig"
require "tmpdir"

ROOT = File.expand_path("../..", __dir__)
$LOAD_PATH.unshift File.join(ROOT, "lib")
require "bauplan_ui" # The runtime validator is the oracle for valid and invalid literals.

class PluginTest < Minitest::Test
  COMPONENT = "BauplanUI/UnknownComponent"
  PROPERTY = "BauplanUI/UnknownProperty"
  VALUE = "BauplanUI/InvalidValue"
  COPS = [COMPONENT, PROPERTY, VALUE].freeze

  Run = Struct.new(:offenses, :stdout, :stderr, :status, :contents)

  # files: relative path => source. cops: extra top-level YAML sections.
  def rubocop(files, config: {}, plugin: true, args: [])
    Dir.mktmpdir("bauplan-rubocop-app") do |app|
      sections = {"AllCops" => {"NewCops" => "disable", "SuggestExtensions" => false, "TargetRubyVersion" => 3.2}}
      sections["plugins"] = ["rubocop-bauplan_ui"] if plugin
      # JSON is a YAML subset, so no hand-rolled quoting.
      File.write(File.join(app, ".rubocop.yml"), JSON.generate(sections.merge(config)))
      files.each do |path, source|
        target = File.join(app, path)
        FileUtils.mkdir_p(File.dirname(target))
        File.write(target, source)
      end

      command = [RbConfig.ruby, Gem.bin_path("rubocop", "rubocop"), "--cache", "false", "--format", "json", *args]
      stdout, stderr, status = Open3.capture3(*command, chdir: app)
      assert_includes [0, 1], status.exitstatus, "rubocop failed:\n#{stderr}\n#{stdout}"
      refute_match(/An error occurred while/, stderr, "a cop raised")

      report = JSON.parse(stdout[stdout.index('{"metadata"')..])
      offenses = report.fetch("files").to_h { |file| [file.fetch("path"), file.fetch("offenses")] }
      broken = offenses.values.flatten.select { |o| o["cop_name"] == "Lint/Syntax" }
      assert_empty broken, "a fixture does not parse"
      contents = files.keys.to_h { |path| [path, File.read(File.join(app, path))] }
      yield app if block_given?
      Run.new(offenses, stdout, stderr, status.exitstatus, contents)
    end
  end

  # cases: name => Ruby source. One process; returns name => BauplanUI offenses.
  def lint(cases, **options)
    files = cases.to_h { |name, source| ["app/cases/#{name}.rb", "#{source}\n"] }
    run = rubocop(files, **options)
    cases.keys.to_h do |name|
      found = run.offenses.fetch("app/cases/#{name}.rb") { flunk "rubocop did not inspect #{name}" }
      [name, found.select { |o| o["cop_name"].start_with?("BauplanUI/") }]
    end
  end

  def assert_clean(cases, **options)
    lint(cases, **options).each do |name, offenses|
      assert_empty summarize(offenses), "false positive in #{name}:\n#{cases[name]}"
    end
  end

  # expectations: name => [source, [[cop, token that the message must name], ...]]
  def assert_offenses(expectations, **options)
    found = lint(expectations.transform_values(&:first), **options)
    expectations.each do |name, (source, expected)|
      actual = found.fetch(name)
      assert_equal expected.map(&:first).sort, actual.map { |o| o["cop_name"] }.sort,
        "#{name}:\n#{source}\n#{summarize(actual).join("\n")}"
      expected.each do |cop, token|
        assert actual.any? { |o| o["cop_name"] == cop && o["message"].include?(token) },
          "#{name}: no #{cop} message names #{token.inspect}: #{summarize(actual)}"
      end
    end
  end

  def summarize(offenses)
    offenses.map { |o| "#{o["cop_name"]} #{o.dig("location", "line")}:#{o.dig("location", "column")} #{o["message"]}" }
  end

  def runtime_valid!(literal)
    BauplanUI.validate(eval(literal)) # rubocop:disable Security/Eval -- literals authored in these tests
  end

  def runtime_invalid!(literal)
    assert_raises(BauplanUI::Invalid, "runtime accepts #{literal}") { runtime_valid!(literal) }
  end
end
