# frozen_string_literal: true

require "minitest/autorun"
require "nokogiri"
require_relative "../lib/bauplan_ui"

class VisibilityTest < Minitest::Test
  LAYOUTS = %w[stack grid cluster split].freeze
  QUIET = [nil, "body", "muted", "caption", "number"].freeze

  def fragment(tree) = Nokogiri::HTML5.fragment(BauplanUI.render(JSON.parse(tree.to_json), scope: "t"))
  def text(value = "Saved", **props) = {ui: :text, text: value, **props}

  def invalid(path, tree)
    error = assert_raises(BauplanUI::Invalid) { BauplanUI.validate(tree) }
    assert_equal path, error.path, error.message
    error
  end

  def test_layouts_and_text_render_native_hidden_on_their_own_element
    nodes = LAYOUTS.map { |ui| {ui: ui, children: [text]} } << text
    nodes.each do |node|
      shown = fragment(node).elements.first
      refute shown.key?("hidden"), node[:ui].to_s
      assert_equal shown.to_html, fragment(node.merge(hidden: false)).elements.first.to_html
      doc = fragment(node.merge(hidden: true, id: "target", data: {"step-target" => "panel"}))
      assert_equal ["target"], doc.css("[hidden]").map { |el| el["id"] }, node[:ui].to_s
      assert_equal "panel", doc.at_css("#target")["data-step-target"]
      invalid("$.hidden", node.merge(hidden: "true"))
    end
  end

  def test_hidden_is_limited_to_layouts_and_text
    invalid("$.hidden", {ui: :badge, label: "New", hidden: true})
    invalid("$.hidden", {ui: :button, label: "Save", hidden: true})
    invalid("$.aria.hidden", text(aria: {hidden: "true"}))
  end

  def test_empty_text_is_a_hidden_placeholder_only
    QUIET.each do |role|
      node = text("", hidden: true, id: "status")
      node[:role] = role if role
      element = fragment(node).at_css("p#status.bpu-text[hidden]")
      assert element, role.inspect
      assert_empty element.children.to_a.map(&:text).join
      [node.except(:hidden), node.merge(hidden: false), node.merge(text: " "), node.merge(text: "\n\t")].each do |bad|
        invalid("$.text", bad)
        assert_raises(BauplanUI::Invalid) { BauplanUI.render(bad) }
      end
    end
    %w[title heading].each { |role| invalid("$.text", text("", role: role, hidden: true)) }
    [nil, 3, false].each { |value| invalid("$.text", text(value, hidden: true)) }
  end

  def test_nested_errors_keep_their_path
    invalid("$.children[1].text", {ui: :stack, children: [text, text("")]})
    invalid("$.children[0].children[0].text", {ui: :cluster, children: [{ui: :stack, hidden: true, children: [text(" ")]}]})
    assert BauplanUI.validate({ui: :stack, children: [text("", hidden: true)]})
    assert_equal [["invalid_value", "$.text"], ["invalid_value", "$.role"]],
      BauplanUI.diagnose(text("", role: "unknown")).map { |issue| issue.values_at(:code, :path) }
    assert_empty BauplanUI.diagnose(text("", hidden: true))
  end

  def test_hidden_children_keep_their_dividers_for_later_reveal
    doc = fragment({ui: :stack, dividers: true,
                    children: [text("A", hidden: true), text("B"), {ui: :cluster, hidden: true, children: [text]}]})
    assert_equal %w[p div p div div], doc.at_css(".bpu-stack").element_children.map(&:name)
    assert_equal 2, doc.css(".bpu-stack[data-bpu-dividers] > .bpu-divider").size
  end
end
