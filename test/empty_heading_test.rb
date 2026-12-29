# frozen_string_literal: true
require "minitest/autorun"
require "nokogiri"
require_relative "../lib/bauplan_ui"

class EmptyHeadingTest < Minitest::Test
  EMPTY = {ui: :empty, title: "No <drawings> to review"}.freeze

  def test_default_and_explicit_heading_levels
    assert_heading 3, EMPTY
    (2..6).each { |level| assert_heading level, EMPTY.merge(level: level) }
  end

  def test_level_must_be_an_integer_from_two_to_six
    [1, 7, 2.5, "2", true].each do |level|
      error = assert_raises(BauplanUI::Invalid) { BauplanUI.validate(EMPTY.merge(level: level)) }
      assert_equal "$.level", error.path
    end
  end

  private

  def assert_heading(level, node)
    heading = Nokogiri::HTML5.fragment(BauplanUI.render(node)).at_css(".bpu-empty-title")
    assert_equal "h#{level}", heading.name
    assert_equal EMPTY[:title], heading.text
  end
end
