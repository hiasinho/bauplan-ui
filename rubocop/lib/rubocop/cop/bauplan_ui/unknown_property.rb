# frozen_string_literal: true

module RuboCop
  module Cop
    module BauplanUI
      class UnknownProperty < Base
        include LiteralTree

        private

        def unknown_property(node, path, key)
          add_offense(node, message: "Unknown property #{key.inspect} on #{path}.")
        end
      end
    end
  end
end
