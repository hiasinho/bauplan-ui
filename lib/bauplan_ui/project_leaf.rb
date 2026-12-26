# frozen_string_literal: true

module BauplanUI
  # Two explicit opt-ins for project renderers. A custom kind is not a wildcard,
  # and an application object is never resolved from a string in a JSON tree.
  module ProjectLeaf
    CORE_KINDS = %i[action content control layout group screen media].freeze
    JSON_TYPES = [String, Numeric, Hash, Array, TrueClass, FalseClass, NilClass, Symbol].freeze
    module_function

    def check!(kind, fits, required, optional, example, renderer:)
      unless fits.nil? || (renderer && fits == :content && kind.is_a?(Symbol) && !CORE_KINDS.include?(kind) && /\A[a-z][a-z0-9_]*\z/.match?(kind.to_s))
        raise ArgumentError, 'only a custom kind on a registered renderer can declare fits: :content'
      end
      required.merge(optional).each do |key, type|
        next unless ruby_type?(type)
        klass = type[:ruby]
        unless renderer && !%i[name disabled].include?(key) && type.keys == [:ruby] && klass.is_a?(Class) && klass.name && klass < Object &&
            JSON_TYPES.none? { |base| klass <= base || base <= klass }
          raise ArgumentError, "#{key}: use {ruby: NamedClass} on a top-level renderer prop only"
        end
        if example && (required.key?(key) || (example.is_a?(Hash) && (example.key?(key) || example.key?(key.to_s))))
          raise ArgumentError, "#{key}: a Ruby-only prop cannot appear in a portable example"
        end
      end
    end

    def ruby_type?(type)
      return false unless type.is_a?(Hash)
      return true if type.key?(:ruby)
      return ruby_type?(type[:list]) if type.key?(:list)
      return ruby_type?(type[:row]) if type.key?(:row)
      type.key?(:record) && type[:record].merge(type.fetch(:optional, {})).values.any? { |t| ruby_type?(t) }
    end

    def describe(spec)
      %i[required optional].each do |section|
        spec[section] = spec[section].transform_values do |type|
          type.is_a?(Hash) && type[:ruby] ? {ruby: type[:ruby].name} : type
        end
      end
      spec
    end
  end
end
