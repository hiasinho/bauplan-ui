# frozen_string_literal: true

module BauplanUI
  # The site exports the same defaults as a Rails locale template. No I18n
  # dependency or process-wide locale registrations in standalone applications.
  ENGLISH = JSON.parse(File.read(File.join(__dir__, "en.json")), symbolize_names: true, freeze: true)

  module Messages
    def ui_locale
      defined?(::I18n) ? ::I18n.locale.to_s.tr("_", "-") : "en"
    end

    def ui_t(key, default = nil, **values)
      unless default
        group, name = key.split(".", 2)
        default = ENGLISH.fetch(group.to_sym).fetch(name.to_sym)
      end
      count = values[:count]
      default = default.fetch(count == 1 ? :one : :other) if default.is_a?(Hash)
      template = ui_translation(key, count)
      template = default unless template.is_a?(String)
      # Substitute once, as plain text, with the same placeholders as the browser.
      template.gsub(/%\{(\w+)\}/) { |token| values.fetch(Regexp.last_match(1).to_sym, token) }
    end

    def ui_messages(component, **defaults)
      messages = defaults.to_h do |key, default|
        path = "#{component}.#{key}"
        value = ui_translation(path)
        if default.is_a?(Hash)
          # The fallback language, not the page locale, determines the plural category.
          if value.is_a?(Hash)
            value = value.select { |_, text| text.is_a?(String) }
            locale = plural_locale(path)
            value[:locale] = locale if locale != ui_locale
            value[:fallback] = default unless value[:other]
          elsif !value.is_a?(String)
            value = default.merge(locale: "en")
          end
        elsif !value.is_a?(String)
          value = default
        end
        [key, value]
      end
      JSON.generate(locale: ui_locale, messages: messages)
    end

    private def plural_locale(key)
      return ui_locale unless defined?(::I18n::Backend::Fallbacks) && ::I18n.backend.is_a?(::I18n::Backend::Fallbacks)
      source = ::I18n.fallbacks[::I18n.locale].find do |locale|
        ::I18n.exists?("bauplan_ui.#{key}", locale, fallback: false)
      end
      source ? source.to_s.tr("_", "-") : ui_locale
    end

    private def ui_translation(key, count = nil)
      return unless defined?(::I18n)
      # Calling t before a standalone app has registered translations would cache
      # an empty set of available locales in I18n.
      return if ::I18n.enforce_available_locales && !::I18n.available_locales.include?(::I18n.locale)
      ::I18n.t("bauplan_ui.#{key}", count: count, default: nil, skip_interpolation: true)
    rescue ::I18n::InvalidPluralizationData => error
      # Simple backends can request :one in an other-only language.
      error.entry[:other] if error.entry.is_a?(Hash)
    end
  end

  class View
    include Messages
  end
end
