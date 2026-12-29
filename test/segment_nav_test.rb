# frozen_string_literal: true

require "minitest/autorun"
require "nokogiri"
require_relative "../lib/bauplan_ui"

class SegmentNavTest < Minitest::Test
  ALL = {label: "All", href: "?project=west"}.freeze
  REVIEW = {label: "In review", href: "?project=west&status=review"}.freeze

  def node(*items) = {ui: :segment_nav, label: "Drawing status", items: items}

  def invalid(path, tree)
    error = assert_raises(BauplanUI::Invalid, path) { BauplanUI.validate(tree) }
    assert_equal path, error.path, error.message
  end

  def test_native_links_and_current_page
    tree = node(ALL.merge(target: :_blank, rel: "external"),
      REVIEW.merge(current: true, icon: :clock, badge: "<4", frame: "drawings", data: {source: "filter"}))
    html = BauplanUI.render(JSON.parse(tree.to_json))
    nav = Nokogiri::HTML5.fragment(html).at_css('nav[aria-label="Drawing status"]')
    assert_equal %w[a a], nav.element_children.map(&:name)
    assert_empty nav.css("button, input, [role], [tabindex], [onclick]")
    assert nav.at_css('a[target="_blank"][rel="external noopener"]')
    assert_equal [REVIEW[:href]], nav.css("[aria-current=page]").map { |a| a["href"] }
    link = nav.at_css('a[data-turbo-frame="drawings"][data-source="filter"]')
    assert link.at_css('svg[aria-hidden="true"]')
    assert_equal "<4", link.css("span").last.text
    refute_includes BauplanUI.render(node(ALL, REVIEW.merge(current: false))), "aria-current"
  end

  def test_only_named_destinations_and_at_most_one_current
    invalid("$.label", node(ALL, REVIEW).except(:label))
    invalid("$.items", node(ALL))
    invalid("$.items", node(ALL.merge(current: true), REVIEW.merge(current: true)))
    %i[label href].each { |key| invalid("$.items[1].#{key}", node(ALL, REVIEW.except(key))) }
    {href: "//other", method: :post, confirm: "Sure?", action: "list#show", disabled: true,
     current: "true", badge: 4, target: "popup"}.each do |key, value|
      invalid("$.items[1].#{key}", node(ALL, REVIEW.merge(key => value)))
    end
  end

  def test_link_data_cannot_override_navigation
    %w[action turbo-method turbo-confirm].each do |key|
      invalid("$.items[1].data.#{key}", node(ALL, REVIEW.merge(data: {key => "other"})))
    end
    framed = REVIEW.merge(frame: "drawings", data: {"turbo-frame" => "other"})
    invalid("$.items[1].data.turbo-frame", node(ALL, framed))
    invalid("$.items[1].data.source", node(ALL, REVIEW.merge(data: {source: "a", "source" => "b"})))
  end

  def test_nested_data_rejects_reserved_keys
    %w[bpu-method state].each do |key|
      invalid("$.items[1].data.#{key}", node(ALL, REVIEW.merge(data: {key => "other"})))
    end
  end
end
