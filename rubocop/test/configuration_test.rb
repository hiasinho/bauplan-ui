# frozen_string_literal: true
require_relative "test_helper"

class ConfigurationTest < PluginTest
  PROJECT = <<~RUBY
    bauplan_ui(ui: :stack, children: [
      {ui: :floor_marker, label: "Floor notes", floor: "B2"},
      {ui: "inspection", inspection: @inspection},
      {ui: :badge, label: "x", tone: :pink}
    ])
  RUBY

  def test_project_components_need_configuration
    offenses = lint({project: PROJECT}).fetch(:project)
    unknown = offenses.select { |o| o["cop_name"] == COMPONENT }
    assert_equal 2, unknown.size, summarize(offenses).join("\n")
    assert unknown.any? { |o| o["message"].include?("floor_marker") }
  end

  def test_allowed_components_accepts_project_names_and_keeps_checking_the_rest
    config = {COMPONENT => {"AllowedComponents" => %w[floor_marker inspection]}}
    assert_offenses({project: [PROJECT, [[VALUE, "badge.tone"]]]}, config: config)
    assert_offenses({other: ['bauplan_ui(ui: :buton)', [[COMPONENT, "buton"]]]}, config: config)
  end

  def test_each_cop_can_be_disabled
    source = 'bauplan_ui(ui: :stack, children: [{ui: :buton}, {ui: :button, label: "x", colour: 1, variant: :loud}])'
    COPS.each do |cop|
      offenses = lint({one: source}, config: {cop => {"Enabled" => false}}).fetch(:one)
      assert_equal (COPS - [cop]).sort, offenses.map { |o| o["cop_name"] }.sort
    end
  end

  def test_inline_disable_comment
    assert_clean({disabled: 'bauplan_ui(ui: :buton) # rubocop:disable BauplanUI/UnknownComponent'})
  end

  def test_installed_gem_does_nothing_until_loaded
    assert_clean({unloaded: 'bauplan_ui(ui: :buton, colour: 1)'}, plugin: false)
  end

  def test_no_autocorrection
    source = %(bauplan_ui(ui: :stack, children: [{ui: :buton}, {ui: :button, label: "x", colour: 1, variant: :primay}])\n)
    run = rubocop({"app/views.rb" => source}, args: ["--only", COPS.join(","), "-A"])
    offenses = run.offenses.fetch("app/views.rb")
    assert_equal COPS.sort, offenses.map { |o| o["cop_name"] }.sort
    offenses.each do |offense|
      assert_equal false, offense["correctable"], offense["cop_name"]
      assert_equal false, offense["corrected"], offense["cop_name"]
    end
    assert_equal source, run.contents.fetch("app/views.rb")
  end

  # Linting reads source. It must not run application files, boot Rails, or load
  # project registrations that would silently widen the accepted names.
  def test_application_code_is_never_executed_and_rails_is_not_loaded
    Dir.mktmpdir("bauplan-rubocop-probe") do |dir|
      marker = File.join(dir, "executed")
      features = File.join(dir, "features")
      probe = File.join(dir, "probe.rb")
      File.write(probe, "at_exit { File.write(#{features.dump}, $LOADED_FEATURES.join(\"\\n\")) }\n")
      touch = "File.write(#{marker.dump}, __FILE__)"
      files = {
        "config/environment.rb" => "#{touch}\nraise \"booted\"\n",
        "config/application.rb" => "#{touch}\nraise \"booted\"\n",
        "config/initializers/ui.rb" => "#{touch}\nBauplanUI.register_opener(:floor_marker) { |n| n }\n",
        "app/helpers/rooms_helper.rb" => "#{touch}\nbauplan_ui(ui: :floor_marker, label: #{touch})\n" \
          "BauplanUI.render(ui: :button, label: `touch #{marker}`, variant: eval(#{touch.dump}))\n"
      }
      run = rubocop(files, args: ["--require", probe])
      refute_path_exists marker

      found = run.offenses.values.flatten.select { |o| o["cop_name"].start_with?("BauplanUI/") }
      assert_equal [COMPONENT], found.map { |o| o["cop_name"] }, summarize(found).join("\n")

      loaded = File.readlines(features, chomp: true)
      assert loaded.any? { |path| path.end_with?("/lib/bauplan_ui.rb") }, "probe saw no BauplanUI"
      rails = loaded.grep(%r{/(?:railties-[^/]+|actionview-[^/]+|actionpack-[^/]+|activerecord-[^/]+)/|/lib/rails\.rb\z})
      assert_empty rails
    end
  end

  def test_companion_gem_keeps_rubocop_out_of_the_core_gem
    companion = Gem::Specification.load(File.join(ROOT, "rubocop/rubocop-bauplan_ui.gemspec"))
    core = Gem::Specification.load(File.join(ROOT, "bauplan_ui.gemspec"))
    assert_equal ["rubocop-bauplan_ui", BauplanUI::VERSION], [companion.name, companion.version.to_s]
    needs = companion.runtime_dependencies.to_h { |d| [d.name, d.requirement] }
    assert_equal Gem::Requirement.new("= #{BauplanUI::VERSION}"), needs.fetch("bauplan_ui")
    assert_equal Gem::Requirement.new(">= 1.72", "< 2"), needs.fetch("rubocop")
    assert needs.key?("lint_roller")
    refute needs.key?("rails")
    assert companion.metadata["default_lint_roller_plugin"]
    refute core.dependencies.any? { |d| d.name.match?(/rubocop|lint_roller/) }
    assert_empty core.files.grep(%r{\Arubocop/})
  end
end
