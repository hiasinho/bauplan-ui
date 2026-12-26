# frozen_string_literal: true

require "minitest/autorun"
require "active_model"
require "action_view"
require "action_view/helpers"
require "nokogiri"
require_relative "../lib/bauplan_ui"

class ConditionalNestedTest < Minitest::Test
  class Drawing
    include ActiveModel::Model
    attr_accessor :id, :title, :details
    def persisted? = !!id
    def details_attributes=(values)
      self.details = values.map { |attributes| Drawing.new(attributes) }
    end
  end

  def setup
    @view = ActionView::Base.with_empty_template_cache.empty.extend(BauplanUI::Helper)
    @drawing = Drawing.new(details: [
      Drawing.new(id: 7, title: "West", details: [Drawing.new(id: %q{a"<&amp;}, title: "Door"), Drawing.new]),
      Drawing.new(id: 9, title: "East", details: [])
    ])
    @options = {model: @drawing, url: "/drawings", namespace: :main}
  end

  def fields(*children) = {ui: :fields_for, association: :details, children: children}
  def section(source, *children) = {ui: :conditional, source: source, checked: true, children: children}
  def render(tree, **options)
    Nokogiri::HTML5.fragment(@view.bauplan_ui_form(JSON.parse(tree.to_json), **@options, form_scope: :drawing, **options))
  end

  def test_rails_ids_stay_with_each_record_through_recipe_expansion
    BauplanUI.compose(:conditional_drawing_details, kind: :group,
      required_slots: {fields: %i[layout control group content]}) do |props|
      section("edit", *props[:fields])
    end
    @drawing.details.first.details.last.errors.add(:title, "is missing")
    title = {ui: :input, attribute: :title}
    inner = fields({ui: :error_summary}, title)
    tree = {ui: :conditional_drawing_details, fields: [fields(title, section("annotations", inner))]}
    doc = render(tree)
    native = @view.form_with(**@options, scope: :drawing) do |form|
      form.fields_for(:details) do |child|
        child.text_field(:title) + child.fields_for(:details) { |detail| detail.text_field(:title) }
      end
    end
    inputs = ->(fragment) { fragment.css('input[name^="drawing["]').map { |i| [i["name"], i["value"]] } }
    assert_equal inputs.call(Nokogiri::HTML5.fragment(native)), inputs.call(doc)
    ids = doc.css('input[name$="[id]"]')
    assert_equal %w[7 9], ids.select { |i| i.ancestors("fieldset").size == 1 }.map { |i| i["value"] }
    assert_equal 2, ids.first.ancestors("fieldset").size
    ids.each do |id|
      title_name = id["name"].sub(/\[id\]\z/, "[title]")
      assert id.parent.at_css(%(input[name="#{title_name}"]))
    end
    invalid = doc.at_css("fieldset fieldset input[aria-invalid=true]")
    assert_equal "##{invalid['id']}", doc.at_css(".bpu-error-summary a")["href"]
    assert_empty render(tree, include_id: false).css('input[name="drawing[details_attributes][0][id]"]')
  ensure
    BauplanUI.registry.delete("conditional_drawing_details")
    BauplanUI.recipes.delete("conditional_drawing_details")
  end

  def test_nested_recipes_can_deep_copy_bound_slots
    slots = {fields: %i[layout control group content]}
    BauplanUI.compose(:drawing_card, kind: :group, required_slots: slots) do |props|
      {ui: :card, children: props[:fields].deep_dup}
    end
    BauplanUI.compose(:drawing_panel, kind: :group, required_slots: slots) do |props|
      section("edit", {ui: :drawing_card, fields: props[:fields].deep_dup})
    end
    title = {ui: :input, attribute: :title}
    doc = render({ui: :drawing_panel, fields: [fields(title, section("annotations", fields(title)))]})
    ids = doc.css('fieldset input[name$="[id]"]')
    assert_equal [%q{a"<&amp;}, "7", "9"], ids.map { |i| i["value"] }
    assert_equal [2, 1, 1], ids.map { |i| i.ancestors("fieldset").length }
    ids.each do |id|
      title_name = id["name"].sub(/\[id\]\z/, "[title]")
      assert id.parent.at_css(%(input[name="#{title_name}"]))
    end
  ensure
    %w[drawing_card drawing_panel].each do |name|
      BauplanUI.registry.delete(name)
      BauplanUI.recipes.delete(name)
    end
  end

  def test_recipe_cannot_serialize_or_repeat_a_bound_record
    copy = ->(list) { JSON.parse(JSON.generate(list)) }
    BauplanUI.compose(:copy_drawing, kind: :group, required_slots: {fields: %i[layout control]}) do |props|
      section("edit", *copy.call(props[:fields]))
    end
    tree = {ui: :copy_drawing, fields: [fields({ui: :input, attribute: :title})]}
    assert_match(/deep_dup/, assert_raises(BauplanUI::Invalid) { render(tree) }.message)
    copy = ->(list) { list + list.deep_dup }
    assert_match(/once/, assert_raises(BauplanUI::Invalid) { render(tree) }.message)
  ensure
    BauplanUI.registry.delete("copy_drawing")
    BauplanUI.recipes.delete("copy_drawing")
  end

  def test_explicit_id_suppresses_automatic_id_inside_the_section
    doc = render(section("edit", fields({ui: :hidden_field, attribute: :id, value: "override"})))
    assert_equal %w[override override], doc.css('input[name$="[id]"]').map { |i| i["value"] }
    assert_equal 2, doc.css("fieldset input.bpu-hidden-field").length
  end

  def test_recipe_can_select_one_of_two_identical_groups_without_receiving_rails_markup
    BauplanUI.compose(:last_drawing_detail, kind: :group, required_slots: {fields: %i[layout content]}) do |props|
      groups = props[:fields].first[:children]
      assert_equal [{ui: "stack", children: []}] * 2, groups
      section("edit", groups.last.deep_dup)
    end
    doc = render({ui: :last_drawing_detail, fields: [fields({ui: :error_summary})]})
    assert_equal ["9"], doc.css('input[name$="[id]"]').map { |i| i["value"] }
    assert doc.at_css('fieldset input[name="drawing[details_attributes][1][id]"]')
  ensure
    BauplanUI.registry.delete("last_drawing_detail")
    BauplanUI.recipes.delete("last_drawing_detail")
  end
end
