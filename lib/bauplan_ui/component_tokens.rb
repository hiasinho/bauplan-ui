# frozen_string_literal: true

module BauplanUI
  # The application-facing vocabulary is separate from the six theme inputs.
  # CSS resolves var() where it is declared, so rebind derived values wherever
  # the framework changes their source, not just at the top-level .bpu.
  module ComponentTokens
    module_function

    def definitions
      @definitions ||= JSON.parse(File.read(File.join(ROOT, "assets/component-tokens.json")), freeze: true)
    end

    def block(selector, mode = "value")
      declarations = definitions.filter_map do |name, spec|
        next if block_given? && !yield(spec["group"])
        "    #{name}:#{spec[mode]};" if spec.key?(mode)
      end
      "  #{selector} {\n#{declarations.join("\n")}\n  }"
    end

    def css
      @css ||= begin
        rules = [
          block(".bpu"),
          block(".bpu [data-density]") { |group| group == "spacing" },
          block(".bpu [data-theme=dark]") { |group| %w[color focus shadow chart status].include?(group) },
          "  @media (prefers-reduced-motion: reduce) {\n#{block(".bpu", "reduced")}\n  }"
        ]
        "@layer #{Theme.schema.fetch('layer')} {\n#{rules.join("\n")}\n}\n".freeze
      end
    end
  end

  def self.component_tokens = ComponentTokens.definitions
end
