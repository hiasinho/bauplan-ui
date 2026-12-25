# frozen_string_literal: true

require "minitest/autorun"
require "nokogiri"
require_relative "../../lib/timbre_ui"

class OverlaysTest < Minitest::Test
  CATALOG = JSON.parse(File.read(File.join(Timbre::ROOT, "catalog/overlays.json")))

  def test_catalog_examples_and_relationships
    expected = %w[alert_dialog drawer sheet popover hover_card tooltip dropdown_menu context_menu menubar command toast]
    assert_equal expected.sort, CATALOG.keys.sort
    CATALOG.each do |name, entry|
      [entry.fetch("example"), *entry.fetch("variants").values].each do |node|
        assert_equal name, node.fetch("ui")
        doc = Nokogiri::HTML5.fragment(Timbre.render(node, scope: "demo"))
        assert_empty doc.css("[style]")
        doc.css("[aria-controls],[aria-describedby],[aria-labelledby]").each do |element|
          %w[aria-controls aria-describedby aria-labelledby].each do |attr|
            next unless element[attr]
            assert_equal 1, doc.css("##{element[attr]}").length
          end
        end
        doc.css("[data-tmb-opener]").each do |button|
          assert_equal "button", button.name
          assert_equal "button", button["type"]
        end
      end
    end
  end

  def test_trigger_and_item_contract
    [
      {trigger: {ui: :button, label: "Submit", type: "submit"}},
      {trigger: {ui: :button, label: "Cancel", close: true}},
      {trigger: {ui: :media_row, label: "Link", src: "/cover.png"}},
      {trigger: {ui: :button, label: "Link", href: "/"}},
      {trigger: {ui: :button, label: "", disabled: true}},
      {items: []}, {items: [{label: "Archive", href: "//example.com"}]},
      {items: [{label: "Play", disabled: "false"}]}
    ].each do |overrides|
      assert_raises(Timbre::Invalid) do
        Timbre.render(**{ui: :dropdown_menu, trigger: {ui: :button, label: "Tracks"}, items: [{label: "Go"}]}.merge(overrides))
      end
    end
    %i[drawer sheet popover hover_card].each do |kind|
      assert_raises(Timbre::Invalid) { Timbre.render(ui: kind, title: "Test", trigger: {ui: :button, label: "Open"}, children: []) }
    end
    assert_raises(Timbre::Invalid) { Timbre.render(ui: :toast, title: "Time", duration: -1) }
  end

  def test_overlay_owns_the_expanded_state_and_preserves_button_hooks
    trigger = {ui: :button, label: "Mix", data: {action: "mix#open"},
               aria: {controls: "unrelated", expanded: "true"}}
    doc = Nokogiri::HTML5.fragment(Timbre.render(ui: :sheet, title: "Mix", trigger: trigger,
      children: [{ui: :text, text: "Preview"}]))
    button = doc.at_css("[data-tmb-opener]")
    assert_equal "mix#open", button["data-action"]
    assert_equal "false", button["aria-expanded"]
    assert_equal doc.at_css("dialog")["id"], button["aria-controls"]
    assert_equal doc.at_css("dialog")["id"], button["commandfor"]
    flash = Nokogiri::HTML5.fragment(Timbre.render(ui: :toast, title: "Upload interrupted", tone: :danger))
    assert flash.at_css("[role=alert]")
    assert_empty flash.css("[data-tmb-opener]")
  end

  def test_safe_labels_and_unavailable_links
    unsafe = "<a>test</a>"
    doc = Nokogiri::HTML5.fragment(Timbre.render(ui: :context_menu, trigger: {ui: :button, label: unsafe},
      items: [{label: unsafe, href: "/studio", disabled: true}, {label: "Open", value: unsafe}]))
    assert_empty doc.css("a")
    assert_equal unsafe, doc.at_css("[aria-disabled=true]").text
    assert_equal unsafe, doc.css("[data-tmb-value]").last["data-tmb-value"]
  end
end
