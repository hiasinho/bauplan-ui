# frozen_string_literal: true
require "json"

module BauplanUI
  module Theme
    UNSET = Object.new.freeze
    HEX = /\A#[0-9a-fA-F]{6}\z/

    class << self
      def deep_freeze(value)
        case value
        when Hash
          value.each_value { |v| deep_freeze(v) }
        when Array
          value.each { |v| deep_freeze(v) }
        end
        value.freeze
      end

      def symbolize_deep(value)
        case value
        when Hash
          value.each_with_object({}) { |(k, v), out| out[k.to_sym] = symbolize_deep(v) }
        when Array
          value.map { |v| symbolize_deep(v) }
        else
          value
        end
      end

      def schema
        @schema ||= deep_freeze(JSON.parse(File.read(File.join(BauplanUI::ROOT, "assets/theme.json"))))
      end

      def defaults
        @defaults ||= deep_freeze(symbolize_deep(schema.fetch("defaults")))
      end

      def contract
        @contract ||= deep_freeze({
          version: BauplanUI::VERSION,
          layer: schema.fetch("layer"),
          defaults: defaults,
          tokens: symbolize_deep(schema.fetch("tokens"))
        })
      end

      def rgb(hex)
        BauplanUI.fail_at("$", "expected #rrggbb hex color, got #{hex.inspect}") unless hex.is_a?(String) && HEX.match?(hex)
        [hex[1, 2].to_i(16), hex[3, 2].to_i(16), hex[5, 2].to_i(16)]
      end

      def lum(hex)
        r, g, b = rgb(hex).map do |channel|
          v = channel / 255.0
          v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055)**2.4
        end
        r * 0.2126 + g * 0.7152 + b * 0.0722
      end

      def contrast(a, b)
        x = lum(a) + 0.05
        y = lum(b) + 0.05
        x > y ? x / y : y / x
      end

      def adjust(hex, bg, dark, threshold)
        base = rgb(hex)
        (0..100).each do |i|
          c = "#" + base.map { |v| format("%02x", (v + (dark ? 255 - v : -v) * i / 100.0).round) }.join
          return c if contrast(c, bg) >= threshold
        end
        dark ? "#ffffff" : "#000000"
      end

      def validate(input = UNSET, **props)
        raw = if input.equal?(UNSET)
          props
        else
          BauplanUI.fail_at("$", "expected theme object") unless input.is_a?(Hash)
          BauplanUI.fail_at("$", "pass either a hash or keyword options, not both") unless props.empty?
          input
        end

        normalized = {}
        raw.each do |k, v|
          BauplanUI.fail_at("$", "keys must be names") unless k.is_a?(String) || k.is_a?(Symbol)
          sym = k.to_sym
          BauplanUI.fail_at("$.#{sym}", "duplicate key") if normalized.key?(sym)
          BauplanUI.unknown("$.#{sym}", sym, defaults.keys) unless defaults.key?(sym)
          normalized[sym] = v
        end

        merged = defaults.merge(normalized)
        tokens = schema.fetch("tokens")

        accent = merged[:accent]
        unless accent.is_a?(String) && HEX.match?(accent)
          BauplanUI.fail_at("$.accent", "expected #rrggbb hex color, got #{accent.inspect}")
        end

        radius_spec = tokens.fetch("radius")
        radius_min = radius_spec.fetch("min")
        radius_max = radius_spec.fetch("max")
        radius = merged[:radius]
        unless radius.is_a?(Integer) && radius.between?(radius_min, radius_max)
          BauplanUI.fail_at("$.radius", "expected integer from #{radius_min} to #{radius_max}, got #{radius.inspect}")
        end

        out = {accent: accent.downcase, radius: radius}
        %i[density surface font shadow].each do |key|
          choices = tokens.fetch(key.to_s).fetch("values")
          value = merged[key]
          unless (value.is_a?(String) || value.is_a?(Symbol)) && choices.include?(value.to_s)
            BauplanUI.unknown("$.#{key}", value, choices)
          end
          out[key] = value.to_s
        end
        out
      end

      def compile(input = UNSET, **props)
        s = validate(input, **props)
        palette = schema.fetch("palette")
        layer = schema.fetch("layer")
        surfaces = palette.fetch("surfaces")
        densities = palette.fetch("density")
        fonts = palette.fetch("fonts")
        shadows = palette.fetch("shadow")
        on_accent = palette.fetch("on_accent")
        thresholds = palette.fetch("thresholds")

        unit, control, pad = densities.fetch(s[:density])
        std_unit, std_control, std_pad = densities.fetch("standard")
        lift_light = s[:shadow] == "none" ? " --lift:none;" : ""
        shared = "  .bpu {\n    --radius:#{s[:radius]}px; --font:#{fonts.fetch(s[:font])};\n" \
                 "    --unit:#{unit}px; --control:#{control}px; --pad:#{pad}px;\n" \
                 "    --panel-shadow:#{shadows.fetch(s[:shadow])};#{lift_light}\n  }"

        colors = [false, true].map do |dark|
          mode = dark ? "dark" : "light"
          canvas, paper, subtle, hover, line, edge = surfaces.fetch(s[:surface]).fetch(mode)
          fg = on_accent.fetch(mode)
          accent = adjust(s[:accent], dark ? paper : fg, dark, thresholds.fetch("accent"))
          signal = adjust(s[:accent], paper, dark, thresholds.fetch("signal"))
          dark_lift = dark && s[:shadow] == "none" ? "\n    --lift:none;" : ""
          selector = dark ? ".bpu[data-theme=dark],.bpu [data-theme=dark]" : ".bpu"
          "  #{selector} {\n" \
          "    --canvas:#{canvas}; --paper:#{paper}; --subtle:#{subtle}; --hover:#{hover}; --line:#{line}; --edge:#{edge};\n" \
          "    --signal:#{signal}; --accent:#{accent}; --focus:#{accent}; --on-accent:#{fg};#{dark_lift}\n  }"
        end

        standard_density = "  .bpu[data-density=standard],.bpu [data-density=standard] { --unit:#{std_unit}px; --control:#{std_control}px; --pad:#{std_pad}px; }"
        "/* BauplanUI #{JSON.generate(s)} */\n@layer #{layer} {\n#{shared}\n#{colors.join("\n")}\n#{standard_density}\n}\n"
      end
    end
  end

  class << self
    def theme(input = Theme::UNSET, **props)
      Theme.compile(input, **props)
    end

    def theme_contract
      Theme.contract
    end
  end
end
