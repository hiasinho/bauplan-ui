# frozen_string_literal: true
require "minitest/autorun"
require "nokogiri"
require "json"
require_relative "../../lib/timbre_ui"

class NavigationModuleTest < Minitest::Test
  NAMES = %w[accordion collapsible breadcrumb navigation_menu pagination sidebar tabs carousel resizable scroll_area direction aspect_ratio].freeze
  CATALOG = JSON.parse(File.read(File.join(Timbre::ROOT, "catalog/navigation.json"))).freeze
  TEXT = {ui: :text, text: "Take 14"}.freeze

  def doc(**node) = Nokogiri::HTML5.fragment(Timbre.render(node))
  def invalid(pattern, **node) = assert_match(pattern, assert_raises(Timbre::Invalid) { Timbre.render(node) }.message)

  def test_catalog_is_complete_and_renders_closed_markup
    assert_equal NAMES.sort, CATALOG.keys.sort
    CATALOG.each do |name, entry|
      assert_equal name, entry.dig("example", "ui")
      assert_equal %w[description example notes variants], entry.keys
      [entry["example"], *entry["variants"].values].each_with_index do |node, i|
        fragment = Nokogiri::HTML5.fragment(Timbre.render(node, scope: "#{name}-#{i}"))
        assert_empty fragment.css("[style]"), name
        fragment.css("[class]").each { |el| el["class"].split.each { |token| assert_match(/\Atmb-/, token) } }
        ids = fragment.css("[id]").map { |el| el["id"] }
        assert_equal ids.uniq, ids, name
        %w[aria-controls aria-labelledby popovertarget].each do |ref|
          fragment.css("[#{ref}]").each { |el| assert_includes ids, el[ref], "#{name} #{ref}" }
        end
      end
    end
  end

  def test_root_hooks_and_escaping
    CATALOG.each do |name, entry|
      root = doc(**entry["example"].transform_keys(&:to_sym), id: "host", data: {controller: "studio"}).element_children.first
      assert_equal %w[host studio], [root["id"], root["data-controller"]], name
    end
    html = Timbre.render(ui: :tabs, label: "<x>", items: [{value: "a", label: "<img src=x>", children: [TEXT]}])
    refute_includes html, "<img"
  end

  def test_accordion_ownership
    item = {title: "One", open: true, children: [TEXT]}
    invalid(/accordion.items.*multiple/, ui: :accordion, items: [item, item])
    assert_equal 2, doc(ui: :accordion, multiple: true, items: [item, item]).css("details[open]:not([name])").size
    exclusive = doc(ui: :accordion, items: [item, {title: "Two", children: [TEXT]}])
    assert_equal 1, exclusive.css("details").map { |el| el["name"] }.uniq.size
    disabled = doc(ui: :accordion, items: [item.merge(disabled: true)])
    assert_empty disabled.css("details")
    refute_includes disabled.text, "Take 14"
  end

  def test_breadcrumb_collapse_keeps_every_level_once
    trail = ->(count, **opts) { doc(ui: :breadcrumb, items: (1..count).map { |i| {label: "L#{i}", href: "/#{i}"} }, **opts) }
    assert_empty trail.(4).css("[popover]")
    long = trail.(7, max: 3)
    assert_equal %w[L2 L3 L4 L5], long.css("[popover] a").map { |a| a.text.strip }
    assert_equal %w[L1 L6 L7], long.css("nav > ol > li > a").map { |a| a.text.strip }
    assert_equal ["L7"], long.css("[aria-current=page]").map { |a| a.text.strip }
  end

  def test_exactly_one_destination
    link = {label: "Mixer", href: "/mixer"}
    nav = ->(item) { {ui: :navigation_menu, label: "Main", items: [item]} }
    invalid(/navigation_menu.items\[0\].*exactly one/, **nav.({label: "Create"}))
    invalid(/exactly one/, **nav.({label: "Create", href: "/", links: [link]}))
    invalid(/require links/, **nav.({label: "Create", href: "/", intro: "Hi"}))
    side = {ui: :sidebar, label: "Studio", brand: {title: "North"}, groups: [{links: [{label: "Empty"}]}], children: [TEXT]}
    invalid(/sidebar.groups\[0\].links\[0\]/, **side)
  end

  def test_pagination_modes_and_window
    pages = ->(page, total, **opts) { doc(ui: :pagination, mode: :pages, page: page, pages: total, href: "/tracks?page={page}", **opts) }
    numbers = ->(fragment) { fragment.css("ol a").map(&:text) }
    assert_equal %w[1], numbers.(pages.(1, 1))
    assert_equal %w[1 2 3 4 5 20], numbers.(pages.(1, 20))
    assert_equal %w[1 9 10 11 20], numbers.(pages.(10, 20))
    assert_equal %w[1 16 17 18 19 20], numbers.(pages.(20, 20))
    assert_equal %w[1 2 3 4 5 6 7], numbers.(pages.(4, 7))
    assert_equal "/tracks?page=9", pages.(10, 20).at_css("[rel=prev]")["href"]
    assert_equal "true", pages.(20, 20).at_css("[data-tmb-step=next]")["aria-disabled"]
    base = {ui: :pagination, mode: :pages, pages: 3, page: 1, href: "/?p={page}"}
    invalid(/expected 1 to 3, got 9/, **base, page: 9)
    invalid(/\{page\} placeholder/, **base, href: "/tracks")
    invalid(/\$\.next: incompatible/, **base, next: "/x")
    invalid(/\$\.href: required/, **base.except(:href))
    invalid(/\$\.page: incompatible/, ui: :pagination, mode: :cursor, page: 1)
    assert_equal 2, doc(ui: :pagination, mode: :cursor).css("[aria-disabled=true]:not([href])").size
  end

  def test_sidebar_modes
    node = {ui: :sidebar, label: "Studio", brand: {title: "North"}, groups: [{label: "Work", links: [
      {label: "Library", icon: "library", links: [{label: "Stems", href: "/stems", current: true}]}]}], children: [TEXT]}
    page = doc(**node)
    assert_equal "##{page.at_css('main')['id']}", page.at_css(".tmb-sidebar-skip")["href"]
    assert page.at_css("details[open] a[aria-current=page]")
    assert_empty doc(**node, mode: :embedded).css("main,.tmb-sidebar-skip")
    rail = doc(**node, collapsed: true)
    assert_equal "false", rail.at_css("[data-tmb-toggle=rail]")["aria-expanded"]
    assert_equal "Library", rail.at_css("summary")["title"]
  end

  def test_tabs_selection
    items = [{value: "a", label: "A", disabled: true, children: [TEXT]}, {value: "b", label: "B", children: [TEXT]}]
    tabs = doc(ui: :tabs, label: "Mix", items: items)
    assert_equal ["B"], tabs.css("[aria-selected=true][tabindex='0']").map(&:text)
    assert_equal 1, tabs.css("[role=tabpanel]:not([hidden])").size
    invalid(/tabs.value.*enabled tab: b/, ui: :tabs, label: "Mix", value: "a", items: items)
    invalid(/unique/, ui: :tabs, label: "Mix", items: [items[1], items[1]])
    invalid(/at least one/, ui: :tabs, label: "Mix", items: [items[0]])
  end

  def test_bounds_and_required_content
    invalid(/min <= size <= max/, ui: :resizable, label: "Resize", size: 20, min: 30, first: [TEXT], second: [TEXT])
    assert_nil doc(ui: :resizable, label: "Resize", disabled: true, first: [TEXT], second: [TEXT]).at_css("[role=separator]")["tabindex"]
    assert_equal 2, doc(ui: :carousel, label: "Rooms", slides: [{children: [TEXT]}]).css("button[disabled]").size
    invalid(/children: expected at least 1/, ui: :scroll_area, label: "Queue", children: [])
    invalid(/children: expected at least 1/, ui: :direction, dir: :rtl, children: [])
    invalid(/ratio/, ui: :aspect_ratio, ratio: "5/4", child: TEXT)
  end
end
