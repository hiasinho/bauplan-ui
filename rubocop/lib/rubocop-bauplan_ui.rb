# frozen_string_literal: true

require "rubocop"
require "lint_roller"
require "bauplan_ui"
require_relative "rubocop/cop/bauplan_ui/literal_tree"
require_relative "rubocop/cop/bauplan_ui/unknown_component"
require_relative "rubocop/cop/bauplan_ui/unknown_property"
require_relative "rubocop/cop/bauplan_ui/invalid_value"

module RuboCop
  module BauplanUI
    class Plugin < LintRoller::Plugin
      def about
        LintRoller::About.new(name: "rubocop-bauplan_ui", version: ::BauplanUI::VERSION,
          homepage: "https://github.com/hiasinho/bauplan-ui",
          description: "RuboCop checks for literal BauplanUI nodes")
      end

      def supported?(context) = context.engine == :rubocop

      def rules(_context)
        LintRoller::Rules.new(type: :path, config_format: :rubocop,
          value: Pathname.new(__dir__).join("../config/default.yml"))
      end
    end
  end
end
