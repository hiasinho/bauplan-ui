# frozen_string_literal: true

require "minitest/autorun"
require "nokogiri"
require_relative "../lib/bauplan_ui"

class SidebarSlotsTest < Minitest::Test
  LINK = {label: "West studio", icon: "pencil", href: "/west"}.freeze

  def menu(label, **item)
    {ui: :dropdown_menu, trigger: {ui: :button, label: label}, items: [{label: "Civic portfolio", href: "/civic", **item}]}
  end

  def shell(*links, ui: :sidebar, **props)
    body = {ui == :sidebar ? :children : :main => [{ui: :text, text: "Plans"}]}
    {ui: ui, label: "Studio", brand: {title: "North"}, groups: [{links: links}], **body, **props}
  end

  def doc(tree) = Nokogiri::HTML5.fragment(BauplanUI.render(JSON.parse(tree.to_json)))

  def invalid(path, tree)
    error = assert_raises(BauplanUI::Invalid, path) { BauplanUI.validate(tree) }
    assert_equal path, error.path, error.message
  end

  def test_slots_render_once_beside_the_native_link
    links = [LINK.merge(current: true, primary: true, trailing: menu("Actions")), LINK.merge(label: "Garden court", primary: true)]
    %i[sidebar app_shell].each do |ui|
      html = doc(shell(*links, ui: ui, switcher: menu("Portfolio", current: true)))
      panel = html.at_css(".bpu-sidebar-panel")
      switcher = panel.at_css("> .bpu-sidebar-switcher")
      assert_equal "nav", switcher.next_element.name
      assert_equal "/civic", switcher.at_css("[aria-current=page]")["href"]
      row = panel.at_css("nav > ul > li")
      assert_equal %w[a div], row.element_children.map(&:name)
      assert_equal "West studio", row.at_css("> a[aria-current=page]").text
      assert_equal "Actions", row.at_css("> div button").text
      assert_equal 2, html.css("[role=menu]").size
      assert_equal %w[a a], html.css(".bpu-bottomnav li > *").map(&:name)
      ids = html.css("[id]").map { |el| el["id"] }
      assert_equal ids.uniq, ids
    end
  end

  def test_only_top_level_destinations_take_one_action_or_group
    invalid("$.groups[0].links[0].trailing", shell({label: "Archive", links: [LINK.except(:icon)], trailing: menu("Actions")}))
    invalid("$.groups[0].links[0].links[0].trailing", shell({label: "Archive", links: [LINK.except(:icon).merge(trailing: menu("Actions"))]}))
    text = {ui: :text, text: "Civic"}
    invalid("$.groups[0].links[0].trailing", shell(LINK.merge(trailing: text)))
    invalid("$.groups[0].links[0].trailing", shell(LINK.merge(trailing: [menu("Actions")])))
    invalid("$.switcher", shell(LINK, switcher: text))
  end
end
