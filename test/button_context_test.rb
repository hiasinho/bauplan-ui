# frozen_string_literal: true
require "minitest/autorun"
require "nokogiri"
require_relative "../lib/bauplan_ui"

# Repeated visible labels need a distinct accessible name and, sometimes, a description.
class ButtonContextTest < Minitest::Test
  EDIT = {ui: :button, label: "Edit", accessible_label: "Edit North studio", described_by: "north-status"}.freeze
  BODY = [{ui: :text, text: "Replace the north window."}].freeze

  def setup
    @registry, @recipes = BauplanUI.registry.dup, BauplanUI.recipes.dup
  end

  def teardown
    (BauplanUI.registry.keys - @registry.keys).each do |name|
      BauplanUI::View.remove_method("draw_#{name}") if BauplanUI::View.method_defined?("draw_#{name}", false)
    end
    BauplanUI.registry.replace(@registry)
    BauplanUI.recipes.replace(@recipes)
  end

  def parse(node) = Nokogiri::HTML5.fragment(BauplanUI.render(node))
  def names(control) = %w[aria-label aria-describedby].map { |name| control[name] }

  def rejected(node, path, code)
    assert_equal path, assert_raises(BauplanUI::Invalid) { BauplanUI.validate(node) }.path
    assert_equal [[code, path]], BauplanUI.diagnose(node).map { |issue| issue.values_at(:code, :path) }
  end

  def test_plain_buttons_keep_their_markup
    expected = '<button class="bpu-btn" data-variant="outline" data-size="md" type="button">' \
      '<span class="bpu-btn-body"><span>Edit</span></span></button>'
    assert_equal expected, BauplanUI.render(ui: :button, label: "Edit")
    icon = parse(ui: :button, label: "Edit room", icon: :pencil, icon_only: true).at_css("button")
    assert_equal ["Edit room", nil, nil], [icon["title"], *names(icon)]
    assert_equal "Edit room", icon.at_css(".bpu-sr").text
  end

  def test_context_reaches_every_kind_of_button
    {
      plain: {}, link: {href: "/rooms/1/edit"}, mutation: {href: "/rooms/1", method: :delete},
      stimulus: {action: "rooms#edit"}, submit: {type: :submit, name: "commit", value: "edit"}, reset: {type: :reset},
      disabled: {disabled: true}, disabled_link: {href: "/rooms/1/edit", disabled: true}, loading: {loading: true},
      pressed: {pressed: true}, icons: {icon: :pencil, trailing: :check}, aria: {aria: {keyshortcuts: "e"}}
    }.each do |kind, props|
      assert_empty BauplanUI.diagnose(EDIT.merge(props)), kind
      control = parse(EDIT.merge(props)).at_css(".bpu-btn")
      assert_equal kind == :link ? "a" : "button", control.name, kind
      assert_equal ["Edit North studio", "north-status"], names(control), kind
      assert_equal "Edit", control.text, kind
      assert_nil control["title"], kind
      assert_equal %i[disabled disabled_link loading].include?(kind), control.key?("disabled"), kind
    end
  end

  def test_the_accessible_name_contains_the_visible_label
    ["Edit", "edit north studio", "North studio: EDIT", "Please  edit\nroom"].each do |name|
      assert_empty BauplanUI.diagnose(ui: :button, label: "Edit", accessible_label: name), name
    end
    assert_empty BauplanUI.diagnose(ui: :button, label: "Save\u00a0 draft", accessible_label: "Save draft of A-101")
    assert_empty BauplanUI.diagnose(ui: :button, label: "編集", accessible_label: "北スタジオを編集する")
    assert_empty BauplanUI.diagnose(ui: :button, label: "Schließen", accessible_label: "Plan SCHLIESSEN")
    ["Change North studio", "Ed it"].each do |name|
      rejected({ui: :button, label: "Edit", accessible_label: name}, "$.accessible_label", "component_rule")
    end
    rejected({ui: :button, label: "Edit room", accessible_label: "Edit north room"}, "$.accessible_label", "component_rule")
    nested = {ui: :cluster, children: [EDIT, EDIT.merge(accessible_label: "Rename")]}
    rejected(nested, "$.children[1].accessible_label", "component_rule")
  end

  def test_types_and_reserved_attributes_stay_strict
    rejected({ui: :button, label: "Edit", accessible_label: " "}, "$.accessible_label", "invalid_value")
    ["", "one two", 4, ["one"]].each do |id|
      rejected({ui: :button, label: "Edit", described_by: id}, "$.described_by", "invalid_value")
    end
    {label: "Edit room", describedby: "note"}.each do |key, value|
      rejected({ui: :button, label: "Edit", aria: {key => value}}, "$.aria.#{key}", "reserved_attribute")
    end
    %i[accessible_label described_by].each do |key|
      rejected({ui: :link, label: "Edit", href: "/", key => "edit"}, "$.#{key}", "unknown_property")
    end
  end

  # The label of an icon-only button is already its accessible name and its title.
  def test_icon_only_buttons_take_a_description_but_no_second_name
    icon = {ui: :button, label: "Edit North studio", icon: :pencil, icon_only: true}
    rejected(icon.merge(accessible_label: "Edit North studio now"), "$.accessible_label", "rule_violation")
    assert_equal [nil, "north-status"], names(parse(icon.merge(described_by: "north-status")).at_css("button"))
    assert_empty BauplanUI.diagnose(EDIT.merge(icon: :pencil, icon_only: false))
  end

  def test_overlay_triggers_keep_their_own_relationships
    items = [{label: "Rename"}]
    {
      popover: {children: BODY}, hover_card: {children: BODY}, tooltip: {text: "Level two"},
      dropdown_menu: {items: items}, context_menu: {items: items}, toast: {title: "Saved"},
      command: {label: "Find", items: items}, dialog: {title: "Plans", children: BODY},
      drawer: {title: "Plans", children: BODY}, sheet: {title: "Plans", children: BODY},
      alert_dialog: {title: "Remove?", description: "Gone for good.", confirm: "Remove"}
    }.each do |overlay, props|
      node = {ui: overlay, trigger: EDIT, **props}
      assert_empty BauplanUI.diagnose(node), overlay
      doc = parse(node)
      trigger = doc.at_css('button[aria-label="Edit North studio"]')
      described = trigger["aria-describedby"].split
      assert_equal "north-status", described.shift, overlay
      if overlay == :tooltip
        assert_equal ["Level two"], described.map { |id| doc.at_css("[id='#{id}']").text }
      else
        assert_empty described, overlay
        target = trigger["commandfor"] || trigger["aria-controls"]
        assert doc.at_css("[id='#{target}']"), overlay
      end
      rejected(node.merge(trigger: EDIT.merge(accessible_label: "Rename")), "$.trigger.accessible_label", "component_rule")
    end
    plain = parse(ui: :tooltip, text: "Level two", trigger: {ui: :button, label: "Edit"})
    assert_equal plain.at_css("[role=tooltip]")["id"], plain.at_css("button")["aria-describedby"]
  end

  def test_recipes_forward_and_check_the_context
    BauplanUI.compose(:room_edit, kind: :action, required: {room: :text, name: :text}, optional: {note: :id}) do |n|
      {ui: :button, label: "Edit", accessible_label: n[:name], described_by: n[:note], href: "/rooms/1/edit"}.compact
    end
    node = {ui: :room_edit, room: "North", name: "Edit North studio", note: "north-status"}
    assert_empty BauplanUI.diagnose(node)
    assert_equal ["Edit North studio", "north-status"], names(parse(node).at_css("a"))
    error = assert_raises(BauplanUI::Invalid) { BauplanUI.validate(node.merge(name: "Rename North")) }
    assert_match(/accessible_label\z/, error.path)
    assert_match(/must contain the visible label "Edit"/, error.message)
    assert_equal ["component_rule"], BauplanUI.diagnose(node.merge(name: "Rename North")).map { |issue| issue[:code] }
  end

  def test_repeated_buttons_are_told_apart_and_references_are_linted
    rooms = {"north" => "North studio", "south" => "South studio"}
    rows = rooms.flat_map do |id, name|
      [{ui: :text, id: "#{id}-status", text: "#{name} needs review"},
       {ui: :button, label: "Edit", accessible_label: "Edit #{name}", described_by: "#{id}-status"}]
    end
    tree = {ui: :stack, children: rows}
    controls = parse(tree).css("button")
    assert_equal ["Edit"], controls.map(&:text).uniq
    assert_equal rooms.values.map { |name| "Edit #{name}" }, controls.map { |control| control["aria-label"] }
    assert_empty BauplanUI.lint(tree, document: true)
    missing = BauplanUI.lint({ui: :stack, children: rows.drop(1)}, document: true)
    assert_equal [%w[missing_reference north-status]], missing.map { |issue| issue.values_at(:code, :id) }
  end

  def test_text_is_escaped_once
    label = %q(Edit "A&B" <plan> &amp;)
    control = parse(ui: :button, label: "Edit", accessible_label: label).at_css("button")
    assert_equal label, control["aria-label"]
  end

  def test_contract_and_schema_publish_the_props
    contract = BauplanUI.contract(:button, compact: true)
    assert_equal %i[text id], contract[:optional].values_at(:accessible_label, :described_by)
    button = BauplanUI.schema(:button).fetch("$defs").fetch("button")
    assert_equal [{"$ref" => "#/$defs/Text"}, {"$ref" => "#/$defs/Id"}],
      button["properties"].values_at("accessible_label", "described_by")
    icon = button["allOf"].find { |rule| rule.dig("if", "required") == ["icon_only"] }
    assert_equal false, icon.dig("then", "properties", "accessible_label")
  end
end
