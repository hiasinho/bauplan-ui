# frozen_string_literal: true

require "minitest/autorun"
require "nokogiri"
require_relative "../lib/bauplan_ui"

class ItemActionTest < Minitest::Test
  ITEM = {ui: :item, title: "North elevation", id: "drawing", selected: true,
          aria: {live: "polite"}, data: {controller: "review"}}.freeze
  HOOK = {"review-target" => %q{open<&"drawing">}}.freeze
  SHAPES = {
    plain: {}, icon: {icon: "file-text"}, thumbnail: {src: "/plans/thumb.png"},
    empty_trailing: {trailing: []}, emphasis: {description: ["Site ", {em: "plan"}]},
    leading: {leading: {ui: :artwork, src: "/plans/thumb.png", alt: "Thumbnail", href: "/thumbnail"}},
    badge: {badge: {ui: :badge, label: "New"}},
    trailing: {trailing: [{ui: :button, label: "Configure"}]},
    inline: {description: ["See ", {label: "drawing notes", href: "/notes"}]}
  }.freeze
  SPLIT = %i[leading badge trailing inline].freeze
  BINDINGS = {
    get: [{href: "/plans/1", frame: "editor", target: "_blank", rel: "noreferrer"}, "a",
          {"href" => "/plans/1", "data-turbo-frame" => "editor", "target" => "_blank", "rel" => "noreferrer noopener"}],
    stimulus: [{action: "review#open", params: {drawing: "1"}}, "button",
               {"type" => "button", "data-action" => "click->review#open", "data-review-drawing-param" => "1"}],
    mutation: [{href: "/plans/1", method: :patch, confirm: "Publish this plan?", frame: "editor"}, "button",
               {"type" => "button", "data-bpu-method" => "patch", "data-bpu-url" => "/plans/1",
                "data-bpu-question" => "Publish this plan?", "data-bpu-frame" => "editor"}]
  }.freeze

  def fragment(node)
    Nokogiri::HTML5.fragment(BauplanUI.render(node))
  end

  def root_and_action(doc)
    root = doc.at_css('#drawing[data-controller="review"][aria-live="polite"]')
    assert root
    [root, root.at_css(".bpu-item-link") || root]
  end

  def test_primary_data_targets_the_direct_action_in_each_shape_without_changing_markup
    SHAPES.each do |name, shape|
      BINDINGS.each_value do |props, tag, attributes|
        node = ITEM.merge(shape, props)
        doc = fragment(JSON.parse(JSON.generate(node.merge(primary_data: HOOK))))
        root, action = root_and_action(doc)
        assert_equal tag, action.name, name
        assert_equal HOOK.fetch("review-target"), action["data-review-target"], name
        assert_equal [action], doc.css("[data-review-target]").to_a, name
        assert_equal "true", action["aria-current"], name
        attributes.each { |key, value| assert_equal value, action[key], "#{name}: #{key}" }
        if SPLIT.include?(name)
          assert_equal "div", root.name, name
          assert root.key?("data-bpu-surface"), name
          assert action.key?("data-bpu-primary"), name
          refute action.key?("data-controller"), name
          refute action.key?("id"), name
        else
          assert_equal root, action, name
          refute root.key?("data-bpu-surface"), name
        end
        assert_nil action.at_css("a, button"), name
        action.remove_attribute("data-review-target")
        assert_equal fragment(node).to_html, doc.to_html, name
      end
    end
  end

  def test_disabled_bindings_keep_inert_attributes_on_the_disabled_title_button
    BINDINGS.each_value do |props, _tag, _attributes|
      node = ITEM.merge(props, disabled: true, description: ["See ", {label: "notes", href: "/notes"}])
      root, action = root_and_action(fragment(node.merge(primary_data: HOOK)))
      assert_equal "div", root.name
      assert_equal "true", root["aria-disabled"]
      assert_equal "button", action.name
      assert action.key?("disabled")
      assert_equal HOOK.fetch("review-target"), action["data-review-target"]
      assert_empty root.css("a, [aria-current], [data-bpu-primary], [data-bpu-url], [data-turbo-frame], [data-action], [data-review-drawing-param]")
      refute root.key?("data-bpu-surface")
      assert_equal "See notes", root.at_css("p").text
    end
    doc = fragment(ITEM.merge(href: "/plans", disabled: true, primary_data: {"turbo-frame" => "editor"}))
    refute doc.at_css("button").key?("data-turbo-frame")
  end

  def test_duplicate_keys_are_rejected_only_when_the_maps_land_on_the_same_element
    node = ITEM.merge(href: "/plans", data: ITEM[:data].merge(marker: "outer"), primary_data: {"marker" => "direct"})
    SHAPES.each do |name, shape|
      if SPLIT.include?(name)
        assert_separate_markers(node.merge(shape))
      else
        assert_invalid("$.primary_data.marker", node.merge(shape))
      end
    end
    assert_separate_markers(node.merge(disabled: true))
  end

  def assert_separate_markers(node)
    assert_empty BauplanUI.diagnose(node)
    html = BauplanUI.render(node)
    assert_equal 2, html.scan(/\sdata-marker=/).size
    root, action = root_and_action(Nokogiri::HTML5.fragment(html))
    assert_equal "outer", root["data-marker"]
    assert_equal "direct", action["data-marker"]
  end

  def test_primary_data_requires_an_item_binding_and_a_normal_attribute_map
    [{}, {disabled: true}, {data: {action: "review#open"}}, SHAPES[:inline]].each do |props|
      assert_invalid("$.primary_data", ITEM.merge(props, primary_data: {}))
    end
    assert_invalid("$.primary_data", ITEM.merge(href: "/plans", primary_data: "review"))
    assert_invalid("$.primary_data", ITEM.merge(href: "/plans", primary_data: {review_target: "opener"}))
    assert_invalid("$.primary_data.marker", ITEM.merge(href: "/plans", primary_data: {marker: false}))
    (BauplanUI::RESERVED.fetch(:data) + ["bpu-primary"]).each do |key|
      assert_invalid("$.primary_data.#{key}", ITEM.merge(href: "/plans", primary_data: {key => "attempt"}))
    end
    assert_invalid("$.primary_data", {ui: :button, label: "Review", action: "review#open", primary_data: HOOK})
  end

  def test_interaction_conflicts_cover_primary_data_in_both_shapes
    [{}, SHAPES.fetch(:inline)].each do |shape|
      BINDINGS.each do |binding, (props, _tag, _attributes)|
        keys = %w[action turbo-method turbo-confirm turbo-frame]
        keys << "review-drawing-param" if binding == :stimulus
        keys.each do |key|
          assert_invalid("$.primary_data.#{key}", ITEM.merge(shape, props, primary_data: {key => "override"}))
        end
      end
      node = ITEM.merge(shape, href: "/plans/1", method: :get, primary_data: {"turbo-frame" => "editor", turbo: "false"})
      html = BauplanUI.render(node)
      assert_equal 1, html.scan(/\sdata-turbo-frame=/).size
      _root, action = root_and_action(Nokogiri::HTML5.fragment(html))
      assert_equal "editor", action["data-turbo-frame"]
      assert_equal "false", action["data-turbo"]
      assert_invalid("$.data.action", node.merge(data: {action: "review#open"}))
    end
  end

  def test_attribute_keys_follow_html_case_and_ruby_key_normalization
    item = ITEM.merge(action: "Review#open", params: {id: "3"})
    %i[data primary_data].each do |map|
      assert_invalid("$.#{map}.review-id-param", item.merge(map => {"review-id-param" => "4"}))
      assert_invalid("$.#{map}.marker", item.merge(map => {marker: "one", "marker" => "two"}))
    end
    bad = item.merge(description: {}, primary_data: {action: "other#act", "turbo-frame" => "editor"})
    assert_equal %w[$.description $.primary_data.action $.primary_data.turbo-frame],
      BauplanUI.diagnose(bad).map { |issue| issue[:path] }.sort
  end

  def test_collects_independent_primary_issues_at_their_nested_paths
    item = ITEM.merge(action: "review#open", params: {drawing: "1"},
      data: {controller: "review", action: "review#fallback"}, primary_data: {
        controller: "overview", action: "review#alternate", "turbo-frame" => "editor", "review-drawing-param" => "2"
      })
    issues = BauplanUI.diagnose(ui: :stack, children: [item])
    prefix = "$.children[0]"
    expected_paths = %w[data.action primary_data.action primary_data.controller primary_data.turbo-frame primary_data.review-drawing-param]
    assert_equal expected_paths.map { |field| "#{prefix}.#{field}" }.sort, issues.map { |issue| issue[:path] }.uniq.sort
    assert_equal ["interaction_conflict"], issues.map { |issue| issue[:code] }.uniq
  end

  def test_compact_metadata_describes_both_attribute_targets_and_shared_namespaces
    compact = BauplanUI.contract(:item, compact: true)
    assert_equal :attrs, compact.dig(:optional, :primary_data)
    hints = compact.fetch(:constraints)
    assert_equal({id: :item_root, data: :item_root, primary_data: :primary_action}, hints[:attribute_targets])
    assert_equal %i[href action], hints.dig(:primary_data, :requires_any)
    assert_equal :when_primary_is_root, hints.dig(:primary_data, :rejects_shared_keys_with_data)
    assert_equal ["$.data", "$.primary_data"], hints.dig(:reserved, :data, :paths)
    assert_equal ["$.href", "$.action"], hints.dig(:data_action_conflicts, "$.primary_data.action")
    assert_equal hints.dig(:data_turbo_conflicts, "$.data"), hints.dig(:data_turbo_conflicts, "$.primary_data")
  end

  def assert_invalid(path, node)
    assert_equal path, assert_raises(BauplanUI::Invalid) { BauplanUI.validate(node) }.path
  end
end
