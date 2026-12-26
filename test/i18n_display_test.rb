# frozen_string_literal: true
require "minitest/autorun"
require "i18n"
require "nokogiri"
require_relative "../lib/bauplan_ui"

class I18nDisplayTest < Minitest::Test
  def translated(**messages, &block)
    original = I18n.backend
    I18n.backend = I18n::Backend::Simple.new
    I18n.backend.store_translations(:en, bauplan_ui: messages)
    I18n.with_locale(:en, &block)
  ensure
    I18n.backend = original
  end

  def fragment(**node)
    Nokogiri::HTML5.fragment(BauplanUI.render(node))
  end

  def test_status_and_action_labels_preserve_authored_values
    translated(alert: {dismiss: "Schließen", dismiss_label: "%{title} schließen"},
      spinner: {loading: "Laden"}, skeleton: {loading: "Inhalt laden"},
      progress: {indeterminate: "Läuft", percent: "%{value} %"},
      attachment: {uploading: "%{name} hochladen", download_label: "%{name} herunterladen"}) do
      dismiss = fragment(ui: :alert, title: "A & B", dismissible: true).at_css("button")
      assert_equal "Schließen", dismiss["title"]
      assert_equal "A & B schließen", dismiss["aria-label"]
      assert_equal "Laden", fragment(ui: :spinner).text
      assert_equal "Inhalt laden", fragment(ui: :skeleton).at_css("[role=status]")["aria-label"]
      assert_equal "Sync", fragment(ui: :spinner, label: "Sync").text
      assert_equal "Läuft", fragment(ui: :progress, label: "Plan").at_css("progress")["aria-valuetext"]
      progress = fragment(ui: :progress, label: "Plan", value: 42, show_value: true)
      assert_equal "42 %", progress.at_css("progress")["aria-valuetext"]
      assert_equal "42 %", progress.at_css(".bpu-progress-val").text
      custom = fragment(ui: :progress, label: "Plan", value: 42, value_text: "A-42")
      assert_equal "A-42", custom.at_css("progress").text
      assert_equal "A-42", custom.at_css(".bpu-progress-val").text
      file = {ui: :attachment, name: "A.pdf"}
      assert_equal "A.pdf hochladen", fragment(**file, status: "uploading").at_css("progress")["aria-label"]
      assert_equal "A.pdf herunterladen", fragment(**file, download: true, href: "/a").at_css("a[aria-label]")["aria-label"]
    end
  end

  def test_code_and_message_labels
    translated(code_block: {language: "Code en %{language}", copy_label: "Copier : %{label}", snippet: "Extrait"},
      message: {from: "De %{author}"},
      bubble: {composing: "Rédaction", sending: "Envoi", failed: "Échec", streaming: "En cours"},
      message_scroller: {jump_unread: {one: "%{count} nouveau message", other: "%{count} nouveaux messages"}}) do
      code = {ui: :code_block, code: "1 + 1"}
      assert_equal "Extrait", fragment(**code).at_css("[role=region]")["aria-label"]
      assert_equal "Copier : Code en Ruby", fragment(**code, language: "Ruby").at_css("button")["aria-label"]
      assert_equal "Copier : a.rb", fragment(**code, filename: "a.rb").at_css("button")["aria-label"]
      message = {ui: :message, author: "Ana", status: "streaming"}
      typing = fragment(**message)
      assert_equal "De Ana", typing.at_css("article")["aria-label"]
      assert_equal "Rédaction", typing.at_css("[role=status]")["aria-label"]
      {"pending" => "Envoi", "error" => "Échec", "streaming" => "En cours"}.each do |state, label|
        doc = fragment(**message, text: [{em: "Oui"}], status: state)
        assert_equal "Oui", doc.at_css(".bpu-bubble-text em").text
        assert_equal label, doc.at_css(".bpu-bubble-status").text
      end
      log = {ui: :message_scroller, label: "Chat", children: [message]}
      assert_equal "1 nouveau message", fragment(**log, unread_count: 1).at_css("button")["aria-label"]
      assert_equal "2 nouveaux messages", fragment(**log, unread_count: 2).at_css("button")["aria-label"]
    end
  end

  def test_questionnaire_defaults_and_overrides
    translated(questionnaire: {required: " (Pflicht)", other_note: "Notiz", other_placeholder: "Ergänzung",
      submit: "Senden", submitted: "Gesendet"}) do
      question = {id: "floor", prompt: "Etage", options: {eg: "EG"}, required: true, allow_other: true}
      survey = {ui: :questionnaire, title: "Haus", questions: [question]}
      doc = fragment(**survey)
      assert_includes doc.at_css("legend").text, " (Pflicht)"
      assert_equal "Notiz", doc.at_css("label[for]").text
      assert_equal "Ergänzung", doc.at_css("input[type=text]")["placeholder"]
      assert_equal "Senden", doc.at_css("button").text
      custom = fragment(**survey, submit_label: "OK", questions: [question.merge(other_placeholder: "")])
      assert_equal "OK", custom.at_css("button").text
      assert_equal "", custom.at_css("input[type=text]")["placeholder"]
      assert_equal "Gesendet", fragment(**survey, status: "submitted").at_css("[data-bpu-q-status]").text
    end
  end

  def test_item_inline_link_is_independent_from_primary_action
    item = {ui: :item, title: "Plan", href: "/plan", selected: true}
    plain = fragment(**item, description: ["Version ", {strong: "A"}])
    assert plain.at_css("a.bpu-item strong")
    linked = fragment(**item, description: ["Version ", {strong: "A"}, " ", {label: "History", href: "/history"}])
    assert linked.at_css("div[data-bpu-surface] a[data-bpu-primary][aria-current=true][href='/plan']")
    assert linked.at_css(".bpu-item-desc a[href='/history']")
    assert_equal "Version A History", linked.at_css(".bpu-item-desc").text
    assert_empty linked.css("a a, button a")
  end
end
