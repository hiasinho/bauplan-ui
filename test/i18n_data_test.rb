# frozen_string_literal: true
require "minitest/autorun"
require "i18n"
require "nokogiri"
require_relative "../lib/bauplan_ui"

class I18nDataTest < Minitest::Test
  MONTHS = [nil, *%w[janvier février mars avril mai juin juillet août septembre octobre novembre décembre]].freeze
  ABBR_MONTHS = [nil, *%w[janv. févr. mars avr. mai juin juil. août sept. oct. nov. déc.]].freeze
  DAYS = %w[dimanche lundi mardi mercredi jeudi vendredi samedi].freeze
  ABBR_DAYS = %w[dim lun mar mer jeu ven sam].freeze
  DATES = {month_names: MONTHS, abbr_month_names: ABBR_MONTHS, day_names: DAYS, abbr_day_names: ABBR_DAYS}.freeze

  # Eager loading first keeps Rails' own files from overwriting these entries later.
  def translated(date: nil, **messages, &block)
    original = I18n.backend
    I18n.backend = I18n::Backend::Simple.new
    I18n.backend.eager_load!
    I18n.backend.store_translations(:en, {date: date, bauplan_ui: messages}.compact)
    I18n.with_locale(:en, &block)
  ensure
    I18n.backend = original
  end

  def fragment(**node) = Nokogiri::HTML5.fragment(BauplanUI.render(node))
  def templates(root) = JSON.parse(root["data-bpu-i18n"])["messages"]
  def aria(doc, selector) = doc.at_css(selector)["aria-label"]

  def table(**props)
    fragment(ui: :data_table, label: "Plans", columns: [{key: "name", label: "Name", filter: true},
      {key: "area", label: "Area", type: :number}, {key: "due", label: "Due", type: :date}],
      rows: [[{value: "Atrium"}, {value: "1240.5"}, {value: "2027-07-04"}], [{value: "%{total}"}, {value: ""}, {value: ""}]], **props)
  end

  def calendar(**props) = fragment(ui: :calendar, label: "Visit", month: "2027-07-01", **props)

  def test_english_defaults
    translated do
      root = table.at_css("[data-bpu-data]")
      assert_equal "Jul 4, 2027", root.at_css("time").text
      assert_equal "%{from}–%{to} of %{total}", templates(root)["status"]
      cal = calendar(value: "2027-07-04").at_css("[data-bpu-cal]")
      assert_nil cal["data-bpu-names"], "English names are built into data.js"
      assert_equal "July 2027", cal.at_css("[data-bpu-title]").text
      assert_equal "Sunday, July 4, 2027", aria(cal, '[data-bpu-day="2027-07-04"]')
      assert_equal %w[Mo Tu We Th Fr Sa Su], cal.css("thead th").map(&:text)
    end
  end

  # data.js repeats the templates for standalone use; the two copies must not drift.
  def test_browser_fallbacks_match
    source = File.read(File.join(BauplanUI::ROOT, "assets/modules/data.js"))[/const ENGLISH = \{(.*?)\n  \};/m, 1]
    script = source.scan(/(\w+): '([^']*)'/).to_h
    ruby = BauplanUI::DATA_TABLE_MESSAGES.merge(BauplanUI::CALENDAR_MESSAGES)
    assert_equal ruby.transform_keys(&:to_s).transform_values { |text| text.is_a?(Hash) ? text[:other] : text }, script
  end

  def test_data_table_interface
    translated(date: DATES, number: {delimiter: "\u202F", separator: ","},
      data_table: {search: "Rechercher dans %{label}", placeholder: "Rechercher…", filter: "Filtrer par %{label}", any: "%{label} : tous",
        reset: "Effacer", columns: "Colonnes", visible_columns: "Colonnes visibles", selected_rows: "Lignes choisies",
        selected: {one: "%{count} choisie", other: "%{count} choisies"}, select_all: "Tout choisir", select_row: "Choisir %{value}",
        no_value: "Aucune valeur", date: "%{day} %{month} %{year}", empty: "Aucun projet", no_matches: "Aucun résultat",
        page_size: "Lignes par page", per_page: {one: "%{count} par page", other: "%{count} par page"},
        previous_page: "Page précédente", next_page: "Page suivante", status: "%{from} à %{to} sur %{total}"}) do
      doc = table(select_name: "ids[]", row_key: "name", column_menu: true, bulk_actions: [{ui: :button, label: "Archive"}])
      root = doc.at_css("[data-bpu-data]")
      assert_equal "Rechercher…", doc.at_css("[data-bpu-search]")["placeholder"]
      labels = doc.css("label").map { |el| el.text.strip }
      ["Rechercher dans Plans", "Filtrer par Name", "Lignes par page", "Tout choisir", "Choisir Atrium", "Choisir %{total}"].each { |text| assert_includes labels, text }
      assert_equal ["Name : tous", "Atrium", "%{total}"].sort, doc.css("[data-bpu-filter] option").map(&:text).sort
      assert_equal "Effacer", doc.at_css("[data-bpu-reset]").text.strip
      assert_equal "Colonnes", doc.at_css("[popovertarget]").text.strip
      assert_equal "Colonnes visibles", aria(doc, ".bpu-pop-menu")
      assert_equal "Lignes choisies", aria(doc, "[data-bpu-bulk]")
      assert_equal "0 choisies", doc.at_css("[data-bpu-selected]").text
      assert_equal "1\u202F240,5", doc.at_css('td[data-bpu-col="1"]').text
      assert_equal "1240.5", doc.at_css('td[data-bpu-col="1"]')["data-bpu-value"]
      assert_equal "4 juil. 2027", doc.at_css("time").text
      assert_equal "2027-07-04", doc.at_css("time")["datetime"]
      assert_equal "Aucune valeur", doc.at_css(".bpu-data-blank .bpu-sr").text
      assert_equal "Aucun résultat", doc.at_css("[data-bpu-none]").text
      assert_equal "Aucun projet", table(rows: []).at_css("[data-bpu-none]").text
      assert_equal "10 par page", doc.at_css("[data-bpu-size] option[selected]").text
      assert_equal ["Page précédente", "Page suivante"], doc.css("[data-bpu-page]").map { |el| el["title"] }
      assert_equal "%{from} à %{to} sur %{total}", templates(root)["status"]
      assert_equal "Page %{page} of %{pages}", templates(root)["pages"], "untranslated entries stay English"
      authored = table(placeholder: "Find", message: "Nothing", rows: [])
      assert_equal "Find", authored.at_css("[data-bpu-search]")["placeholder"]
      assert_equal "Nothing", authored.at_css("[data-bpu-none]").text
    end
  end

  def test_table_and_chart
    translated(table: {empty: "Rien"}, number: {delimiter: ".", separator: ","},
      chart: {view_data: "Voir", data: "Données : %{label}", axis: "Libellé", plot: "%{label}, flèches", percent: "%{number} %", millions: "%{number} M"}) do
      assert_equal "Rien", fragment(ui: :table, label: "A", headers: [{label: "B"}], rows: []).at_css(".bpu-state").text
      chart = {ui: :chart, label: "Views", labels: %w[A B], series: [{name: "Web", values: [-1_500_000, 2_500_000]}]}
      doc = fragment(**chart)
      assert_equal "Voir", doc.at_css("summary").text
      assert_equal "Données : Views", aria(doc, ".bpu-viz-data .bpu-scroll")
      assert_equal "Libellé", doc.at_css(".bpu-viz-data th").text
      assert_equal "Views, flèches", aria(doc, ".bpu-viz-plot")
      assert_equal "A: Web −1.500.000", aria(doc, "[data-bpu-point]")
      ticks = doc.css(".bpu-viz-ticks span").map(&:text)
      assert_includes ticks, "2 M"
      assert_includes ticks, "−2 M"
      assert_equal "Site", fragment(**chart, axis: "Site").at_css(".bpu-viz-data th").text
      donut = fragment(**chart, type: :donut, series: [{name: "Web", values: [1, 3]}])
      assert_equal ["25 %", "75 %"], donut.css("li small").map(&:text)
    end
  end

  def test_calendar_and_picker
    translated(date: DATES, calendar: {day: "%{weekday} %{day} %{month} %{year}", previous_month: "Mois précédent", next_month: "Mois suivant",
      month: "Mois", year: "Année", clear: "Effacer", nothing_scheduled: "Rien de prévu", select_date: "Choisissez une date"},
      date_picker: {start: "%{label}, début", end: "%{label}, fin", choose: "Choisir : %{label}",
        choose_from_calendar: "%{label} : calendrier", open_calendar: "Ouvrir"}) do
      events = [{date: "2027-07-14", label: "%{day}"}]
      doc = calendar(dropdowns: true, clearable: true, events: events)
      cal = doc.at_css("[data-bpu-cal]")
      assert_equal "2027-07", cal["data-bpu-cal"]
      assert_equal "juillet 2027", cal.at_css("[data-bpu-title]").text
      assert_equal "juillet 2027", aria(cal, "table")
      assert_equal "mercredi 14 juillet 2027, %{day}", aria(cal, '[data-bpu-day="2027-07-14"]')
      assert_equal %w[lu ma me je ve sa di], cal.css("thead th").map(&:text)
      assert_equal "lundi", cal.at_css("thead th")["abbr"]
      assert_equal ["Mois précédent", "Mois suivant"], cal.css("[data-bpu-step]").map { |el| el["aria-label"] }
      assert_equal %w[Mois Année], cal.css("[data-bpu-jump]").map { |el| el["aria-label"] }
      assert_equal ABBR_MONTHS.compact, cal.css("[data-bpu-jump=month] option").map(&:text)
      assert_equal "Effacer", cal.at_css("[data-bpu-clear-date]").text
      assert_equal "Choisissez une date", cal.at_css("[data-bpu-agenda]").text
      assert_equal "Rien de prévu", calendar(value: "2027-07-01", events: events).at_css("[data-bpu-agenda]").text
      names = JSON.parse(cal["data-bpu-names"])
      assert_equal [MONTHS.compact, MONTHS.compact, DAYS], names.values_at("months", "titles", "days")

      picker = fragment(ui: :date_picker, label: "Séjour", mode: :range)
      assert_equal ["Séjour, début", "Séjour, fin"], picker.css("input[type=date]").map { |el| el["aria-label"] }
      assert_equal ["Séjour : calendrier", "Ouvrir"], %w[aria-label title].map { |key| picker.at_css("[popovertarget]")[key] }
      assert_equal "Choisir : Séjour", aria(picker, "[role=dialog]")
    end
  end

  def test_name_lists
    inflected = [nil, *Array.new(12) { |i| "m#{i + 1}a" }]
    heading = [nil, *Array.new(12) { |i| "M#{i + 1}" }]
    translated(date: DATES, calendar: {month_names: inflected, title_month_names: heading}) do
      doc = calendar
      assert_equal "M7 2027", doc.at_css("[data-bpu-title]").text
      assert_includes aria(doc, '[data-bpu-day="2027-07-04"]'), "m7a"
    end
    # Sharing a prefix: two characters would label every column the same.
    translated(date: {abbr_day_names: ["CN", *(2..7).map { |i| "Th #{i}" }]}) do
      assert_equal ["Th 2", "Th 3", "Th 4", "Th 5", "Th 6", "Th 7", "CN"], calendar.css("thead th").map(&:text)
    end
    translated(date: {month_names: [nil, "janvier"], day_names: "x"}) do
      cal = calendar.at_css("[data-bpu-cal]")
      assert_equal "July 2027", cal.at_css("[data-bpu-title]").text
      assert_nil cal["data-bpu-names"]
    end
  end
end
