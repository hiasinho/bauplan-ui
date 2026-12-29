# frozen_string_literal: true
require "minitest/autorun"
require "nokogiri"
require_relative "../lib/bauplan_ui"

class ButtonFaceTest < Minitest::Test
  BUTTON = {ui: :button, label: "Plans"}.freeze
  FACE = {detail: "North studio", badge: {label: "3", tone: :warning, icon: :clock, data: {"plans-target" => "count"}}}.freeze
  ACTION = "click->plans#read click->rail#refresh"

  def control(**props)
    Nokogiri::HTML5.fragment(BauplanUI.render(BUTTON.merge(props))).element_children.first
  end

  def rejected(key, **props)
    node = BUTTON.merge(props)
    assert_equal "$.#{key}", assert_raises(BauplanUI::Invalid) { BauplanUI.validate(node) }.path
    assert_equal ["$.#{key}"], BauplanUI.diagnose(node).map { |issue| issue[:path] }
  end

  def test_face_is_phrasing_content_on_the_existing_action
    link = control(**FACE, href: "/plans", accessible_label: "Plans for North studio, 3 pending")
    assert_equal "a", link.name
    assert_equal "Plans for North studio, 3 pending", link["aria-label"]
    assert_equal "North studio", link.at_css(".bpu-btn-detail").text
    badge = link.at_css("[data-plans-target=count]")
    assert_equal ["warning", "3"], [badge["data-tone"], badge.text]
    assert_equal "true", badge.at_css("svg")["aria-hidden"]
    assert_empty link.css("a, button, [tabindex]")
    assert_equal "<4", control(badge: {label: "<4"}).at_css(".bpu-badge").text
    rejected("badge.href", badge: {label: "3", href: "/plans"})
    rejected("detail", detail: [{label: "Studio", href: "/studio"}])
  end

  def test_names_include_the_visible_copy
    rejected("accessible_label", **FACE, accessible_label: "Plans for North studio")
    rejected("accessible_label", **FACE, accessible_label: "Plans, 3 pending")
    icon = {icon: :layers, icon_only: true, badge: {label: "3"}}
    assert_equal "Plans", control(**icon).at_css(".bpu-sr").text
    refute control(**icon).key?("data-square")
    rejected("detail", **icon, detail: "North studio")
    rejected("accessible_label", **icon, accessible_label: "Plans 3")
  end

  def test_native_invoker_and_raw_actions_coexist
    props = {data: {action: ACTION}, popover_target: "plans"}
    assert_equal ACTION, control(data: props[:data])["data-action"]
    %i[toggle show hide].each do |action|
      button = control(**props, popover_action: action)
      assert_equal ["button", "plans", action.to_s, ACTION],
        %w[type popovertarget popovertargetaction data-action].map { |key| button[key] }
    end
    %i[disabled loading].each do |state|
      button = control(**props, popover_action: :show, state => true)
      assert button.key?("disabled")
      refute button.matches?("[popovertarget], [popovertargetaction], [data-action]")
    end
  end

  def test_native_invoker_is_not_a_second_activation
    rejected("popover_action", popover_action: :show)
    rejected("popover_action", popover_target: "plans", popover_action: :open)
    rejected("popover_target", popover_target: "two plans")
    [{type: :submit}, {type: :reset}, {close: true}, {href: "/plans"}, {action: "plans#open"},
     {pressed: false}, {form: "plans"}, {name: "intent"}, {value: "send"}].each do |props|
      rejected("popover_target", **props, popover_target: "plans")
    end
  end
end
