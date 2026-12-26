# frozen_string_literal: true

module RuboCop
  module Cop
    module BauplanUI
      class UnknownComponent < Base
        include LiteralTree

        private

        def unknown_component(ui, name)
          return if cop_config.fetch("AllowedComponents", []).include?(name)
          add_offense(ui, message: "Unknown BauplanUI component #{name.inspect}.")
        end
      end
    end
  end
end
