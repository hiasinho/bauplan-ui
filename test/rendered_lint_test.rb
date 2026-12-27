# frozen_string_literal: true

require 'minitest/autorun'
require 'action_controller'
require 'active_model'
require_relative '../lib/bauplan_ui'

class RenderedLintTest < Minitest::Test
  class Plan
    include ActiveModel::Model
    attr_accessor :title
    validates :title, presence: true
  end

  class PlansController < ActionController::Base
    helper BauplanUI::Helper

    def edit
      plan = Plan.new
      plan.valid?
      fields = {ui: :stack, children: [{ui: :error_summary}, {ui: :input, attribute: :title}]}
      render inline: <<~ERB, locals: {plan: plan, fields: fields}, status: :unprocessable_content
        <!doctype html>
        <html lang="en"><head><title>Edit plan</title></head><body>
          <turbo-frame id="editor">
            <%= bauplan_ui_form(fields, model: plan, url: '/plans', form_scope: :plan, id: 'editor_form') %>
            <%= bauplan_ui(ui: :button, type: :submit, form: 'editor_form', label: 'Save') %>
            <%= button_to 'Discard', '/draft', method: :delete %>
          </turbo-frame>
        </body></html>
      ERB
    end

    def table
      render inline: <<~ERB
        <table>
          <%= form_with url: '/edit' do %>
            <tr><td><%= button_to 'Delete', '/delete', method: :delete %></td></tr>
          <% end %>
        </table>
      ERB
    end

    def broken
      render inline: <<~ERB
        <%= form_with url: '/plans', id: 'editor' do |f| %>
          <%= f.text_field :title, id: 'title' %>
          <%= bauplan_ui(ui: :input, id: 'title', label: 'New title') %>
          <%= button_to 'Discard', '/draft', method: :delete %>
        <% end %>
      ERB
    end
  end

  def test_checks_a_real_rails_redisplay_including_summary_and_external_submitter
    response = Rack::MockRequest.new(PlansController.action(:edit)).get('/plans')
    assert_equal 422, response.status
    assert_includes response.body, 'href="#plan_title"'
    assert_includes response.body, 'form="editor_form"'
    assert_empty BauplanUI.lint_html(response.body)
  end

  def test_rails_helpers_collide_and_button_to_loses_its_form_during_parsing
    html = Rack::MockRequest.new(PlansController.action(:broken)).get('/plans').body
    issues = BauplanUI.lint_html(html)
    assert_equal 2, html.scan('<form').size
    assert_equal 1, Nokogiri::HTML5.parse(html).css('form').size
    assert_equal [['nested_form', 'error', '$', nil], ['duplicate_id', 'error', '$', 'title']],
      issues.map { |i| i.values_at(:code, :severity, :path, :id) }
    assert_equal '$', issues.last[:related_path]
    assert_equal issues.map { |i| i[:code] }, BauplanUI.lint_html(html, document: false).map { |i| i[:code] }
  end

  def test_table_form_can_own_controls_even_after_it_leaves_the_open_tag_stack
    html = Rack::MockRequest.new(PlansController.action(:table)).get('/plans').body
    assert_equal 2, html.scan('<form').size
    assert_equal ['/edit'], Nokogiri::HTML5.parse(html).css('form').map { |form| form['action'] }
    [true, false].each do |document|
      assert_equal %w[nested_form], BauplanUI.lint_html(html, document: document).map { |i| i[:code] }
    end
  end

  def test_table_repairs_alone_are_not_evidence_of_nesting
    html = <<~HTML
      <table><form><tr><td>First</td></tr></form><form></form></table>
      <table><tr><td><form></form></td><td><form></form></td></tr></table>
    HTML
    assert_empty BauplanUI.lint_html(html)
  end

  def test_ignored_repairs_cannot_hide_a_later_nested_form_or_silently_exhaust_the_budget
    repair = "</bad>\n"
    nested = '<form><form></form></form>'
    html = "<template>#{repair * 120}</template>#{nested}"
    assert_equal %w[nested_form], BauplanUI.lint_html(html).map { |i| i[:code] }

    template = "<template>#{repair * BauplanUI::Semantics::MAX_PARSE_ERRORS}</template>"
    assert_empty BauplanUI.lint_html(template, document: false)
    issues = BauplanUI.lint_html(template + nested, document: false)
    assert_equal [%w[parse_error_limit error $]], issues.map { |i| i.values_at(:code, :severity, :path) }
  end

  def test_single_id_references_are_exact_even_inside_a_form
    html = <<~HTML
      <form id="edit">
        <button form="edit ">Save</button><input type="submit" form="">
        <input id="x"><input id="y"><label for="x y">Name</label>
        <output for="x y" aria-labelledby="x y"></output>
        <input aria-activedescendant="x y"><input aria-activedescendant="">
      </form>
    HTML
    issues = BauplanUI.lint_html(html)
    assert_equal ['edit ', '', 'x y', 'x y'], issues.map { |i| i[:id] }
    assert issues.all? { |i| i[:code] == 'missing_reference' && i[:severity] == 'error' }
  end

  def test_missing_button_description_points_at_the_authored_prop
    node = {ui: :stack, children: [{ui: :button, label: 'Edit', described_by: 'help'}]}
    assert_equal [%w[missing_reference $.children[0].described_by help]],
      BauplanUI.lint(node).map { |i| i.values_at(:code, :path, :id) }
  end

  def test_document_root_and_cross_fragment_references
    frame = <<~HTML
      <turbo-frame id="editor" aria-labelledby="page heading">
        <label for="name">Title</label>
        <button form="save">Save</button>
        <div class="bpu-error-summary"><a href="#missing">Fix</a></div>
      </turbo-frame>
    HTML
    html = <<~HTML
      <!doctype html><html id="page"><head><title>Plans</title></head><body>
      <h1 id="heading">Plans</h1><form id="save"><input id="name"></form>#{frame}
      </body></html>
    HTML
    issue, = issues = BauplanUI.lint_html(html)
    assert_equal 1, issues.size
    assert_equal %w[missing_reference error $ missing], issue.values_at(:code, :severity, :path, :id)
    fragment = BauplanUI.lint_html(frame, document: false)
    assert_equal %w[page heading name save missing], fragment.map { |i| i[:id] }
    assert fragment.all? { |i| i[:code] == 'missing_reference' && i[:severity] == 'warning' }
  end

  def test_shared_checks_for_compatible_targets_and_impossible_conditions
    html = <<~HTML
      <label for="note">Room</label><p id="note">Not a field</p>
      <select id="room"><option value="south">South</option></select>
      #{BauplanUI.render(ui: :conditional, source: 'room', equals: 'north', children: [{ui: :text, text: 'North'}])}
    HTML
    invalid, impossible = issues = BauplanUI.lint_html(html)
    assert_equal %w[invalid_target impossible_condition], issues.map { |i| i[:code] }
    assert_equal %w[error $ note $], invalid.values_at(:severity, :path, :id, :related_path)
    assert_equal %w[error $ room $], impossible.values_at(:severity, :path, :id, :related_path)
    assert_equal [invalid, impossible.merge(severity: 'warning')], BauplanUI.lint_html(html, document: false)
  end

  def test_nested_controls_survive_parser_repairs_and_dom_inspection
    html = <<~HTML
      <button><button>Inner</button></button>
      <a href="/"><a href="/plans">Plans</a></a>
      <button id="outer"><input name="title"></button>
    HTML
    assert_equal [nil, nil, 'outer'], BauplanUI.lint_html(html).map { |i|
      assert_equal 'nested_control', i[:code]
      i[:id]
    }
  end

  def test_customizable_select_does_not_nest_a_button_inside_a_button
    html = '<select><button><selectedcontent></selectedcontent></button><option>Red</option></select>'
    assert_empty BauplanUI.lint_html(html)
  end

  def test_hidden_input_is_neither_interactive_nor_labelable_regardless_of_case
    html = <<~HTML
      <button><input id="secret" type="Hidden">Save</button>
      <label for="secret">Name</label>
      <button id="outer"><input type="HIDDEN"><input type="text"></button>
    HTML
    assert_equal [%w[invalid_target secret], %w[nested_control outer]],
      BauplanUI.lint_html(html).map { |i| i.values_at(:code, :id) }
  end

  def test_inert_templates_neither_collide_nor_supply_live_targets
    html = <<~HTML
      <form id="live">
        <template id="copy"><form id="live"><input id="future"><label for="later">Later</label></form></template>
        <script type="application/json">"<form><form>"</script>
        <!-- <form> -->
        <textarea>&lt;form&gt;</textarea>
      </form>
      <turbo-stream action="replace" target="live"><template><form id="live"></form></template></turbo-stream>
      <div aria-describedby="copy"></div>
    HTML
    assert_empty BauplanUI.lint_html(html)
    issues = BauplanUI.lint_html(html + '<label for="future">Title</label>')
    assert_equal [%w[missing_reference future]], issues.map { |i| i.values_at(:code, :id) }
  end

  def test_requires_output_not_a_tree
    error = assert_raises(BauplanUI::Invalid) { BauplanUI.lint_html({ui: :text, text: 'Plans'}) }
    assert_equal '$', error.path
  end
end
