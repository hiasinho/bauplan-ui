# frozen_string_literal: true

require "minitest/autorun"
require "nokogiri"
require_relative "../lib/bauplan_ui"

class MenuCurrentTest < Minitest::Test
  TRIGGER = {ui: :button, label: "Project"}.freeze
  ITEMS = [{label: "Overview", href: "/overview", current: false},
           {label: "Drawings", href: "/drawings", method: :get, current: true, data: {turbo: "false"}},
           {label: "Labels", checked: true, action: "plan#labels"},
           {label: "Export", dialog: "export"}].freeze
  HOOKS = {action: "toggle->project#toggled", "project-target" => "popover"}.freeze
  MENUS = {
    dropdown_menu: ->(items) { {ui: :dropdown_menu, trigger: TRIGGER, items: items} },
    context_menu: ->(items) { {ui: :context_menu, trigger: TRIGGER, items: items} },
    menubar: ->(items) { {ui: :menubar, label: "Studio", menus: [{label: "Help", items: [{label: "Guide", href: "/guide"}]}, {label: "Project", items: items}]} }
  }.freeze
  PATHS = {dropdown_menu: "$.items", context_menu: "$.items", menubar: "$.menus[1].items"}.freeze
  POPOVERS = {
    popover: {ui: :popover, trigger: TRIGGER, title: "Layers", children: [{ui: :text, text: "Plan"}]},
    dropdown_menu: MENUS[:dropdown_menu].call(ITEMS), context_menu: MENUS[:context_menu].call(ITEMS)
  }.freeze

  def fragment(node) = Nokogiri::HTML5.fragment(BauplanUI.render(node))

  def assert_invalid(path, node)
    assert_equal path, assert_raises(BauplanUI::Invalid) { BauplanUI.validate(node) }.path
    assert_includes BauplanUI.diagnose(node).map { |issue| issue[:path] }, path
  end

  def test_current_marks_one_real_link_and_changes_nothing_else
    MENUS.each_value do |menu|
      doc = fragment(JSON.parse(JSON.generate(menu.call(ITEMS))))
      link = doc.at_css('a[role=menuitem][href="/drawings"][data-turbo=false]')
      assert_equal "page", link["aria-current"]
      assert_nil link["aria-checked"]
      assert_equal [link], doc.css("[aria-current]").to_a
      link.remove_attribute("aria-current")
      assert_equal fragment(menu.call(ITEMS.map { |item| item.except(:current) })).to_html, doc.to_html
    end
  end

  def test_a_disabled_link_stays_current_without_its_destination
    item = fragment(MENUS[:dropdown_menu].call([ITEMS[1].merge(disabled: true)])).at_css("[role=menuitem]")
    assert_equal ["button", "page", "true", nil], [item.name, item["aria-current"], item["aria-disabled"], item["href"]]
  end

  def test_current_requires_get_navigation_and_is_unique_per_menu
    MENUS.each do |name, menu|
      [{}, {action: "plan#open"}, {dialog: "export"}, {checked: true}, {disabled: true},
       {href: "/drawings", method: :post}].each do |props|
        items = [ITEMS[0], {label: "Drawings", current: true, **props}]
        assert_invalid("#{PATHS[name]}[1].current", menu.call(items))
        assert_empty BauplanUI.diagnose(menu.call([ITEMS[0], items[1].merge(current: false)]))
      end
      assert_invalid("#{PATHS[name]}[1].current", menu.call(ITEMS[0, 2].map { |item| item.merge(current: true) }))
      assert_invalid("#{PATHS[name]}[0].current", menu.call([ITEMS[0].merge(current: "page")]))
    end
    command = {ui: :command, label: "Search", trigger: TRIGGER, items: [ITEMS[1].slice(:label, :href, :current)]}
    assert_invalid("$.items[0].current", command)
  end

  def test_each_menubar_menu_can_mark_its_own_link
    menus = %w[Project Drawings].map { |label| {label: label, items: [ITEMS[1]]} }
    assert_equal 2, fragment(ui: :menubar, label: "Studio", menus: menus).css("a[aria-current=page]").size
  end

  def test_only_the_native_popover_gains_data_attributes
    POPOVERS.each_value do |node|
      node = node.merge(id: "project", data: {controller: "project", "project-target" => "wrapper"})
      doc = fragment(JSON.parse(JSON.generate(node.merge(popover_data: HOOKS))))
      panel = doc.at_css('#project[data-project-target="wrapper"] > [popover=manual][data-project-target="popover"]')
      assert_equal HOOKS[:action], panel["data-action"]
      assert_equal panel["id"], doc.at_css("#project > button")["aria-controls"]
      %w[data-action data-project-target].each { |name| panel.remove_attribute(name) }
      assert_equal fragment(node).to_html, doc.to_html
    end
  end

  def test_popover_data_is_a_checked_map_on_three_nodes_only
    POPOVERS.each_value do |node|
      (BauplanUI::RESERVED.fetch(:data) + ["bpu-align"]).each do |key|
        assert_invalid("$.popover_data.#{key}", node.merge(popover_data: {key => "sample"}))
      end
      assert_invalid("$.popover_data", node.merge(popover_data: "project"))
      assert_invalid("$.popover_data.open", node.merge(popover_data: {open: true}))
    end
    [MENUS[:menubar].call(ITEMS), POPOVERS[:popover].merge(ui: :hover_card)].each do |node|
      assert_invalid("$.popover_data", node.merge(popover_data: HOOKS))
    end
  end
end
