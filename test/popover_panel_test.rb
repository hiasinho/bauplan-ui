# frozen_string_literal: true

require "minitest/autorun"
require "nokogiri"
require_relative "../lib/bauplan_ui"

class PopoverPanelTest < Minitest::Test
  PANEL = {ui: :popover_panel, id: "review", label: "Review <A>",
    children: [{ui: :text, text: "Verify <dimensions>"}]}.freeze

  def test_hooks_and_accessible_name_are_on_the_native_panel
    node = PANEL.merge(data: {action: "toggle->review#changed"}, aria: {live: "polite"})
    html = BauplanUI.render(JSON.parse(node.to_json))
    panel = Nokogiri::HTML5.fragment(html).at_css('#review[popover="auto"][role="region"]')
    assert_equal "Review <A>", panel["aria-label"]
    assert_equal "polite", panel["aria-live"]
    assert_equal "toggle->review#changed", panel["data-action"]
    assert_equal "Verify <dimensions>", panel.text
    assert_empty panel.css("button, dimensions")
  end

  def test_shared_target_is_rendered_once
    tree = BauplanUI.catalog.fetch("popover_panel").fetch("variants").fetch("Two buttons, one panel")
    assert_empty BauplanUI.lint(tree, document: true)
    doc = Nokogiri::HTML5.fragment(BauplanUI.render(tree))
    assert_equal 1, doc.css("#stair-review").size
    assert_equal [nil, "show", "hide"], doc.css('button[popovertarget="stair-review"]').map { |b| b["popovertargetaction"] }
  end

  def test_lint_points_to_the_invoker_that_actually_references_the_missing_panel
    opener = {ui: :button, label: "Notes", popover_target: "review"}
    tree = {ui: :stack, children: [opener.merge(disabled: true), opener.merge(loading: true), opener]}
    issues = BauplanUI.lint(tree, document: true)
    assert_equal [["missing_reference", "$.children[2].popover_target"]], issues.map { |issue| issue.values_at(:code, :path) }
  end

  def test_named_target_and_nonempty_body_are_required
    %i[id label children].each do |key|
      error = assert_raises(BauplanUI::Invalid) { BauplanUI.validate(PANEL.except(key)) }
      assert_equal "$.#{key}", error.path
    end
    [{id: "two words"}, {label: ""}, {children: []}, {children: ["notes"]}, {popover: "manual"},
     {style: "top:0"}, {data: {"bpu-overlay" => "manual"}}].each do |props|
      assert_raises(BauplanUI::Invalid) { BauplanUI.validate(PANEL.merge(props)) }
    end
  end
end
