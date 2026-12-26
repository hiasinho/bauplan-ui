# frozen_string_literal: true

require "minitest/autorun"
require "nokogiri"
require "action_view"
require "action_view/helpers"
require "active_model"
require_relative "../lib/bauplan_ui"

class ConditionalTest < Minitest::Test
  class Order
    include ActiveModel::Model
    attr_accessor :gift, :note, :delivery
    def self.model_name = ActiveModel::Name.new(self, nil, "Order")
  end

  TEXT = {ui: :text, text: "Details"}.freeze

  def section(**props) = {ui: :conditional, source: "toggle", checked: true, children: [TEXT]}.merge(props)
  def fragment(tree) = Nokogiri::HTML5.fragment(BauplanUI.render(JSON.parse(tree.to_json), scope: "t"))

  def invalid(path, tree)
    error = assert_raises(BauplanUI::Invalid) { BauplanUI.validate(tree) }
    assert_equal path, error.path, error.message
    error
  end

  def test_server_markup_is_an_open_enabled_fieldset
    doc = fragment(section(legend: "Gift <b>", id: "gift", data: {"note" => "a&amp;b"}, aria: {roledescription: "Gift"}, gap: "sm"))
    set = doc.at_css('fieldset.bpu-conditional#gift[data-bpu-source="toggle"][data-bpu-checked="true"][aria-roledescription="Gift"]')
    assert set
    assert_nil set["hidden"]
    assert_nil set["disabled"]
    assert_nil set["data-bpu-equals"]
    assert_equal "a&amp;b", set["data-note"]
    assert_equal "Gift <b>", set.at_css("> legend").text
    assert set.at_css('> .bpu-stack[data-gap="sm"] > p')
    assert_nil fragment(section).at_css("legend")
  end

  def test_false_and_empty_predicates_survive_rendering
    assert_equal "false", fragment(section(checked: false)).at_css("fieldset")["data-bpu-checked"]
    tree = section(equals: "").except(:checked)
    assert_equal "", fragment(tree).at_css("fieldset")["data-bpu-equals"]
    assert_nil fragment(tree).at_css("fieldset")["data-bpu-checked"]
  end

  def test_exactly_one_typed_predicate_and_a_nonempty_body
    invalid("$.checked", section.except(:checked))
    invalid("$.equals", section(equals: "a"))
    invalid("$.equals", section(checked: false, equals: "a"))
    invalid("$.checked", section(checked: "true"))
    invalid("$.equals", section(equals: 1).except(:checked))
    invalid("$.source", section.except(:source))
    invalid("$.source", section(source: "two words"))
    invalid("$.children", section(children: []))
    invalid("$.disabled", section(disabled: true))
    invalid("$.data.bpu-source", section(data: {"bpu-source" => "x"}))
  end

  def test_a_source_in_the_tree_must_answer_the_predicate
    options = [{value: "a", label: "A"}]
    toggles = [{ui: :checkbox, label: "T"}, {ui: :switch, label: "T"}, {ui: :toggle, label: "T"}]
    values = [{ui: :input, label: "T"}, {ui: :textarea, label: "T"}, {ui: :native_select, label: "T", options: options},
              {ui: :select, label: "T", options: {"a" => "A"}}, {ui: :field, label: "T"}]
    equals = {ui: :conditional, source: "toggle", equals: "a", children: [TEXT]}
    [[toggles, section, equals], [values, equals, section]].each do |controls, good, bad|
      controls.each do |control|
        source = control.merge(id: "toggle")
        assert BauplanUI.validate(ui: :stack, children: [source, good]), control[:ui]
        # Order in the tree does not matter.
        invalid("$.children[0].source", ui: :stack, children: [bad, source])
      end
    end
    [{ui: :combobox, id: "toggle", label: "C", options: options},
     {ui: :multi_select, id: "toggle", label: "M", name: "m[]", options: options},
     {ui: :text, id: "toggle", text: "No control"}].each do |source|
      [section, equals].each { |node| invalid("$.children[1].source", ui: :stack, children: [source, node]) }
    end
    inside = section(children: [{ui: :cluster, children: [{ui: :checkbox, id: "toggle", label: "T"}]}])
    invalid("$.source", inside)
  end

  def test_a_radio_group_answers_equals_but_not_checked
    group = {ui: :radio_group, id: "toggle", label: "R", name: "r", options: [{value: "a", label: "A"}]}
    by_value = section(equals: "a").except(:checked)
    # Before and after the source, with and without a selection, enabled or not.
    [group, group.merge(value: "a"), group.merge(disabled: true)].each do |source|
      assert BauplanUI.validate(ui: :stack, children: [source, by_value])
      assert BauplanUI.validate(ui: :stack, children: [by_value, source])
    end
    [true, false].each do |checked|
      error = invalid("$.children[1].source", ui: :stack, children: [group, section(checked: checked)])
      assert_includes error.message, "checkbox or switch"
    end
    invalid("$.source", section(equals: "a", children: [group]).except(:checked))
    doc = fragment(ui: :stack, children: [group, by_value])
    assert_equal 1, doc.css('fieldset.bpu-radio-group#toggle input[type=radio][name="r"][value="a"]').size
    assert_empty doc.css('input[type=radio][id]')
  end

  def test_nests_inside_layout_groups_and_recipes
    BauplanUI.compose(:gift_fields_test, kind: :group) do |_|
      {ui: :conditional, source: "toggle", checked: true, children: [TEXT]}
    end
    inner = {ui: :conditional, source: "kind", equals: "a", children: [{ui: :gift_fields_test}]}
    tree = {ui: :card, children: [{ui: :checkbox, id: "toggle", label: "T"}, {ui: :input, id: "kind", label: "K"},
      {ui: :fieldset, label: "F", children: [section(children: [inner])]}]}
    assert_equal 3, fragment(tree).css("fieldset.bpu-conditional").size
    assert_empty BauplanUI.lint(tree, document: true)
  end

  def test_schema_states_the_exclusive_predicate
    definition = BauplanUI.schema("conditional").fetch("$defs").fetch("conditional")
    assert_equal %w[ui source children], definition["required"]
    assert_equal 1, definition.dig("properties", "children", "minItems")
    checks = definition.fetch("allOf")
    assert_equal [["checked"], ["equals"]], checks[0]["anyOf"].map { |c| c["required"] }
    assert_equal [true, false], checks.drop(1).map { |c| c.dig("if", "properties", "checked", "const") }
    assert(checks.drop(1).all? { |c| c.dig("then", "properties", "equals") == false })
  end

  def test_rails_bound_radio_group_is_a_source_by_its_inferred_id
    view = ActionView::Base.with_empty_template_cache.empty.extend(BauplanUI::Helper)
    def view.protect_against_forgery? = false
    tree = {ui: :stack, children: [
      {ui: :radio_group, attribute: :delivery, options: %w[post courier]},
      {ui: :conditional, source: "order_delivery", equals: "courier", children: [{ui: :input, name: "slot", label: "Slot"}]}
    ]}
    doc = Nokogiri::HTML5.fragment(view.bauplan_ui_form(tree, model: Order.new(delivery: "courier"), url: "/orders"))
    assert_equal "courier", doc.at_css('fieldset.bpu-radio-group#order_delivery input[checked][name="order[delivery]"]')["value"]
    assert doc.at_css('fieldset.bpu-conditional[data-bpu-source="order_delivery"][data-bpu-equals="courier"]')
    assert_empty doc.css("fieldset.bpu-conditional[disabled], fieldset.bpu-conditional[hidden]")
  end

  def test_rails_bound_controls_and_form_context
    view = ActionView::Base.with_empty_template_cache.empty.extend(BauplanUI::Helper)
    def view.protect_against_forgery? = false
    order = Order.new(gift: false, note: "Keep me", delivery: "post")
    tree = {ui: :stack, children: [
      {ui: :checkbox, attribute: :gift},
      {ui: :conditional, source: "order_gift", checked: true, children: [{ui: :textarea, attribute: :note}]},
      {ui: :select, attribute: :delivery, options: %w[post courier]},
      {ui: :conditional, source: "order_delivery", equals: "courier", children: [{ui: :input, name: "slot", label: "Slot"}]}
    ]}
    doc = Nokogiri::HTML5.fragment(view.bauplan_ui_form(tree, model: order, url: "/orders"))
    note = doc.at_css('fieldset.bpu-conditional textarea[name="order[note]"]#order_note')
    assert_equal "Keep me", note.text
    assert_empty doc.css("fieldset[disabled], fieldset[hidden]")
    # The unchecked fallback sits outside the section and keeps submitting.
    assert doc.at_css('input[type=hidden][name="order[gift]"][value="0"]')
    assert doc.at_css("input#order_gift[type=checkbox]")
    error = assert_raises(BauplanUI::Invalid) do
      view.bauplan_ui_form({ui: :stack, children: [{ui: :checkbox, attribute: :gift},
        {ui: :conditional, source: "order_gift", equals: "1", children: [TEXT]}]}, model: order, url: "/orders")
    end
    assert_equal "$.children[1].source", error.path
  end
end
