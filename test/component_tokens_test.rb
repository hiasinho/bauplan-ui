# frozen_string_literal: true

require "minitest/autorun"
require "open3"
require_relative "../lib/bauplan_ui"

class ComponentTokensTest < Minitest::Test
  CLI = File.join(BauplanUI::ROOT, "bin/bauplan-ui")

  def test_manifest_and_cli_agree_with_the_installed_styles
    tokens = BauplanUI.component_tokens
    assert_equal tokens, JSON.parse(BauplanUI.contract.to_json)["component_tokens"]
    assert tokens.frozen?
    assert_equal tokens, JSON.parse(output("tokens"))
    css = BauplanUI.asset("css")
    tokens.each do |name, spec|
      assert_match(/\A--bpu-[a-z][a-z0-9-]*\z/, name)
      assert spec.frozen?
      refute_empty spec.fetch("description")
      assert_includes css, "#{name}:#{spec.fetch('value')};"
    end
    refute BauplanUI.contract("text", compact: true).key?(:component_tokens)
  end

  def test_inset_and_paired_status_roles_use_the_same_nested_theme_boundary
    tokens = BauplanUI.component_tokens
    assert_equal "color", tokens.fetch("--bpu-inset").fetch("group")
    roles = BauplanUI::TONES.flat_map { |tone| ["--bpu-status-#{tone}", "--bpu-status-#{tone}-surface"] }
    assert_equal roles.sort, tokens.select { |_, token| token["group"] == "status" }.keys.sort
    dark = BauplanUI::ComponentTokens.css[/\.bpu \[data-theme=dark\] \{([^}]+)\}/, 1]
    (roles + ["--bpu-inset"]).each do |role|
      assert_includes dark, "#{role}:#{tokens.fetch(role).fetch('value')};"
    end
  end

  def test_cli_previews_include_only_the_loaded_project
    board = File.join(BauplanUI::ROOT, "examples/revision_board.rb")
    preview = JSON.parse(output("-r", board, "preview", "--json"))
    assert_equal BauplanUI::VERSION, preview["version"]
    assert_equal ["revision_board"], preview.fetch("examples").keys
    assert_includes preview.dig("examples", "revision_board", "html"), "Review notes"
    assert_equal BauplanUI.asset("css"), preview["css"]
    assert_equal BauplanUI.asset("js"), preview["js"]
    assert_equal %w[default cobalt], preview["themes"].keys
    refute_equal(*preview["themes"].values)
    _out, err, status = Open3.capture3(RbConfig.ruby, CLI, "preview", "--json")
    refute status.success?
    assert_match(/no project components/, err)
  end

  def test_board_checks_lane_records_and_nested_core_slots
    args = ["-r", File.join(BauplanUI::ROOT, "examples/revision_board.rb")]
    board = JSON.parse(output(*args, "example", "revision_board"))
    check = -> { Open3.capture3(RbConfig.ruby, CLI, *args, "lint", "--document", stdin_data: board.to_json) }
    assert JSON.parse(check.call.first)["valid"]
    lane = board["lanes"].first
    lane["cards"] = [{ui: :button, label: "Not a group"}]
    lane.delete("title")
    out, _err, status = check.call
    refute status.success?
    paths = JSON.parse(out).fetch("issues").map { |issue| issue["path"] }
    assert_includes paths, "$.lanes[0].title"
    assert_includes paths, "$.lanes[0].cards[0]"
  end

  def test_registered_examples_render_once_with_the_host_view
    name = "test_host_example"
    calls = []
    BauplanUI.register name, kind: :content, example: {ui: name} do |_|
      calls << rails_view
      plain rails_view.label
    end
    view = Struct.new(:label).new("West")
    assert_equal "West", BauplanUI.previews(rails_view: view).dig(:examples, name, :html)
    assert_equal [view], calls
    ambiguous = {ui: name, "ui" => :text, text: "Not this example"}
    assert_match(/expected an example/, BauplanUI.previews(examples: {name => ambiguous}).dig(:examples, name, :error))
  ensure
    BauplanUI.registry.delete(name)
    BauplanUI::View.send(:remove_method, :"draw_#{name}")
  end

  Sample = Data.define(:title, :private_notes)
  def test_ruby_only_samples_do_not_enter_the_contract_or_get_serialized
    name = "test_component_stamp"
    BauplanUI.register name, kind: :content, required: {record: {ruby: Sample}} do |props|
      strong { plain props[:record].title }
    end
    assert_match(/no example/, BauplanUI.previews.dig(:examples, name, :error))
    sample = Sample.new("West <entry>", "private-notes-123")
    data = BauplanUI.previews(examples: {name => {ui: name, record: sample}})
    assert_equal "<strong>West &lt;entry&gt;</strong>", data.dig(:examples, name, :html)
    refute_includes data.to_json, "private-notes-123"
    refute BauplanUI.metadata(name).key?("example")
    assert_match(/expected an example/, BauplanUI.previews(examples: {name => {ui: :card}}).dig(:examples, name, :error))
    assert_raises(BauplanUI::Invalid) { BauplanUI.previews(examples: {missing: {ui: :card}}) }
  ensure
    BauplanUI.registry.delete(name)
    BauplanUI::View.send(:remove_method, :"draw_#{name}")
  end

  private

  def output(*args)
    out, err, status = Open3.capture3(RbConfig.ruby, CLI, *args)
    assert status.success?, err
    out
  end
end
