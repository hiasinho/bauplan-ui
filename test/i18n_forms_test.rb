# frozen_string_literal: true
# Built-in strings of the forms and fields modules follow I18n; authored text stays as written.

require "minitest/autorun"
require "nokogiri"
require "i18n"
require_relative "../lib/bauplan_ui"

class I18nFormsTest < Minitest::Test
  GERMAN = {
    native_select: {no_options: "Keine Optionen"},
    input_group: {show: "%{label} anzeigen"},
    slider: {value_text: "%{unit}: %{value}"},
    combobox: {show_options: "Optionen für %{label} anzeigen", no_matches: "Keine Treffer"},
    multi_select: {placeholder: "Auswählen …", no_options: "Nichts zur Wahl", no_matches: "Nichts gefunden",
                   search: "Suchen", search_label: "%{label} durchsuchen", clear: "Leeren", clear_label: "%{label} leeren",
                   selected: {one: "%{count} gewählt", other: "Gewählt: %{count}"},
                   required: "Mindestens eine Option wählen.", list_separator: "; "},
    file_upload: {prompt_one: "Datei wählen oder ablegen", prompt_many: "Dateien wählen oder ablegen",
                  current_files: "Vorhandene Dateien für %{label}", keep: "Behalten", keep_file: "%{name} behalten",
                  selected_for: "Ausgewählt für %{label}", remove: "Entfernen", remove_file: "%{name} entfernen",
                  uploading: "%{name} wird hochgeladen", failed: "Hochladen fehlgeschlagen.", size_kb: "%{size} kB"}
  }.freeze
  OPTIONS = [{value: "a", label: "Atrium"}, {value: "b", label: "Brick"}].freeze

  def setup
    @backend = I18n.backend
    I18n.backend = I18n::Backend::Simple.new
    I18n.backend.store_translations(:en, language: "English")
    I18n.backend.store_translations(:de, bauplan_ui: GERMAN)
    I18n.config.clear_available_locales_set
  end

  def teardown
    I18n.backend = @backend
    I18n.config.clear_available_locales_set
  end

  def fragment(locale = :de, **node)
    I18n.with_locale(locale) { Nokogiri::HTML5.fragment(BauplanUI.render(node, scope: "t")) }
  end

  def messages(el) = JSON.parse(el["data-bpu-i18n"])

  # What assistive technology reads: every text node, the visually hidden ones included.
  def shown(el) = el.dup.tap { |copy| copy.css(".bpu-sr,[hidden]").each(&:remove) }.text.squeeze(" ").strip

  def test_form_controls_translate_their_own_strings
    select = fragment(ui: :native_select, label: "Raum", options: [])
    assert_equal "Keine Optionen", select.at_css("option").text

    group = fragment(ui: :input_group, label: "Schlüssel", type: "password", reveal: true)
    button = group.at_css("[data-bpu-reveal]")
    assert_equal "Schlüssel anzeigen", button["title"]
    assert_equal "Schlüssel anzeigen", button.at_css(".bpu-sr").text

    combo = fragment(ui: :combobox, label: "Büro", options: OPTIONS)
    assert_equal "Optionen für Büro anzeigen", combo.at_css(".bpu-combobox-toggle")["aria-label"]
    assert_equal "Keine Treffer", combo.at_css(".bpu-combobox-empty").text
  end

  def test_slider_formats_its_value_and_hands_the_template_to_the_script
    doc = fragment(ui: :slider, label: "Höhe", value: 40, unit: "cm")
    assert_equal "cm: 40", doc.at_css("input")["aria-valuetext"]
    root = doc.at_css(".bpu-slider")
    assert_equal "de", messages(root)["locale"]
    assert_equal "%{unit}: %{value}", messages(root)["messages"]["value_text"]
    assert_nil fragment(ui: :slider, label: "Höhe").at_css("[data-bpu-i18n]")
  end

  def test_multi_select_translates_counts_names_and_word_order
    doc = fragment(ui: :multi_select, label: "Räume", name: "r[]", values: %w[a b], options: OPTIONS)
    assert_equal "Atrium; Brick", doc.at_css(".bpu-multi-select-value").text
    badge = doc.at_css(".bpu-multi-select-count")
    assert_equal "2 (Gewählt: 2)", badge.text, "leading words are read after the number, so the name keeps the visible text"
    assert_equal "2", shown(badge), "only the number is visible"
    assert_equal "Gewählt: 2", doc.at_css(".bpu-multi-select-foot > span").text
    clear = doc.at_css("[data-bpu-clear]")
    assert_equal "Räume Leeren", clear.text, "the visible word keeps its own casing"
    assert_equal "Leeren", shown(clear)
    search = doc.at_css("input[type=search]")
    assert_equal ["Räume durchsuchen", "Suchen"], [search["aria-label"], search["placeholder"]]
    assert_equal "Nichts gefunden", doc.at_css(".bpu-multi-select-empty").text
    payload = messages(doc.at_css("fieldset"))["messages"]
    assert_equal "Mindestens eine Option wählen.", payload["required"]
    assert_equal "%{count} gewählt", payload["selected"]["one"]

    one = fragment(ui: :multi_select, label: "Räume", name: "r[]", values: %w[a], options: OPTIONS)
    assert_equal "1 gewählt", one.at_css(".bpu-multi-select-foot > span").text
    assert_equal "Auswählen …", fragment(ui: :multi_select, label: "Räume", name: "r[]", options: OPTIONS).at_css(".bpu-multi-select-value").text
    assert_equal "Nichts zur Wahl", fragment(ui: :multi_select, label: "Räume", name: "r[]", options: []).at_css(".bpu-multi-select-value").text
  end

  def test_file_upload_translates_server_and_script_strings
    doc = fragment(ui: :file_upload, label: "Pläne", name: "p[]", multiple: true, files: [{value: "x", label: "Grundriss.pdf"}])
    assert_equal "Dateien wählen oder ablegen", doc.at_css(".bpu-file-prompt").text
    assert_equal "Vorhandene Dateien für Pläne", doc.at_css(".bpu-file-kept")["aria-label"]
    keep = doc.at_css(".bpu-file-keep")
    assert_equal "Grundriss.pdf Behalten", keep.text
    assert_equal "Behalten", shown(keep)
    assert_equal "Ausgewählt für Pläne", doc.at_css(".bpu-file-list")["aria-label"]
    template = Nokogiri::HTML5.fragment(doc.at_css("template").inner_html)
    assert_equal "Entfernen", template.at_css("[data-bpu-file-remove]")["title"]
    assert_equal "Hochladen fehlgeschlagen.", template.at_css(".bpu-file-error").text
    payload = messages(doc.at_css("[data-bpu-upload]"))["messages"]
    assert_equal "%{name} entfernen", payload["remove_file"]
    assert_equal "%{size} kB", payload["size_kb"]
    assert_equal "%{size} MB", payload["size_mb"], "an untranslated key keeps the English default"
    assert_equal "Datei wählen oder ablegen", fragment(ui: :file_upload, label: "Plan").at_css(".bpu-file-prompt").text
  end

  def test_authored_text_is_never_replaced
    assert_equal "Frei", fragment(ui: :native_select, label: "R", options: [], empty: "Frei").at_css("option").text
    assert_equal "Nope", fragment(ui: :combobox, label: "R", options: OPTIONS, empty: "Nope").at_css(".bpu-combobox-empty").text
    doc = fragment(ui: :multi_select, label: "R", name: "r[]", options: OPTIONS, placeholder: "Pick", empty: "Nope")
    assert_equal "Pick", doc.at_css(".bpu-multi-select-value").text
    assert_equal "Nope", doc.at_css(".bpu-multi-select-empty").text
    assert_equal "Drop it", fragment(ui: :file_upload, label: "P", prompt: "Drop it").at_css(".bpu-file-prompt").text
  end

  def test_a_partly_translated_phrase_keeps_the_name_readable
    I18n.backend.store_translations(:fr, bauplan_ui: {file_upload: {keep: "Garder"}, multi_select: {clear: "Vider"}})
    I18n.config.clear_available_locales_set
    keep = fragment(:fr, ui: :file_upload, label: "P", name: "p", files: [{value: "x", label: "a.pdf"}]).at_css(".bpu-file-keep")
    assert_equal "Garder a.pdf", keep.text
    clear = fragment(:fr, ui: :multi_select, label: "Salles", name: "r[]", options: OPTIONS).at_css("[data-bpu-clear]")
    assert_equal "Vider Salles", clear.text
  end

  def test_english_reads_as_before
    doc = fragment(:en, ui: :multi_select, label: "Rooms", name: "r[]", values: %w[a b], options: OPTIONS)
    assert_equal "Atrium, Brick", doc.at_css(".bpu-multi-select-value").text
    assert_equal "2 selected", doc.at_css(".bpu-multi-select-count").text
    assert_equal "2 selected", doc.at_css(".bpu-multi-select-foot > span").text
    assert_equal "Clear Rooms", doc.at_css("[data-bpu-clear]").text
    keep = fragment(:en, ui: :file_upload, label: "P", name: "p", files: [{value: "x", label: "a.pdf"}]).at_css(".bpu-file-keep")
    assert_equal "Keep a.pdf", keep.text
  end
end
