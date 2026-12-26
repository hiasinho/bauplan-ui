# frozen_string_literal: true
require "minitest/autorun"
require "nokogiri"
require "json"
require_relative "../../lib/bauplan_ui"

class NavigationModuleTest < Minitest::Test
  NODES = %w[accordion collapsible breadcrumb navigation_menu pagination sidebar bottom_navigation tabs carousel resizable scroll_area direction aspect_ratio].freeze
  CATALOG = JSON.parse(File.read(File.join(BauplanUI::ROOT, "catalog/navigation.json"))).freeze
  TEXT = {ui: :text, text: "Take 14"}.freeze

  def doc(**node) = Nokogiri::HTML5.fragment(BauplanUI.render(node))
  def invalid(pattern, **node) = assert_match(pattern, assert_raises(BauplanUI::Invalid) { BauplanUI.render(node) }.message)

  def test_catalog_is_complete_and_renders_closed_markup
    assert_equal NODES.sort, CATALOG.keys.sort
    NODES.each do |name|
      entry = CATALOG.fetch(name)
      assert_equal name, entry.dig("example", "ui")
      assert_equal %w[description example notes variants], entry.keys - %w[adaptive]
      [entry["example"], *entry["variants"].values].each_with_index do |node, i|
        fragment = Nokogiri::HTML5.fragment(BauplanUI.render(node, scope: "#{name}-#{i}"))
        assert_empty fragment.css("[style]"), name
        fragment.css("[class]").each { |el| el["class"].split.each { |token| assert_match(/\Abpu-/, token) } }
        ids = fragment.css("[id]").map { |el| el["id"] }
        assert_equal ids.uniq, ids, name
        %w[aria-controls aria-labelledby popovertarget].each do |ref|
          fragment.css("[#{ref}]").each { |el| assert_includes ids, el[ref], "#{name} #{ref}" }
        end
      end
    end
  end

  def test_every_example_and_variant_passes_semantic_lint
    NODES.each do |name|
      CATALOG.fetch(name).then { |entry| [entry["example"], *entry["variants"].values] }.each do |node|
        assert_empty BauplanUI.lint(node, document: true), name
      end
    end
  end

  def test_root_hooks_and_escaping
    CATALOG.each do |name, entry|
      root = doc(**entry["example"].transform_keys(&:to_sym), id: "host", data: {controller: "studio"}).element_children.first
      assert_equal %w[host studio], [root["id"], root["data-controller"]], name
    end
    html = BauplanUI.render(ui: :tabs, label: "<x>", items: [{value: "a", label: "<img src=x>", children: [TEXT]}])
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
    assert_equal "true", pages.(20, 20).at_css("[data-bpu-step=next]")["aria-disabled"]
    base = {ui: :pagination, mode: :pages, pages: 3, page: 1, href: "/?p={page}"}
    invalid(/expected 1 to 3, got 9/, **base, page: 9)
    invalid(/\{page\} placeholder/, **base, href: "/tracks")
    invalid(/\$\.next: incompatible/, **base, next: "/x")
    invalid(/\$\.href: .*required/, **base.except(:href))
    invalid(/\$\.page: incompatible/, ui: :pagination, mode: :cursor, page: 1)
    assert_equal 2, doc(ui: :pagination, mode: :cursor).css("[aria-disabled=true]:not([href])").size
  end

  def test_pagination_templates_frames_and_actions
    base = {ui: :pagination, mode: :pages, page: 2, pages: 3}
    ["?q=a&page={page}", "?q=a&page=%7Bpage%7D", "?q=a&page=%7bpage%7d"].each do |href|
      assert_equal %w[1 1 2 3 3].map { |i| "?q=a&page=#{i}" }, doc(**base, href: href).css("a").map { |a| a["href"] }
    end
    framed = doc(**base, href: "/t?page={page}", frame: "tracks")
    assert_equal ["tracks"], framed.css("a").map { |a| a["data-turbo-frame"] }.uniq
    assert_equal %w[prev next], framed.css("a[rel]").map { |a| a["rel"] }
    acting = doc(**base, action: "takes#page")
    assert_empty acting.css("a")
    assert_equal %w[1 1 2 3 3], acting.css("button").map { |b| b["data-takes-page-param"] }
    assert_equal acting.css("button").map { |b| b["data-page"] }, acting.css("button").map { |b| b["data-takes-page-param"] }
    assert_equal ["click->takes#page"], acting.css("button").map { |b| b["data-action"] }.uniq
    assert_equal "2", acting.at_css("[aria-current=page]").text
    assert acting.css("[rel]").empty?
    edge = doc(**base, page: 3, action: "takes#page").at_css("[data-bpu-step=next]")
    assert edge["disabled"]
    assert_nil edge["data-action"]
    off = doc(**base, href: "/t?page={page}", disabled: true)
    assert_equal 5, off.css("button[disabled]").size
    assert_nil off.at_css("nav")["disabled"]
    assert_equal %w[sm md lg], [[6, 24, 1], [4, 1_000_000, 2], [500_000, 1_000_000, 2]].map { |page, pages, siblings|
      doc(**base, page: page, pages: pages, siblings: siblings, href: "?p={page}").at_css("nav")["data-bpu-room"] }
    invalid(/choose href or action/, **base, href: "?p={page}", action: "takes#page")
    invalid(/incompatible/, ui: :pagination, mode: :cursor, action: "takes#page")
    cursor = doc(ui: :pagination, mode: :cursor, next: "?after=9", frame: "events")
    assert_equal ["?after=9", "events", "next"], cursor.at_css("a[href]").then { |a| [a["href"], a["data-turbo-frame"], a["rel"]] }
  end

  def test_unified_interactions
    links = [{label: "Frame", href: "/a", frame: "main"}, {label: "Act", action: "nav#go"}, {label: "New", href: "/b", target: "_blank"},
      {label: "Archive", href: "/c", method: "patch", confirm: "Archive?"}, {label: "Off", href: "/d", disabled: true}, {label: "Soon", disabled: true}]
    check = lambda do |html, css|
      items = html.css(css)
      assert_equal %w[a button a button button button], items.map(&:name), css
      assert_equal "main", items[0]["data-turbo-frame"]
      assert_equal "click->nav#go", items[1]["data-action"]
      assert_equal "noopener", items[2]["rel"]
      assert_equal %w[patch /c Archive?], %w[data-bpu-method data-bpu-url data-bpu-question].map { |key| items[3][key] }
      items.to_a.last(2).each { |el| assert el["disabled"]; assert_nil el["href"] }
    end
    side = ->(list) { doc(ui: :sidebar, label: "Studio", brand: {title: "North", action: "org#open"}, groups: [{links: list}], children: [TEXT]) }
    check.(side.(links), ".bpu-nav-link")
    check.(side.([{label: "More", links: links}]), "details li > .bpu-nav-link")
    assert_equal "click->org#open", side.(links).at_css("button.bpu-sidebar-brand")["data-action"]
    check.(doc(ui: :navigation_menu, label: "Main", items: links), ".bpu-navmenu-top")
    menu = ->(**feature) { doc(ui: :navigation_menu, label: "Main", items: [{label: "More", feature: {title: "Hi", src: "/art/court.webp", **feature}, links: links}]) }
    check.(menu.(href: "/x"), ".bpu-navmenu-link")
    assert_equal "button", menu.(action: "nav#go").at_css(".bpu-navmenu-feature").name
    invalid(/items\[0\]\.feature.*href or action/, ui: :navigation_menu, label: "Main", items: [{label: "More", feature: {title: "Hi", src: "/a.webp"}, links: links}])
    invalid(/links\[0\].*href or action/, ui: :navigation_menu, label: "Main", items: [{label: "More", links: [{label: "Nowhere"}]}])
    invalid(/disabled: .*not links/, ui: :navigation_menu, label: "Main", items: [{label: "More", disabled: true, links: links}])
    check.(doc(ui: :breadcrumb, max: 12, items: links[0..4] + [{label: "Off", action: "nav#go", disabled: true}]), "ol .bpu-crumb")
    hidden = doc(ui: :breadcrumb, max: 2, items: links[0..3] + [{label: "Here"}])
    assert_equal %w[button a button], hidden.css("[popover] .bpu-nav-link").map(&:name)
    tab = doc(ui: :tabs, label: "Mix", items: [{value: "a", label: "A", action: "mix#load", children: [TEXT]}]).at_css("[role=tab]")
    assert_equal %w[click->mix#load a button], %w[data-action data-mix-value-param type].map { |key| tab[key] }
  end

  def test_sidebar_modes
    node = {ui: :sidebar, label: "Studio", brand: {title: "North"}, groups: [{label: "Work", links: [
      {label: "Library", icon: "library", links: [{label: "Stems", href: "/stems", current: true}]}]}], children: [TEXT]}
    page = doc(**node)
    assert_equal "##{page.at_css('main')['id']}", page.at_css(".bpu-sidebar-skip")["href"]
    assert page.at_css("details[open] a[aria-current=page]")
    assert_empty doc(**node, mode: :embedded).css("main,.bpu-sidebar-skip")
    rail = doc(**node, collapsed: true)
    assert_equal "false", rail.at_css("[data-bpu-toggle=rail]")["aria-expanded"]
    assert_equal "Library", rail.at_css("summary")["title"]
  end

  def test_sidebar_content_and_primary_links
    link = ->(label, **own) { {label: label, icon: "folder", href: "/#{label.downcase}", **own} }
    side = ->(links, **own) { {ui: :sidebar, label: "Studio", brand: {title: "North"}, groups: [{links: links}], children: [TEXT], **own} }
    plain = doc(**side.([link.("Home")]))
    assert_equal "wide", plain.at_css(".bpu-sidebar")["data-bpu-content"]
    assert_empty plain.css(".bpu-bottomnav")
    assert_equal "compact", doc(**side.([link.("Home")], content: :compact)).at_css(".bpu-sidebar")["data-bpu-content"]
    both = [link.("Home", primary: true, current: true), link.("Files"), {label: "New", icon: "plus", href: "/takes", method: "post", badge: "2", primary: true}]
    html = doc(**side.(both))
    bar = html.at_css(".bpu-sidebar-main > nav.bpu-bottomnav")
    assert_equal ["Home", "New2"], bar.css("li").map(&:text)
    assert_equal "Studio shortcuts", bar["aria-label"]
    assert_equal "page", bar.at_css("a")["aria-current"]
    assert_equal "post", bar.at_css("button")["data-bpu-method"]
    assert_empty html.css("main .bpu-bottomnav")
    assert_equal 3, html.css(".bpu-sidebar-panel li").size, "primary links stay in the drawer"
    invalid(/2 to 5 destinations, got 1/, **side.([link.("Home", primary: true)]))
    invalid(/links\[0\]\.primary.*requires icon/, **side.([link.("Home", primary: true).except(:icon), link.("Files", primary: true)]))
    invalid(/links\[0\]\.primary.*not links/, **side.([{label: "More", icon: "folder", primary: true, links: [link.("Home").except(:icon)]}, link.("Files", primary: true)]))
  end

  def test_bottom_navigation
    item = ->(label, **own) { {label: label, icon: "folder", href: "/#{label.downcase}", **own} }
    bar = ->(items, **own) { {ui: :bottom_navigation, label: "Main", items: items, **own} }
    html = doc(**bar.([item.("Home", current: true), {label: "Search", icon: "search", action: "search#open", badge: "9"}, item.("Later", disabled: true)]))
    nav = html.at_css("nav")
    assert_equal ["Main", "page"], [nav["aria-label"], nav["data-bpu-mode"]]
    assert_equal %w[a button button], html.css(".bpu-bottomnav-link").map(&:name)
    assert_equal ["Home"], html.css("[aria-current=page]").map(&:text)
    assert_equal ["click->search#open", "Search9"], html.at_css("button").then { |el| [el["data-action"], el.text] }
    assert html.css("button").last["disabled"]
    invalid(/2 to 5 destinations, got 1/, **bar.([item.("Home")]))
    invalid(/2 to 5 destinations, got 6/, **bar.([item.("Home")] * 6))
    invalid(/only one destination/, **bar.([item.("Home", current: true), item.("Files", current: true)]))
    invalid(/items\[1\].*href or action/, **bar.([item.("Home"), {label: "Files", icon: "folder"}]))
    invalid(/icon.*required|expected/, **bar.([item.("Home"), {label: "Files", href: "/files"}]))
  end

  def test_navigation_menu_is_complete_without_script
    html = doc(ui: :navigation_menu, label: "Main", items: [{label: "Home", href: "/"}, {label: "More", links: [{label: "Files", href: "/files", current: true}]}])
    toggle, list = html.at_css(".bpu-navmenu-toggle"), html.at_css(".bpu-navmenu-list")
    assert_nil toggle["popovertarget"], "a list that is not a popover cannot be targeted"
    assert_nil list["popover"]
    assert_equal list["id"], toggle["aria-controls"]
    assert_equal "MainMore", toggle.text, "the button names the current section"
    assert_equal 1, html.css("[popovertarget]").size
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
