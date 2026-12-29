# frozen_string_literal: true

require "minitest/autorun"
require "nokogiri"
require_relative "../lib/bauplan_ui"

class DockTest < Minitest::Test
  def dock
    {ui: :dock, label: "Review", main: [{ui: :page, main: [{ui: :text, text: "Drawing"}]}],
     panel: [{ui: :input, label: "Reply", name: "reply"}]}
  end

  def test_native_disclosure_with_separate_hooks
    label = %q{Plans & <notes>}
    node = dock.merge(id: "review", label: label, icon: "messages-square", data: {controller: "review"},
                      panel_data: {action: "toggle->review#remember"})
    root = Nokogiri::HTML5.fragment(BauplanUI.render(node)).at_css("#review[data-controller=review]")
    refute root.key?("data-action")
    panel = root.at_css("details[open]")
    assert_equal "toggle->review#remember", panel["data-action"]
    assert_equal label, panel.at_css("> summary").text
    assert_equal label, panel.at_css('[role="region"]')["aria-label"]
    assert_equal 1, root.css('input[name="reply"]').length
    assert_equal 1, panel.css('input[name="reply"]').length
    refute_includes panel.text, "Drawing"
    assert_includes root.text, "Drawing"
  end

  def test_collapsed_panel_stays_mounted
    root = Nokogiri::HTML5.fragment(BauplanUI.render(dock.merge(open: false)))
    assert root.at_css('details:not([open]) input[name="reply"]')
    assert_equal 1, root.css("summary").length
  end

  def test_nonempty_regions_and_screen_only_in_main
    [{main: []}, {panel: []}, {panel: dock[:main]}, {label: ""}, {panel_data: {"bpu-hook" => "x"}}].each do |props|
      error = assert_raises(BauplanUI::Invalid) { BauplanUI.validate(dock.merge(props)) }
      assert error.path.start_with?("$.#{props.keys.first}"), error.message
    end
  end
end
