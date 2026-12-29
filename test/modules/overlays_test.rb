# frozen_string_literal: true

require "minitest/autorun"
require "nokogiri"
require "i18n"
require_relative "../../lib/bauplan_ui"

class OverlaysTest < Minitest::Test
  CATALOG = JSON.parse(File.read(File.join(BauplanUI::ROOT, "catalog/overlays.json")))

  def test_catalog_examples_and_relationships
    expected = %w[alert_dialog drawer sheet popover hover_card tooltip dropdown_menu context_menu menubar command toast]
    assert_equal expected.sort, CATALOG.keys.sort
    CATALOG.each do |name, entry|
      [entry.fetch("example"), *entry.fetch("variants").values].each do |node|
        if %w[dropdown_menu alert_dialog].include?(name) && node.fetch("ui") == "cluster"
          menu, target = node.fetch("children").sort_by { |child| child.fetch("ui") == "dropdown_menu" ? 0 : 1 }
          assert_equal "dropdown_menu", menu.fetch("ui")
          assert_includes [menu, target].map { |child| child.fetch("ui") }, name
          assert_includes %w[dialog alert_dialog form], target.fetch("ui")
          key = target.fetch("ui") == "form" ? "form" : "dialog"
          assert_includes menu.fetch("items").map { |item| item[key] }, target.fetch("id")
        else
          assert_equal name, node.fetch("ui")
        end
        doc = Nokogiri::HTML5.fragment(BauplanUI.render(node, scope: "demo"))
        assert_empty doc.css("[style]")
        doc.css("button[form]").each do |button|
          assert_equal "submit", button["type"]
          assert_equal 1, doc.css("form##{button['form']}").length
        end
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
  end

  ARCHIVE = {ui: :alert_dialog, id: "archive", title: "Archive drawing?", description: "It leaves the current set.",
             confirm: "Archive drawing", tone: :danger, accept: {action: "drawings#archive"}}.freeze

  def test_alert_dialog_opens_from_a_trigger_a_menu_or_the_server
    [true, false].each do |open|
      doc = Nokogiri::HTML5.fragment(BauplanUI.render(**ARCHIVE, open: open))
      root = doc.at_css("#archive[data-bpu-overlay=alert_dialog]")
      assert_equal ["dialog"], root.element_children.map(&:name), "no empty trigger"
      panel = root.at_css("> dialog[role=alertdialog]")
      assert_equal open, panel.key?("open")
      assert_equal "Archive drawing?", doc.at_css("##{panel["aria-labelledby"]}").text
      assert_equal "It leaves the current set.", doc.at_css("##{panel["aria-describedby"]}").text
      cancel, confirm = panel.css("button").to_a
      assert_equal ["Cancel", panel["id"], "close"], [cancel.text, cancel["commandfor"], cancel["command"]]
      assert_equal ["Archive drawing", "click->drawings#archive", nil], [confirm.text, confirm["data-action"], confirm["commandfor"]]
      assert_empty doc.css("[data-bpu-opener],[command=show-modal]")
    end

    trigger = {ui: :button, label: "Archive"}
    {nil => "false", false => "false", true => "true"}.each do |open, expanded|
      doc = Nokogiri::HTML5.fragment(BauplanUI.render(**ARCHIVE, trigger: trigger, **{open: open}.compact))
      opener = doc.at_css("[data-bpu-opener][command=show-modal]")
      assert_equal [expanded, doc.at_css("dialog")["id"]], [opener["aria-expanded"], opener["commandfor"]]
      assert_equal open == true, doc.at_css("dialog").key?("open")
    end

    error = assert_raises(BauplanUI::Invalid) { BauplanUI.render(**ARCHIVE) }
    assert_equal "$.trigger", error.path
    [{open: "true"}, {open: nil}, {open: false, trigger: {ui: :button, label: "Save", type: "submit"}},
     {open: false, accept: {disabled: true}}].each do |props|
      assert_raises(BauplanUI::Invalid, props.inspect) { BauplanUI.render(**ARCHIVE, **props) }
    end
  end

  # Every phrase this module supplies itself, in its own locale so no other test sees it.
  def test_built_in_words_are_translated_and_authored_words_win
    I18n.backend.store_translations(:"x-overlays", bauplan_ui: {
      alert_dialog: {cancel: "Abbrechen & zurück"}, drawer: {close: "Schublade schließen"}, sheet: {close: "Blatt schließen"},
      command: {close: "Suche schließen", empty: "Keine Treffer"}, toast: {dismiss: "Ausblenden"}
    })
    trigger = {ui: :button, label: "Open"}
    body = [{ui: :text, text: "West elevation"}]
    command = {ui: :command, label: "Search", trigger: trigger, items: [{label: "Plans"}]}
    phrases = lambda do |node, selector|
      Nokogiri::HTML5.fragment(BauplanUI.render(node)).css(selector).map(&:text)
    end
    dismiss = "[data-bpu-overlay-dismiss]"
    cases = [
      [ARCHIVE.merge(open: false), dismiss, ["Cancel"], ["Abbrechen & zurück"]],
      [ARCHIVE.merge(open: false, cancel: "Keep it"), dismiss, ["Keep it"], ["Keep it"]],
      [{ui: :drawer, open: false, title: "Edit", children: body}, dismiss, ["Close"], ["Schublade schließen"]],
      [{ui: :sheet, open: false, title: "Edit", children: body}, dismiss, ["Close"], ["Blatt schließen"]],
      [command, "#{dismiss},.bpu-command-empty", ["Close", "No results"], ["Suche schließen", "Keine Treffer"]],
      [command.merge(empty: "Nothing here"), ".bpu-command-empty", ["Nothing here"], ["Nothing here"]],
      [{ui: :toast, title: "Saved"}, dismiss, ["Dismiss"], ["Ausblenden"]]
    ]
    enforced, I18n.enforce_available_locales = I18n.enforce_available_locales, false
    cases.each do |node, selector, english, translated|
      assert_equal english, phrases.call(node, selector)
      assert_equal translated, I18n.with_locale(:"x-overlays") { phrases.call(node, selector) }
      assert_equal english, I18n.with_locale(:"x-untranslated") { phrases.call(node, selector) }
    end
  ensure
    I18n.enforce_available_locales = enforced unless enforced.nil?
    I18n.backend.translations.delete(:"x-overlays")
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
