# frozen_string_literal: true

require "minitest/autorun"
require "action_view"
require "action_view/helpers"
require "nokogiri"
require_relative "../lib/bauplan_ui"

class DialogDataTest < Minitest::Test
  MODALS = %i[dialog sheet drawer].freeze
  HOOKS = {action: "close->review#closed", "review-target" => "panel"}.freeze

  def modal(ui)
    {ui: ui, title: "Drawing review", description: "Check the dimensions.", id: "review",
     data: {controller: "review", "review-target" => "wrapper"}, aria: {live: "polite"},
     trigger: {ui: :button, label: "Review", data: {"review-target" => "opener"}},
     children: [{ui: :text, text: "North elevation"}], footer: [{ui: :button, label: "Done", close: true}]}
  end

  def test_only_the_native_dialog_gains_data_attributes
    value = %q{A&B"><em>North</em>}
    MODALS.each do |ui|
      node = modal(ui).merge(dialog_data: HOOKS.merge(note: value))
      json = JSON.parse(JSON.generate(node))
      assert_empty BauplanUI.diagnose(json)
      doc = Nokogiri::HTML5.fragment(BauplanUI.render(json))
      root = doc.at_css('#review[aria-live="polite"][data-controller="review"][data-review-target="wrapper"]')
      panel = root.at_css('> dialog[data-review-target="panel"]')
      assert_equal HOOKS[:action], panel["data-action"]
      assert_equal value, panel["data-note"]
      assert_equal panel["id"], root.at_css('> button[data-review-target="opener"]')["commandfor"]
      # Removing just the new data attributes must restore the original markup,
      # including the opener, generated IDs, accessible name and footer commands.
      %w[data-action data-review-target data-note].each { |attr| panel.remove_attribute(attr) }
      assert_equal Nokogiri::HTML5.fragment(BauplanUI.render(modal(ui))).to_html, doc.to_html
    end
  end

  def test_same_reserved_names_as_data_and_independent_diagnostic_paths
    reserved = (BauplanUI::RESERVED.fetch(:data) + ["bpu-side"]).to_h { |key| [key, "sample"] }
    MODALS.each do |ui|
      node = modal(ui).merge(dialog_data: reserved)
      issues = BauplanUI.diagnose(ui: :stack, children: [node])
      assert_equal ["reserved_attribute"], issues.map { |issue| issue[:code] }.uniq
      assert_equal reserved.keys.map { |key| "$.children[0].dialog_data.#{key}" }.sort,
                   issues.map { |issue| issue[:path] }.sort
      error = assert_raises(BauplanUI::Invalid) { BauplanUI.render(node) }
      assert_equal "$.dialog_data.#{reserved.keys.first}", error.path
    end
  end

  def test_requires_an_attribute_map_and_is_not_a_generic_overlay_prop
    MODALS.each do |ui|
      ["closed", {review_target: "panel"}, {action: false}, {note: {text: "plan"}}].each do |bad|
        error = assert_raises(BauplanUI::Invalid) { BauplanUI.validate(modal(ui).merge(dialog_data: bad)) }
        assert_match(/\A\$\.dialog_data\b/, error.path)
      end
    end
    %i[alert_dialog command popover].each do |ui|
      error = assert_raises(BauplanUI::Invalid) { BauplanUI.validate(BauplanUI.example(ui).merge("dialog_data" => HOOKS)) }
      assert_equal "$.dialog_data", error.path
    end
  end

  def test_rails_block_fills_the_server_open_dialog_but_does_not_receive_its_hooks
    view = ActionView::Base.with_empty_template_cache.empty.extend(BauplanUI::Helper)
    %i[dialog sheet].each do |ui|
      node = modal(ui).except(:trigger, :children).merge(open: true, dialog_data: HOOKS)
      html = view.render(inline: '<%= bauplan_ui(node) do %><p>North elevation</p><% end %>', locals: {node: node})
      doc = Nokogiri::HTML5.fragment(html)
      panel = doc.at_css('#review > dialog[open][data-review-target="panel"]')
      assert_equal HOOKS[:action], panel["data-action"]
      body = ui == :sheet ? panel.at_css("> .bpu-sheet-body") : panel
      assert_equal "North elevation", body.at_css("> p:not([id])").text
      assert_equal panel["id"], panel.at_css("footer button")["commandfor"]
      assert_empty panel.css("[data-review-target]")
    end
  end
end
