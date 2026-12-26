# frozen_string_literal: true
require "minitest/autorun"
require "nokogiri"
require "json"
require "i18n"
require_relative "../lib/bauplan_ui"

class I18nNavigationTest < Minitest::Test
  TEXT = {ui: :text, text: "Take 14"}.freeze
  GERMAN = {
    accordion: {unavailable: "Nicht verfügbar"},
    collapsible: {unavailable: "Gesperrt"},
    breadcrumb: {label: "Pfad", hidden_levels: {one: "%{count} verborgene Ebene zeigen", other: "%{count} verborgene Ebenen zeigen"}},
    pagination: {label: "Seiten", previous: "Zurück", next: "Weiter", skipped: "Übersprungene Seiten",
      page: "Seite %{page}", position: "Seite %{page} von %{total}"},
    sidebar: {skip: "Zum Inhalt", open: "%{label} öffnen", shortcuts: "%{label}: Kurzwahl"},
    carousel: {roledescription: "Karussell", slide: "Folie", previous: "Vorige Folie", next: "Nächste Folie",
      slides: "Folien: %{label}", position: "%{index} von %{total}", range: "%{from}–%{to} von %{total}",
      named_slide: "%{label}, %{index} von %{total}"}
  }.freeze

  def setup
    @backend = I18n.backend
    I18n.backend = I18n::Backend::Simple.new
    I18n.backend.store_translations(:en, language: "English")
    I18n.config.clear_available_locales_set
    I18n.backend.store_translations(:de, bauplan_ui: GERMAN)
  end

  def teardown
    I18n.backend = @backend
    I18n.config.clear_available_locales_set
  end

  def doc(**node) = Nokogiri::HTML5.fragment(BauplanUI.render(node))
  def german(**node) = I18n.with_locale(:de) { doc(**node) }
  def labels(fragment, css) = fragment.css(css).map { |el| el["aria-label"] }

  def test_unavailable_sections
    accordion = {ui: :accordion, items: [{title: "One", disabled: true, children: [TEXT]}]}
    collapsible = {ui: :collapsible, label: "Two", disabled: true, children: [TEXT]}
    assert_equal "Unavailable", doc(**accordion).at_css(".bpu-sr").text
    assert_equal "Unavailable", doc(**collapsible).at_css(".bpu-sr").text
    assert_equal "Nicht verfügbar", german(**accordion).at_css(".bpu-sr").text
    assert_equal "Gesperrt", german(**collapsible).at_css(".bpu-sr").text
  end

  def test_breadcrumb_counts_hidden_levels_and_keeps_authored_label
    trail = ->(count, **own) { {ui: :breadcrumb, max: 3, items: (1..count).map { |i| {label: "L#{i}", href: "/#{i}"} }, **own} }
    assert_equal ["Show 1 hidden level"], labels(doc(**trail.(4)), "button")
    assert_equal ["Show 4 hidden levels"], labels(doc(**trail.(7)), "button")
    assert_equal ["1 verborgene Ebene zeigen"], labels(german(**trail.(4)), "button")
    assert_equal ["4 verborgene Ebenen zeigen"], labels(german(**trail.(7)), "button")
    assert_equal "Breadcrumb", doc(**trail.(2)).at_css("nav")["aria-label"]
    assert_equal "Pfad", german(**trail.(2)).at_css("nav")["aria-label"]
    assert_equal "Project", german(**trail.(2, label: "Project")).at_css("nav")["aria-label"]
  end

  def test_pagination_words_and_page_numbers
    node = {ui: :pagination, mode: "pages", page: 6, pages: 24, href: "/sheets?page={page}"}
    english, translated = doc(**node), german(**node)
    assert_equal "Pagination", english.at_css("nav")["aria-label"]
    assert_equal %w[Previous Next], english.css(".bpu-page-word").map(&:text)
    assert_equal "Page 6 of 24", english.at_css(".bpu-pages-compact").text
    assert_includes labels(english, "a.bpu-page"), "Page 24"
    assert_equal "Seiten", translated.at_css("nav")["aria-label"]
    assert_equal %w[Zurück Weiter], translated.css(".bpu-page-word").map(&:text)
    assert_equal "Seite 6 von 24", translated.at_css(".bpu-pages-compact").text
    assert_includes labels(translated, "a.bpu-page"), "Seite 24"
    assert_equal ["Übersprungene Seiten"], translated.css(".bpu-pages-gap .bpu-sr").map(&:text).uniq
    assert_equal english.css("a").map { |a| a["href"] }, translated.css("a").map { |a| a["href"] }
    assert_equal "Sheets", german(**node, label: "Sheets").at_css("nav")["aria-label"]
  end

  def test_sidebar_and_app_shell_built_ins_keep_authored_labels
    links = [{label: "Overview", href: "/", icon: "box", primary: true}, {label: "Sheets", href: "/s", icon: "file", primary: true}]
    base = {label: "Studio", brand: {title: "North"}, groups: [{links: links}]}
    [{ui: :sidebar, children: [TEXT]}, {ui: :app_shell, main: [TEXT]}].each do |shell|
      english, translated = doc(**shell, **base), german(**shell, **base)
      assert_equal "Skip to content", english.at_css(".bpu-sidebar-skip").text
      assert_equal "Open Studio", english.at_css("[data-bpu-toggle=drawer]")["aria-label"]
      assert_equal "Studio shortcuts", english.at_css(".bpu-bottomnav")["aria-label"]
      assert_equal "Zum Inhalt", translated.at_css(".bpu-sidebar-skip").text
      assert_equal "Studio öffnen", translated.at_css("[data-bpu-toggle=drawer]")["aria-label"]
      assert_equal "Studio: Kurzwahl", translated.at_css(".bpu-bottomnav")["aria-label"]
      assert_equal "Studio", translated.at_css("[data-bpu-toggle=rail]")["aria-label"]
      assert_equal english.css(".bpu-nav-label").map(&:text), translated.css(".bpu-nav-label").map(&:text)
    end
  end

  def test_carousel_initial_text_and_browser_templates
    node = {ui: :carousel, label: "Rooms", slides: [{label: "Atrium", children: [TEXT]}, {children: [TEXT]}]}
    english, translated = doc(**node), german(**node)
    assert_equal "1 of 2", english.at_css("[role=status]").text
    assert_equal ["Atrium, 1 of 2", "2 of 2"], labels(english, ".bpu-carousel-slide")
    assert_equal ["Previous slide", "Next slide"], labels(english, "button")
    assert_equal "Rooms slides", english.at_css(".bpu-carousel-track")["aria-label"]
    assert_equal "carousel", english.at_css("section")["aria-roledescription"]
    assert_equal ["slide"], english.css(".bpu-carousel-slide").map { |el| el["aria-roledescription"] }.uniq

    assert_equal "1 von 2", translated.at_css("[role=status]").text
    assert_equal ["Atrium, 1 von 2", "2 von 2"], labels(translated, ".bpu-carousel-slide")
    assert_equal ["Vorige Folie", "Nächste Folie"], labels(translated, "button")
    assert_equal "Folien: Rooms", translated.at_css(".bpu-carousel-track")["aria-label"]
    assert_equal "Karussell", translated.at_css("section")["aria-roledescription"]
    assert_equal ["Folie"], translated.css(".bpu-carousel-slide").map { |el| el["aria-roledescription"] }.uniq
    assert_equal "Rooms", translated.at_css("section")["aria-label"]

    # Templates reach the browser unexpanded, on the stable root the script reads.
    assert_includes english.at_css("section")["data-bpu-i18n"], "%{from}–%{to} of %{total}"
    assert_includes translated.at_css("section")["data-bpu-i18n"], "%{from}–%{to} von %{total}"
    assert_includes translated.at_css("section")["data-bpu-i18n"], "%{index} von %{total}"
  end
end
