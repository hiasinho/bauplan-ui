# frozen_string_literal: true

module RuboCop
  module Cop
    module BauplanUI
      # Start at a call, never at an arbitrary hash containing :ui. Only a
      # registry edge can turn a nested hash into a component or a record.
      module LiteralTree
        RESTRICT_ON_SEND = %i[render validate bauplan_ui bauplan_ui_form].freeze

        def on_send(call)
          root = call.first_argument
          return unless root&.hash_type? && boundary?(call)
          return if call.method?(:bauplan_ui_form) && !root.braces?

          option = call.method?(:validate) ? :allowed : :scope
          visit_component(root, root.braces? ? nil : option)
        end

        private

        def boundary?(call)
          receiver = call.receiver
          if call.method?(:render) || call.method?(:validate)
            return receiver&.const_type? && receiver.const_name == "BauplanUI"
          end
          return true if !receiver || receiver.self_type?
          return false unless call.method?(:bauplan_ui)

          # A standalone snippet may parse f as a zero-argument send.
          name = receiver.name if receiver.lvar_type?
          name = receiver.method_name if receiver.send_type? && !receiver.receiver && receiver.arguments.empty?
          %i[f form builder].include?(name)
        end

        # A computed key, splat or duplicate can override even the discriminator.
        def literal_pairs(hash)
          return unless hash.hash_type?

          pairs = {}
          hash.each_child_node do |pair|
            return nil unless pair.pair_type? && literal_name?(pair.key)
            key = pair.key.value.to_sym
            return nil if pairs.key?(key)
            pairs[key] = pair
          end
          pairs
        end

        def literal_name?(node)
          node&.type?(:str, :sym) && node.source != "__FILE__"
        end

        def visit_component(hash, option = nil)
          pairs = literal_pairs(hash)
          ui = pairs&.delete(:ui)&.value
          return unless literal_name?(ui)

          name = ui.value.to_s
          pairs.delete(option)
          fields = component_fields(name, pairs)
          return unknown_component(ui, name) unless fields

          visit_fields(pairs, fields, name)
        end

        # Rails resolves these keys before the ordinary registry check.
        def component_fields(name, pairs)
          if name == "fields_for"
            stack = ::BauplanUI.registry.fetch("stack")
            return {association: :binding, children: :children, gap: stack[:optional][:gap]}
          end

          bound = pairs.key?(:attribute) && ::BauplanUI::FORM_CONTROLS.include?(name)
          name = "native_select" if bound && name == "select"
          spec = ::BauplanUI.registry[name]
          return unless spec

          fields = spec[:required].merge(spec[:optional])
          fields[:fields] = :binding if name == "error_summary"
          if bound
            ::BauplanUI::FormBinding::OWN.each { |key| fields[key] = :binding }
            fields[:unavailable_label] = :text if ::BauplanUI::UNAVAILABLE_LABEL_CONTROLS.include?(name)
            if %w[input file_upload].include?(name)
              fields[:direct_upload] = pairs[:direct_upload]&.value&.nil_type? ? :binding : :bool
            end
          end
          fields
        end

        def visit_fields(pairs, fields, path)
          pairs.each do |key, pair|
            unless fields.key?(key)
              unknown_property(pair.key, path, key)
              next
            end
            visit_value(pair.value, fields[key], "#{path}.#{key}")
          end
        end

        def visit_value(value, type, path)
          case type
          when Array, :bool
            check_value(value, type, path)
          when :inline, :inline_label
            visit_inline(value, path, links: type == :inline)
          when :children
            visit_list(value, {node: true}, path)
          when Hash
            if type[:node]
              visit_component(value)
            elsif type[:slot] || type[:list]
              visit_list(value, type[:list] || {node: true}, path)
            elsif type[:row]
              cells = {list: type[:row]}
              row = {record: {label: :text, cells: cells}, optional: ::BauplanUI::INTERACTION}
              visit_value(value, value.array_type? ? cells : row, path)
            elsif type[:record] && (pairs = literal_pairs(value))
              visit_fields(pairs, type[:record].merge(type.fetch(:optional, {})), path)
            end
          end
        end

        # A run's keys select its shape, as check_inline does at runtime.
        def visit_inline(value, path, links: true)
          return unless value.array_type?

          shapes = (links ? ::BauplanUI::INLINE_RUNS : ::BauplanUI::INLINE_LABEL_RUNS).values
          value.each_child_node do |run|
            next unless (pairs = literal_pairs(run))

            shape = shapes.find { |fields| pairs.keys.any? { |key| fields.key?(key) } }
            visit_fields(pairs, shape || {}, path)
          end
        end

        def visit_list(value, type, path)
          return unless value.array_type?
          value.each_child_node { |item| visit_value(item, type, path) }
        end

        def unknown_component(*) = nil
        def unknown_property(*) = nil
        def check_value(*) = nil
      end
    end
  end
end
