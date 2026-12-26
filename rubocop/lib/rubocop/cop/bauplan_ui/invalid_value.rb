# frozen_string_literal: true

module RuboCop
  module Cop
    module BauplanUI
      class InvalidValue < Base
        include LiteralTree

        private

        def check_value(node, type, path)
          return unless node.basic_literal? || (node.type?(:array, :hash) && node.recursive_basic_literal?)
          return if %w[__FILE__ __LINE__].include?(node.source)

          if type == :bool
            return if node.boolean_type?
            expected = "true or false"
          else
            # The normalizer compares to_s, including numeric grid columns.
            value = node.type?(:str, :sym, :int, :float) ? node.value.to_s : node.source
            return if type.include?(value)
            expected = type.join(", ")
          end
          add_offense(node, message: "Invalid value for #{path}; expected #{expected}.")
        end
      end
    end
  end
end
