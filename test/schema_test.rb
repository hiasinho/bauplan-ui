# frozen_string_literal: true
require "minitest/autorun"
require_relative "../lib/bauplan_ui"
require_relative "../lib/bauplan_ui/schema"

class SchemaTest < Minitest::Test
  def test_export_is_json_and_covers_the_live_registry
    schema = BauplanUI.schema
    assert_equal "https://json-schema.org/draft/2020-12/schema", schema.fetch("$schema")
    assert_equal schema, JSON.parse(JSON.generate(schema))
    definitions = schema.fetch("$defs")
    BauplanUI.registry.each do |name, spec|
      node = definitions.fetch(name)
      assert_equal name, node.dig("properties", "ui", "const")
      assert_equal ["ui", *spec[:required].keys.map(&:to_s)], node.fetch("required")
      refute node.fetch("additionalProperties")
    end
  end

  def test_component_export_only_includes_reachable_definitions
    schema = BauplanUI.schema(:text)
    assert_equal schema, BauplanUI.schema("text")
    assert_equal "#/$defs/text", schema.fetch("$ref")
    refute schema.fetch("$defs").key?("button")
    refute schema.fetch("$defs").key?("Icon")
    assert_equal "$.ui", assert_raises(BauplanUI::Invalid) { BauplanUI.schema("buton") }.path
  end
end
