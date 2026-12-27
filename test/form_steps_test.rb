# frozen_string_literal: true

require "minitest/autorun"
require "nokogiri"
require "i18n"
require "active_model"
require "action_view"
require "action_view/helpers"
require_relative "../lib/bauplan_ui"

class FormStepsTest < Minitest::Test
  class Brief
    include ActiveModel::Model
    attr_accessor :title, :address, :email
    validates :title, :address, presence: true
    def self.model_name = ActiveModel::Name.new(self, nil, "Brief")
  end

  TEXT = {ui: :text, text: "Details"}.freeze
  SAVE = {ui: :button, type: :submit, label: "Send"}.freeze

  def steps(*titles, children: [TEXT]) = titles.map { |title| {title: title, children: children} }

  def node(**props) = {ui: :form_steps, steps: steps("Project", "Site", "Contact"), actions: [SAVE]}.merge(props)

  def fragment(tree) = Nokogiri::HTML5.fragment(BauplanUI.render(JSON.parse(tree.to_json), scope: "t"))

  def invalid(path, tree)
    error = assert_raises(BauplanUI::Invalid) { BauplanUI.validate(tree) }
    assert_equal path, error.path, error.message
    error
  end

  def view = ActionView::Base.with_empty_template_cache.empty.extend(BauplanUI::Helper)

  def test_server_markup_shows_every_step_and_the_final_action
    doc = fragment(node(id: "brief", data: {note: "a"}, aria: {live: "off"}))
    root = doc.at_css("div.bpu-form-steps#brief")
    assert root.key?("data-bpu-steps")
    assert_equal ["1", "a", "off"], %w[data-bpu-current data-note aria-live].map { |key| root[key] }
    parts = root.css("> [data-bpu-step]")
    assert_equal %w[Project Site Contact], parts.map { |step| step["aria-label"] }
    assert_equal ["group"], parts.map { |step| step["role"] }.uniq
    assert_equal ["Step 1 of 3", "Step 2 of 3", "Step 3 of 3"], parts.map { |step| step.at_css("[data-bpu-step-count]").text }
    titles = parts.map { |step| step.at_css("[data-bpu-step-title]") }
    assert_equal ["-1"], titles.map { |title| title["tabindex"] }.uniq
    assert_equal "Step 2 of 3 Site", titles[1].text
    # One hidden wrapper is the only thing a browser without JavaScript does not show.
    assert_equal ["bpu-form-steps-controls"], doc.css("[hidden]").map { |el| el["class"] }
    controls = root.at_css("[data-bpu-step-controls]")
    assert_equal %w[Back Next], controls.css("> button[type=button]").map { |button| button.text.strip }
    assert controls.at_css("> [data-bpu-step-back] + [data-bpu-step-next]")
    assert_equal ["Send"], root.css("[data-bpu-step-actions] > button[type=submit]").map { |button| button.text.strip }
    assert_empty doc.css("form, [disabled], [style], [name]")
  end

  def test_no_generated_ids_can_change_between_renders
    assert_empty fragment(node).css("[id]")
    refute fragment(node).at_css("[data-bpu-steps]").key?("id")
  end

  def test_progress_is_decorative_and_linear_in_the_number_of_steps
    tracks = fragment(node).css("progress")
    assert_equal [%w[3 1 true], %w[3 2 true], %w[3 3 true]], tracks.map { |bar| %w[max value aria-hidden].map { |key| bar[key] } }
    many = fragment(node(steps: steps(*("A".."EZ")), current: 120))
    assert_equal ("A".."EZ").count, many.css("progress").size
  end

  def test_current_and_labels
    doc = fragment(node(current: 3, back_label: "Return <b>", next_label: "Continue"))
    assert_equal "3", doc.at_css("[data-bpu-steps]")["data-bpu-current"]
    assert_equal "Return <b>", doc.at_css("[data-bpu-step-back]").text.strip
    assert_equal "Continue", doc.at_css("[data-bpu-step-next]").text.strip
    assert_empty doc.css("[data-bpu-step][hidden]"), "the server never hides a step"
    title = fragment(node(steps: steps("A <i> & B", "C"))).at_css("[data-bpu-step]")
    assert_equal "A <i> & B", title["aria-label"]
    assert_equal "Step 1 of 2 A <i> & B", title.at_css("h2").text
  end

  def test_shape_is_checked_before_rendering
    invalid("$.steps", node.except(:steps))
    invalid("$.steps", node(steps: []))
    assert_includes invalid("$.steps", node(steps: steps("Only"))).message, "at least 2"
    invalid("$.steps[1].children", node(steps: [*steps("A"), {title: "B", children: []}]))
    invalid("$.steps[0].children", node(steps: [{title: "A"}, *steps("B")]))
    invalid("$.steps[0].title", node(steps: steps(" ", "B")))
    invalid("$.steps[0].hint", node(steps: [{title: "A", children: [TEXT], hint: "x"}, *steps("B")]))
    invalid("$.actions", node.except(:actions))
    invalid("$.actions", node(actions: []))
    invalid("$.actions[0]", node(actions: [TEXT]))
    [0, -1, 4, "2", 1.0].each { |value| invalid("$.current", node(current: value)) }
    assert_includes invalid("$.current", node(current: 4)).message, "from 1 to 3"
    invalid("$.back_label", node(back_label: ""))
    invalid("$.data.bpu-current", node(data: {"bpu-current" => "2"}))
    invalid("$.class", node(class: "x"))
  end

  def test_steps_hold_every_body_kind_but_no_form_or_other_steps
    media = BauplanUI.registry.find { |_, spec| spec[:kind] == :media }.first
    children = [TEXT, {ui: :stack, children: [TEXT]}, {ui: :card, children: [TEXT]}, {ui: :input, label: "A"}, SAVE,
                BauplanUI.example(media)]
    assert BauplanUI.validate(node(steps: steps("A", "B", children: children)))
    form = {ui: :form, url: "/a", method: :post, children: [TEXT]}
    [form, node].each do |inner|
      invalid("$.steps[0].children[0]", node(steps: steps("A", "B", children: [inner])))
      invalid("$.steps[0].children[0].children[0]", node(steps: steps("A", "B", children: [{ui: :card, children: [inner]}])))
    end
    # Independent siblings stay valid, before and after.
    assert BauplanUI.validate(ui: :stack, children: [form, node, form.merge(children: [node]), form])
  end

  def test_an_ordinary_form_owns_all_fields
    fields = %w[title address].map { |name| {title: name.capitalize, children: [{ui: :input, name: name, label: name, required: true}]} }
    upload = {title: "Drawing", children: [{ui: :file_upload, name: "drawing", label: "Drawing"}]}
    tree = {ui: :form, url: "/briefs", method: :post, children: [node(steps: [*fields, upload])]}
    form = fragment(tree).at_css("form")
    assert_equal "multipart/form-data", form["enctype"]
    assert_equal %w[title address drawing], form.css("input[name]").map { |input| input["name"] }
    assert_empty BauplanUI.lint(tree, document: true)
    assert_equal 1, Nokogiri::HTML5.fragment(view.bauplan_ui(tree)).css("form [data-bpu-steps]").size
  end

  def test_model_binding_reaches_steps_and_redisplays_errors
    brief = Brief.new(title: "West studio", address: "")
    refute brief.valid?
    tree = {ui: :stack, children: [{ui: :error_summary}, node(id: "brief-steps", steps: [
      {title: "Project", children: [{ui: :input, attribute: :title}]},
      {title: "Site", children: [{ui: :card, children: [{ui: :input, attribute: :address}]}]}
    ])]}
    doc = Nokogiri::HTML5.fragment(view.bauplan_ui_form(tree, model: brief, url: "/briefs"))
    assert_equal 1, doc.css("form").size
    title, address = doc.css("[data-bpu-step]").map { |step| step.at_css("input") }
    assert_equal ["brief[title]", "West studio", nil], %w[name value aria-invalid].map { |key| title[key] }
    assert_equal ["brief[address]", "brief_address", "true"], %w[name id aria-invalid].map { |key| address[key] }
    assert_equal "#brief_address", doc.at_css(".bpu-error-summary a")["href"]
    assert_empty BauplanUI.lint_html(doc.to_html, document: false)

    html = view.form_with(model: brief, url: "/briefs", builder: BauplanUI::FormBuilder) do |f|
      f.bauplan_ui(tree[:children].last)
    end
    assert_equal 2, Nokogiri::HTML5.fragment(html).css("form [data-bpu-step] input[name^=brief]").size
  end

  def test_a_form_inside_a_bound_step_is_rejected
    tree = node(steps: steps("A", "B", children: [{ui: :form, url: "/a", method: :post, children: [TEXT]}]))
    error = assert_raises(BauplanUI::Invalid) { view.bauplan_ui_form(tree, model: Brief.new, url: "/briefs") }
    assert_includes error.message, "nested"
  end

  def test_built_in_words_are_translated
    backend = I18n.backend
    I18n.backend = I18n::Backend::Simple.new
    I18n.backend.store_translations(:de, bauplan_ui: {form_steps: {back: "Zurück", next: "Weiter", step: "%{total} Schritte, Nr. %{step}"}})
    I18n.config.clear_available_locales_set
    I18n.with_locale(:de) do
      doc = fragment(node)
      assert_equal %w[Zurück Weiter], doc.css("[data-bpu-step-controls] button").map { |button| button.text.strip }
      assert_equal "3 Schritte, Nr. 2", doc.css("[data-bpu-step-count]")[1].text
      assert_equal "Los", fragment(node(next_label: "Los")).at_css("[data-bpu-step-next]").text.strip
    end
  ensure
    I18n.backend = backend
    I18n.config.clear_available_locales_set
  end

  def test_schema_and_catalog
    definition = BauplanUI.schema("form_steps").fetch("$defs").fetch("form_steps")
    assert_equal %w[ui steps actions].sort, definition["required"].sort
    assert_equal 2, definition.dig("properties", "steps", "minItems")
    assert_equal 1, definition.dig("properties", "steps", "items", "properties", "children", "minItems")
    assert_equal "integer", definition.dig("properties", "current", "type")
    entry = BauplanUI.catalog.fetch("form_steps")
    form = {ui: :form, url: "/briefs", method: :post, children: [entry.fetch("example")]}
    assert_empty BauplanUI.lint(form, document: true)
    entry.fetch("variants").each { |name, tree| assert_empty BauplanUI.lint(tree, document: true), name }
  end
end
