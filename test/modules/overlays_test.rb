# frozen_string_literal: true

require "minitest/autorun"
require "nokogiri"
require_relative "../../lib/bauplan_ui"

class OverlaysTest < Minitest::Test
  CATALOG = JSON.parse(File.read(File.join(BauplanUI::ROOT, "catalog/overlays.json")))

  def test_catalog_examples_and_relationships
    expected = %w[alert_dialog drawer sheet popover hover_card tooltip dropdown_menu context_menu menubar command toast]
    assert_equal expected.sort, CATALOG.keys.sort
    CATALOG.each do |name, entry|
      [entry.fetch("example"), *entry.fetch("variants").values].each do |node|
        if name == "dropdown_menu" && node.fetch("ui") == "cluster"
          menu, dialog = node.fetch("children")
          assert_equal name, menu.fetch("ui")
          assert_equal "dialog", dialog.fetch("ui")
          assert_includes menu.fetch("items").map { |item| item["dialog"] }, dialog.fetch("id")
        else
          assert_equal name, node.fetch("ui")
        end
        doc = Nokogiri::HTML5.fragment(BauplanUI.render(node, scope: "demo"))
        assert_empty doc.css("[style]")
        doc.css("[aria-controls],[aria-describedby],[aria-labelledby]").each do |element|
          %w[aria-controls aria-describedby aria-labelledby].each do |attr|
            next unless element[attr]
            assert_equal 1, doc.css("##{element[attr]}").length
          end
        end
        doc.css("[data-bpu-opener]").each do |button|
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
      assert_raises(BauplanUI::Invalid) do
        BauplanUI.render(**{ui: :dropdown_menu, trigger: {ui: :button, label: "Tracks"}, items: [{label: "Go"}]}.merge(overrides))
      end
    end
    %i[drawer sheet popover hover_card].each do |kind|
      assert_raises(BauplanUI::Invalid) { BauplanUI.render(ui: kind, title: "Test", trigger: {ui: :button, label: "Open"}, children: []) }
    end
    assert_raises(BauplanUI::Invalid) { BauplanUI.render(ui: :toast, title: "Time", duration: -1) }
  end

  def test_menu_discovery_includes_only_supported_interactions
    %w[dropdown_menu context_menu menubar command].each do |name|
      props = BauplanUI.contract(name, compact: true)[:interactions].values.flatten
      assert_equal name == "command" ? [] : %i[data checked dialog], props & %i[data checked dialog]
    end
  end

  def test_menu_item_state_hooks_and_destinations
    items = [
      {label: "Grid", checked: false, action: "plan#grid", data: {"plan-id" => "A&B"}},
      {label: "Labels", checked: true, disabled: true, data: {action: "plan#labels"}},
      {label: "Details", dialog: "edit:plan"},
      {label: "Locked", dialog: "edit:plan", disabled: true},
      {label: "Overview", href: "/plans", data: {turbo: "false"}}
    ]
    trigger = {ui: :button, label: "View"}
    [{ui: :dropdown_menu, trigger: trigger, items: items},
     {ui: :context_menu, trigger: trigger, items: items},
     {ui: :menubar, label: "Tools", menus: [{label: "View", items: items}]}].each do |node|
      doc = Nokogiri::HTML5.fragment(BauplanUI.render(node))
      grid, labels, details, locked, overview = doc.css("[role=menu] > *")
      assert_equal "menuitemcheckbox", grid["role"]
      assert_equal "false", grid["aria-checked"]
      assert_equal "A&B", grid["data-plan-id"]
      assert_equal "click->plan#grid", grid["data-action"]
      assert_equal "true", labels["aria-checked"]
      assert_equal "true", labels["aria-disabled"]
      assert_nil labels["disabled"], "disabled menu items remain focusable"
      assert_nil labels["data-action"]
      assert_equal "menuitem", details["role"]
      assert_equal "dialog", details["aria-haspopup"]
      assert_equal "edit:plan", details["data-bpu-dialog"]
      assert_nil locked["data-bpu-dialog"]
      assert_equal "false", overview["data-turbo"]
      assert_nil overview["aria-checked"]
    end
  end

  def test_menu_item_conflicts_and_command_isolation
    trigger = {ui: :button, label: "View"}
    [{checked: "false"}, {dialog: "not an id"}, {data: {plan: 1}},
     {dialog: "edit", checked: false}, {dialog: "edit", href: "/edit"},
     {dialog: "edit", action: "plan#edit"}, {dialog: "edit", data: {action: "plan#edit"}},
     {checked: true, href: "/plans"}, {data: {"bpu-dialog" => "edit"}}].each do |props|
      assert_raises(BauplanUI::Invalid, props.inspect) do
        BauplanUI.render(ui: :dropdown_menu, trigger: trigger, items: [{label: "Grid", **props}])
      end
    end
    [{checked: true}, {dialog: "edit"}, {data: {plan: "A"}}].each do |props|
      assert_raises(BauplanUI::Invalid, props.inspect) do
        BauplanUI.render(ui: :command, label: "Search", trigger: trigger, items: [{label: "Grid", **props}])
      end
    end
  end

  def test_overlay_owns_the_expanded_state_and_preserves_button_hooks
    trigger = {ui: :button, label: "Mix", data: {action: "mix#open"},
               aria: {controls: "unrelated", expanded: "true"}}
    doc = Nokogiri::HTML5.fragment(BauplanUI.render(ui: :sheet, title: "Mix", trigger: trigger,
      children: [{ui: :text, text: "Preview"}]))
    button = doc.at_css("[data-bpu-opener]")
    assert_equal "mix#open", button["data-action"]
    assert_equal "false", button["aria-expanded"]
    assert_equal doc.at_css("dialog")["id"], button["aria-controls"]
    assert_equal doc.at_css("dialog")["id"], button["commandfor"]
    flash = Nokogiri::HTML5.fragment(BauplanUI.render(ui: :toast, title: "Upload interrupted", tone: :danger))
    assert flash.at_css("[role=alert]")
    assert_empty flash.css("[data-bpu-opener]")
  end

  def test_server_opened_modals_need_no_trigger
    body = [{ui: :text, text: "Preview"}]
    %i[dialog drawer sheet].each do |kind|
      doc = Nokogiri::HTML5.fragment(BauplanUI.render(ui: kind, open: true, title: "Edit track",
        description: "Fix the highlighted fields.", children: body))
      panel = doc.at_css("dialog[open]")
      assert panel, kind
      assert_empty doc.css("[data-bpu-opener],[command=show-modal]")
      assert_nil panel["aria-label"]
      assert_equal "Edit track", doc.at_css("##{panel["aria-labelledby"]}").text
      assert_equal "Fix the highlighted fields.", doc.at_css("##{panel["aria-describedby"]}").text
      assert_equal panel["id"], doc.at_css("button[command=close]")["commandfor"]

      closed = Nokogiri::HTML5.fragment(BauplanUI.render(ui: kind, open: false, title: "Edit track", children: body))
      assert closed.at_css("dialog:not([open]):not([aria-describedby])")

      both = Nokogiri::HTML5.fragment(BauplanUI.render(ui: kind, open: true, title: "Edit track",
        trigger: {ui: :button, label: "Edit"}, children: body))
      assert both.at_css("dialog[open]")
      assert_equal both.at_css("dialog")["id"], both.at_css("button[command=show-modal]")["commandfor"]
      assert_equal "true", both.at_css("[data-bpu-opener]")["aria-expanded"] unless kind == :dialog

      error = assert_raises(BauplanUI::Invalid) { BauplanUI.render(ui: kind, title: "Edit track", children: body) }
      assert_equal "$.trigger", error.path
      assert_raises(BauplanUI::Invalid) { BauplanUI.render(ui: kind, open: "true", title: "Edit track", children: body) }
      assert_raises(BauplanUI::Invalid) do
        BauplanUI.render(ui: kind, open: true, title: "Edit track", trigger: {ui: :button, label: "Save", type: "submit"}, children: body)
      end
    end
    assert_raises(BauplanUI::Invalid) do
      BauplanUI.render(ui: :alert_dialog, open: true, title: "Remove?", description: "Gone.", confirm: "Remove")
    end
  end

  def test_safe_labels_and_unavailable_links
    unsafe = "<a>test</a>"
    doc = Nokogiri::HTML5.fragment(BauplanUI.render(ui: :context_menu, trigger: {ui: :button, label: unsafe},
      items: [{label: unsafe, href: "/studio", disabled: true}, {label: "Open", value: unsafe}]))
    assert_empty doc.css("a")
    assert_equal unsafe, doc.at_css("[aria-disabled=true]").text
    assert_equal unsafe, doc.css("[data-bpu-value]").last["data-bpu-value"]
  end
end
