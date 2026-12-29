# frozen_string_literal: true

require "minitest/autorun"
require "nokogiri"
require_relative "../lib/bauplan_ui"

class MenuFormTest < Minitest::Test
  TRIGGER = {ui: :button, label: "Plan actions"}.freeze
  ITEM = {label: "Archive plan", icon: "file-archive", form: "plan-archive"}.freeze
  MENUS = {
    dropdown_menu: ->(item) { {ui: :dropdown_menu, trigger: TRIGGER, items: [item]} },
    context_menu: ->(item) { {ui: :context_menu, trigger: TRIGGER, items: [item]} },
    menubar: ->(item) { {ui: :menubar, label: "Plan", menus: [{label: "Actions", items: [item]}]} }
  }.freeze
  PATHS = {dropdown_menu: "$.items[0]", context_menu: "$.items[0]", menubar: "$.menus[0].items[0]"}.freeze

  def item(node) = Nokogiri::HTML5.fragment(BauplanUI.render(node)).at_css(".bpu-menu-item")
  def attributes(element, *names) = names.map { |name| element[name] }

  def test_a_form_item_is_a_native_submitter_without_a_value_of_its_own
    MENUS.each_value do |menu|
      button = item(JSON.parse(JSON.generate(menu.call(ITEM.merge(value: "archive")))))
      assert_equal %w[button submit plan-archive menuitem archive],
        [button.name, *attributes(button, "type", "form", "role", "data-bpu-value")]
      assert_empty button.keys & %w[name value formaction formmethod data-action]
    end
  end

  def test_other_items_and_disabled_form_items_cannot_submit
    MENUS.each_value do |menu|
      disabled = item(menu.call(ITEM.merge(disabled: true)))
      assert_equal ["button", nil, "true"], attributes(disabled, "type", "form", "aria-disabled")
      assert_equal ["button", nil], attributes(item(menu.call(ITEM.except(:form))), "type", "form")
    end
  end

  def test_lint_skips_disabled_items_when_matching_the_form_owner
    menu = MENUS[:dropdown_menu].call(ITEM).merge(items: [ITEM.merge(disabled: true), ITEM])
    issues = BauplanUI.lint(menu, document: true)
    assert_equal [["missing_reference", "$.items[1].form"]], issues.map { |issue| issue.values_at(:code, :path) }
  end

  def test_a_form_item_has_no_second_behavior
    MENUS.each do |name, menu|
      [{checked: false}, {dialog: "confirm"}, {href: "/plans"}, {action: "plan#archive"}, {current: true},
       {data: {action: "plan#archive"}}, {data: {"turbo-method" => "delete"}}].each do |props|
        node = menu.call(ITEM.merge(props))
        assert_equal "#{PATHS[name]}.form", assert_raises(BauplanUI::Invalid) { BauplanUI.validate(node) }.path
        assert_includes BauplanUI.diagnose(node).map { |issue| issue[:path] }, "#{PATHS[name]}.form"
      end
    end
  end

  def test_command_items_do_not_take_a_form
    node = {ui: :command, label: "Search", trigger: TRIGGER, items: [ITEM]}
    assert_equal "$.items[0].form", assert_raises(BauplanUI::Invalid) { BauplanUI.validate(node) }.path
  end
end
