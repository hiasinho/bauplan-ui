# frozen_string_literal: true

require "minitest/autorun"
require "active_model"
require "action_view"
require "action_view/helpers"
require_relative "../lib/bauplan_ui"

class ExternalFormTest < Minitest::Test
  Review = Struct.new(:title, :notes, :priority)
  FIELDS = {
    "input" => {ui: :input, label: "Review title", name: "review[title]"},
    "textarea" => {ui: :textarea, label: "Review notes", name: "review[notes]"},
    "select" => {ui: :native_select, label: "Review priority", name: "review[priority]",
      options: [{value: "standard", label: "Standard"}]}
  }.freeze

  def test_catalog_example_uses_real_sibling_forms_and_references
    tree = BauplanUI.catalog.fetch("input").fetch("variants").fetch("Fields for a sibling form")
    assert_empty BauplanUI.lint(tree, document: true)
    doc = Nokogiri::HTML5.fragment(BauplanUI.render(tree))
    assert_controls(doc, physical: "drawing-metadata", owner: "drawing-review")
    assert_empty doc.css("form form")
    assert_equal 2, doc.css("form").size
    assert_nil doc.at_css("#drawing-title")["form"]
  end

  def test_bound_helpers_pass_form_without_changing_rails_names_values_or_style
    view = ActionView::Base.with_empty_template_cache.empty
    html = view.render(inline: <<~ERB, locals: {review: Review.new("Sheet A-101", "Shift the window", "standard")})
      <%= form_with model: review, scope: :review, id: "drawing-edit", url: "/drawings",
            builder: BauplanUI::FormBuilder do |f| %>
        <%= f.input :title, label: "Review title", form: "review-save" %>
        <%= f.textarea :notes, label: "Review notes", form: "review-save" %>
        <%= f.native_select :priority, label: "Review priority", options: [["Standard", "standard"]], form: "review-save" %>
        <%= f.select :priority, id: "review-priority-alias", label: "Alias priority", options: [["Standard", "standard"]], form: "review-preview" %>
      <% end %>
      <%= form_with id: "review-save", url: "/reviews" do |f| %><%= f.submit "Send review" %><% end %>
      <%= form_with id: "review-preview", url: "/previews" do |f| %><%= f.submit "Preview review" %><% end %>
    ERB
    assert_empty BauplanUI.lint_html(html)
    doc = Nokogiri::HTML5.fragment(html)
    assert_controls(doc, physical: "drawing-edit", owner: "review-save")
    assert_equal "Sheet A-101", doc.at_css("#review_title")["value"]
    assert_equal "Shift the window", doc.at_css("#review_notes").text
    assert_equal "standard", doc.at_css("#review_priority option[selected]")["value"]
    assert doc.at_css('.bpu-input select#review-priority-alias[form="review-preview"] option[selected]')
  end

  def test_form_requires_an_id_and_lint_reports_the_target_and_authored_path
    FIELDS.each_value do |props|
      ["", "two ids", true].each do |bad|
        assert_equal "$.form", assert_raises(BauplanUI::Invalid) { BauplanUI.validate(props.merge(form: bad)) }.path
      end
      field = props.merge(form: "review")
      assert_equal [%w[missing_reference warning $.form review]], issue_details(BauplanUI.lint(field))
      assert_equal [%w[missing_reference error $.form review]], issue_details(BauplanUI.lint(field, document: true))
      assert_equal [%w[invalid_target error $.children[1].form review]], issue_details(BauplanUI.lint(
        {ui: :stack, children: [{ui: :text, id: "review", text: "Not a form"}, field]}, document: true))
    end
  end

  def test_other_controls_do_not_gain_the_prop_and_select_values_still_must_be_unique
    invalid = {ui: :input_group, label: "Width", suffix: "mm", form: "review"}
    assert_equal "$.form", assert_raises(BauplanUI::Invalid) { BauplanUI.validate(invalid) }.path
    select = FIELDS.fetch("select").merge(form: "review", options: [
      {value: "standard", label: "Standard"}, {value: "standard", label: "Also standard"}
    ])
    error = assert_raises(BauplanUI::Invalid) { BauplanUI.render(select) }
    assert_equal "$.options", error.path
    assert_match(/option values must be unique/, error.message)
  end

  private

  def assert_controls(doc, physical:, owner:)
    assert_equal FIELDS.keys, doc.css("[form='#{owner}']").map(&:name)
    FIELDS.each do |tag, props|
      control = doc.at_css("form##{physical} #{tag}[form='#{owner}']")
      assert_equal props[:name], control["name"]
      assert doc.at_css("label[for='#{control['id']}']")
    end
  end

  def issue_details(issues) = issues.map { |issue| issue.values_at(:code, :severity, :path, :id) }
end
