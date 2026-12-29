# frozen_string_literal: true
require "minitest/autorun"
require "nokogiri"
require_relative "../lib/bauplan_ui"

class DisclosureHooksTest < Minitest::Test
  BODY = [{ui: :text, text: "Approval notes"}].freeze
  STATUS = {label: "Awaiting sign-off", tone: :warning, icon: "clock", dot: true, data: {"review-target": "status"}}.freeze

  def fragment(**node) = Nokogiri::HTML5.fragment(BauplanUI.render(node))
  def trail(items, **props) = fragment(ui: :breadcrumb, items: items, **props)
  def accordion(**item) = {ui: :accordion, level: 4, items: [{title: "Drawings", children: BODY, **item}]}
  def collapsible(**props) = {ui: :collapsible, label: "Delivery", children: BODY, **props}

  def test_breadcrumb_current_default_override_and_conflict
    items = [{label: "Collection", href: "/sets"}, {label: "Drawings"}]
    assert_equal ["Drawings"], trail(items).css("[aria-current=page]").map(&:text)
    assert_equal ["Collection"], trail([items.first.merge(current: true), items.last]).css("[aria-current=page]").map(&:text)
    assert_empty trail([items.first, items.last.merge(current: false)]).css("[aria-current]")
    assert_equal ["Drawings"], trail([items.first.merge(current: false), items.last]).css("[aria-current=page]").map(&:text)
    error = assert_raises(BauplanUI::Invalid) { trail(items.map { |item| item.merge(current: true) }) }
    assert_match(/items.*only one.*current/, error.message)
  end

  def test_breadcrumb_hooks_stay_on_each_crumb_when_truncated
    items = [
      {label: "Studio", href: "/studio"},
      {label: "Drafts", action: "drafts#open", current: true},
      {label: "Project"},
      {label: "Archive", href: "/archive", disabled: true},
      {label: "Revision"}
    ].map { |item| item.merge(data: {"trail-target": item[:label]}) }
    html = trail(items, max: 2)
    assert_equal %w[a button span button span], html.css("[data-trail-target]").map(&:name)
    assert_equal items.map { |item| item[:label] }, html.css("[data-trail-target]").map { |el| el["data-trail-target"] }
    assert_equal ["Drafts"], html.css("[popover] button[aria-current=page][data-action='click->drafts#open']").map(&:text)
    assert_equal 1, html.css("[aria-current]").length
    assert html.at_css("[data-trail-target=Archive][disabled]")
    assert_empty html.css("li[data-trail-target], [popovertarget][data-trail-target]")
  end

  def test_breadcrumb_declared_action_still_owns_its_binding_and_reserved_keys
    %w[action bpu-method].each do |key|
      error = assert_raises(BauplanUI::Invalid) do
        trail([{label: "Drawings", action: "drawings#open", data: {key => "custom#run"}}])
      end
      assert_equal "$.items[0].data.#{key}", error.path
    end
  end

  def test_rich_disclosure_titles_and_badges_are_noninteractive
    html = fragment(**accordion(title: ["Review ", {strong: "<drawings>"}], badge: STATUS, open: true))
    assert_equal "<drawings>", html.at_css("details[open] > summary > h4 strong").text
    assert_equal ["warning", "status", "Awaiting sign-off"], html.at_css("summary .bpu-badge").then { |el| [el["data-tone"], el["data-review-target"], el.text] }
    assert html.at_css("summary .bpu-badge .bpu-dot")
    assert html.at_css("summary .bpu-badge .bpu-icon[aria-hidden=true]")
    assert_empty html.css("summary a,summary button,summary input")

    html = fragment(**collapsible(label: ["Show ", {em: "details"}], open_label: ["Hide ", {em: "details"}], badge: STATUS))
    assert_equal ["Show details", "Hide details"], html.css("summary [data-bpu-when]").map(&:text)
    assert_equal %w[details details], html.css("summary em").map(&:text)
    assert_equal "status", html.at_css("summary .bpu-badge")["data-review-target"]
  end

  def test_disabled_disclosures_keep_status_but_omit_controls_and_body
    [accordion(disabled: true, badge: STATUS), collapsible(disabled: true, badge: STATUS, open_label: "Hide delivery")].each do |node|
      html = fragment(**node)
      assert_empty html.css("details,summary,[data-bpu-when]")
      assert_equal "Awaiting sign-off", html.at_css(".bpu-badge").text
      refute_includes html.text, "Approval notes"
    end
  end

  def test_disclosure_status_cannot_install_a_nested_action
    badge = STATUS.merge(data: {action: "click->review#approve"})
    [[accordion(badge: badge), "$.items[0].badge.data.action"], [collapsible(badge: badge), "$.badge.data.action"]].each do |node, path|
      error = assert_raises(BauplanUI::Invalid) { BauplanUI.validate(node) }
      assert_equal path, error.path
    end
  end

  def test_badges_and_labels_cannot_add_controls
    link = [{label: "Drawings", href: "/drawings"}]
    [accordion(title: link), collapsible(label: link), collapsible(open_label: link),
      accordion(badge: {ui: :button, label: "Approve"}), collapsible(badge: STATUS.merge(href: "/approve"))].each do |node|
      assert_raises(BauplanUI::Invalid) { BauplanUI.validate(node) }
    end
  end
end
