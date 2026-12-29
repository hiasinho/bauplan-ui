# frozen_string_literal: true

require "minitest/autorun"
require "nokogiri"
require_relative "../lib/bauplan_ui"

class CompoundActionsTest < Minitest::Test
  ACTIONS = "click->draft#flush click->viewer#open"
  PLAN = {label: "Review north elevation", href: "/plans/7?view=full&sheet=2",
          data: {action: ACTIONS, "viewer-title-param" => %q{North <A> & "B"}}}.freeze

  def test_get_anchors_preserve_ordered_descriptors_and_escaped_data
    %i[link button].each do |ui|
      [{}, {method: :get, frame: "viewer"}].each do |options|
        node = JSON.parse(JSON.generate(PLAN.merge(ui: ui, **options)))
        assert_empty BauplanUI.diagnose(node)
        html = BauplanUI.render(node)
        assert_equal 1, html.scan(/\sdata-action=/).size
        anchor = Nokogiri::HTML5.fragment(html).at_css("a")
        assert_equal PLAN[:href], anchor["href"]
        assert_equal ACTIONS, anchor["data-action"]
        assert_equal PLAN[:data]["viewer-title-param"], anchor["data-viewer-title-param"]
        assert_equal "viewer", anchor["data-turbo-frame"] if options[:frame]
      end
    end
  end

  def test_disabled_or_loading_removes_both_bindings
    [{ui: :link, disabled: true}, {ui: :button, disabled: true}, {ui: :button, loading: true}].each do |props|
      doc = Nokogiri::HTML5.fragment(BauplanUI.render(PLAN.merge(props)))
      assert doc.at_css("button[disabled][data-viewer-title-param]")
      assert_empty doc.css("[href], [data-action]")
    end
  end

  def test_exception_does_not_apply_to_typed_actions_mutations_or_other_bindings
    %i[link button].each do |ui|
      node = PLAN.merge(ui: ui)
      assert_conflict "$.action", node.merge(action: "viewer#open")
      assert_conflict "$.data.action", node.except(:href).merge(action: "viewer#open")
      %i[post put patch delete].each { |method| assert_conflict "$.data.action", node.merge(method: method) }
      assert_conflict "$.data.turbo-method", node.merge(data: PLAN[:data].merge("turbo-method" => "post"))
    end
    assert_conflict "$.data.action", PLAN.except(:label).merge(ui: :item, title: "Review")
    assert_conflict "$.items[0].data.action", ui: :dropdown_menu, trigger: {ui: :button, label: "More"}, items: [PLAN]
  end

  def test_schema_and_compact_contract_limit_the_exception_to_get_anchors
    %i[button link item].each do |ui|
      hints = BauplanUI.contract(ui, compact: true).fetch(:constraints)
      assert_includes hints.dig(:data_action_conflicts, "$.data.action"), "$.action"
      defs = BauplanUI.schema(ui).fetch("$defs")
      key = ui == :item ? "Interaction" : "Interaction-#{ui}"
      assert_includes defs.dig(ui.to_s, "allOf"), {"$ref" => "#/$defs/#{key}"}
      interaction = defs.fetch(key)
      bindings = interaction.fetch("dependentSchemas")
      assert_equal false, bindings.dig("action", "properties", "data", "properties", "action")
      href = bindings.dig("href", "properties", "data", "properties")
      if ui == :item
        refute hints.key?(:data_action_exception)
        assert_equal false, href.fetch("action")
      else
        assert_match(/GET href.*data\.action/, hints.fetch(:data_action_exception))
        refute href.key?("action")
        assert_equal ["method"], interaction.dig("if", "required")
        assert_equal "get", interaction.dig("if", "properties", "method", "not", "const")
        assert_equal false, interaction.dig("then", "properties", "data", "properties", "action")
      end
    end
  end

  def assert_conflict(path, node)
    assert_equal path, assert_raises(BauplanUI::Invalid) { BauplanUI.validate(node) }.path
    assert_includes BauplanUI.diagnose(node).map { |issue| issue.values_at(:path, :code) }, [path, "interaction_conflict"]
  end
end
