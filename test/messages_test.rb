# frozen_string_literal: true
require "minitest/autorun"
require "open3"
require "json"

class MessagesTest < Minitest::Test
  # Isolate I18n availability, its backend and its locale cache from the Rails suite.
  def run_view(script)
    code = <<~RUBY + script
      view = BauplanUI::View.new({})
      rooms = {one: "%{count} room", other: "%{count} rooms"}
    RUBY
    out, err, status = Open3.capture3(RbConfig.ruby, "-I#{File.expand_path('../lib', __dir__)}", "-rbauplan_ui", "-e", code)
    assert status.success?, err
    JSON.parse(out)
  end

  def test_standalone_then_loading_i18n_without_configuring_it
    result = run_view(<<~'RUBY')
      result = [defined?(I18n), view.ui_locale, view.ui_t("plan.rooms", rooms, count: 1),
        view.ui_t("plan.rooms", rooms, count: 0), view.ui_t("plan.open", "Open %{name}", name: "A %{name}")]
      require "i18n"
      result << view.ui_t("plan.rooms", rooms, count: 2)
      I18n.backend.store_translations(:en, bauplan_ui: {plan: {open: "Visit %{name}"}})
      result << view.ui_t("plan.open", "Open %{name}", name: "B")
      puts JSON.generate(result)
    RUBY
    assert_equal [nil, "en", "1 room", "0 rooms", "Open A %{name}", "2 rooms", "Visit B"], result
  end

  def test_incomplete_or_wrongly_shaped_locale_data_does_not_break_rendering
    result = run_view(<<~'RUBY')
      require "i18n"
      I18n.backend.store_translations(:en, bauplan_ui: {
        plan: {rooms: {other: "%{count} spaces"}, seats: {one: "One seat"}},
        carousel: {position: {one: "One", other: "Other"}},
        error_summary: {other: "Please fix %{count}"}
      })
      puts JSON.generate([view.ui_t("plan.rooms", rooms, count: 1), view.ui_t("plan.seats", rooms, count: 3),
        view.ui_t("carousel.position", index: 2, total: 3),
        view.ui_t("error_summary", "Check entries", count: 1)])
    RUBY
    assert_equal ["1 spaces", "3 rooms", "2 of 3", "Please fix 1"], result
  end

  def test_fallback_templates_keep_their_own_plural_rules
    result = run_view(<<~'RUBY')
      require "i18n"
      require "i18n/backend/fallbacks"
      I18n.backend = Class.new(I18n::Backend::Simple) { include I18n::Backend::Fallbacks }.new
      I18n.fallbacks = I18n::Locale::Fallbacks.new(fr: :en)
      I18n.backend.store_translations(:en, bauplan_ui: {plan: {rooms: {one: "Room", other: "Rooms"}}})
      I18n.backend.store_translations(:fr, app: "Plan")
      I18n.with_locale(:fr) { puts view.ui_messages("plan", rooms: rooms) }
    RUBY
    assert_equal "fr", result["locale"]
    assert_equal "en", result.dig("messages","rooms","locale")
    assert_equal "Rooms", result.dig("messages","rooms","other")
  end

  def test_each_call_uses_the_current_locale_and_backend_pluralization
    result = run_view(<<~'RUBY')
      require "i18n"
      I18n.backend.store_translations(:en, app: "Workshop")
      I18n.backend.store_translations(:de_AT, bauplan_ui: {plan: {
        open: "%{name} öffnen", rooms: {zero: "Keine Räume", one: "%{count} Raum", other: "%{count} Räume"}
      }})
      puts JSON.generate([:en, :de_AT, :en].map do |locale|
        I18n.with_locale(locale) do
          [view.ui_locale, view.ui_t("plan.open", "Open %{name}", name: "<B> %{count} $&"),
           *[0, 1, 2].map { |n| view.ui_t("plan.rooms", rooms, count: n) },
           view.ui_t("plan.missing", "Close")]
        end
      end)
    RUBY
    english = ["en", "Open <B> %{count} $&", "0 rooms", "1 room", "2 rooms", "Close"]
    german = ["de-AT", "<B> %{count} $& öffnen", "Keine Räume", "1 Raum", "2 Räume", "Close"]
    assert_equal [english, german, english], result
  end
end
